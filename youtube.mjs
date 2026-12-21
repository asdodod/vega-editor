// Google installed-app OAuth. Only the system browser sees Google sign-in.
// Client details and grants stay in a Windows user-bound DPAPI envelope.
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import {randomBytes,createHash} from 'node:crypto'
import {once} from 'node:events'
import {root,dataRoot,read,save,run} from './media.mjs'

const api='https://www.googleapis.com/youtube/v3/'
const analytics='https://youtubeanalytics.googleapis.com/v2/reports'
const tokenUrl='https://oauth2.googleapis.com/token'
const scopes=['https://www.googleapis.com/auth/yt-analytics.readonly','https://www.googleapis.com/auth/youtube.readonly']
const pages={
    analytics:'https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com',
    data:'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
    credentials:'https://console.cloud.google.com/auth/clients',
    manage:'https://myaccount.google.com/connections',
    studio:'https://studio.youtube.com/'
}
const random=()=>randomBytes(32).toString('base64url')
const helper=path.join(root,'bin','Capture.exe')
async function sealed(name,value){
    const plain=Buffer.from(JSON.stringify(value)).toString('base64')
    const protectedValue=await run(helper,['protect'],root,plain)
    save(dataRoot,name,{dpapi:protectedValue.trim()})
}
async function load(name){
    const entry=read(dataRoot,name)
    if(!entry?.dpapi)return null
    try{
        const value=await run(helper,['unprotect'],root,entry.dpapi)
        return JSON.parse(Buffer.from(value.trim(),'base64').toString('utf8'))
    }catch{throw Error('Reconnect YouTube from the Windows account that created this connection.')}
}
function remove(name){fs.rmSync(path.join(dataRoot,name+'.json'),{force:true})}
const ready=name=>!!read(dataRoot,name)?.dpapi
const idOK=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{11}$/.test(id)
const table=data=>(data.rows||[]).map(row=>Object.fromEntries(data.columnHeaders.map(({name},i)=>[name,row[i]])))
const dateBefore=days=>new Date(Date.now()-days*86400000).toISOString().slice(0,10)
export function toSeconds(duration){
    const m=/^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(duration||'')
    return m?(+m[1]||0)*86400+(+m[2]||0)*3600+(+m[3]||0)*60+(+m[4]||0):0
}
export function clientDetails(input){
    const c=input?.installed
    if(typeof c?.client_id!=='string'||!/^[-_a-zA-Z0-9.]{6,190}\.apps\.googleusercontent\.com$/.test(c.client_id)||typeof c.client_secret!=='string'||!c.client_secret||c.client_secret.length>300)throw Error('Choose the JSON for a Google OAuth desktop client. A web client or API key cannot read private analytics.')
    return {client_id:c.client_id,client_secret:c.client_secret}
}
export function youtubeService({openExternal,fetchData=fetch}){
    const flows=new Map(),busy=new Map()
    async function request(url,options={}){
        let resp
        try{resp=await fetchData(url,{...options,redirect:'error',signal:AbortSignal.timeout(24000)})}
        catch{throw Error('Google is not reachable. Check your internet connection.')}
        const data=await resp.json().catch(()=>null)
        if(!resp.ok||!data){
            const key=data?.error?.errors?.[0]?.reason||data?.error
            if(resp.status===401||key==='invalid_grant')throw Error('Your Google authorization expired or was revoked. Reconnect YouTube.')
            if(key==='invalid_client')throw Error('Google rejected the desktop OAuth client. Check the JSON file.')
            if(key==='quotaExceeded'||resp.status===429)throw Error('YouTube request limit reached. Try again later.')
            if(resp.status===403)throw Error('YouTube denied access. Enable both APIs, check the signed-in channel and allow both read-only permissions.')
            throw Error('Google could not complete the request ('+resp.status+').')
        }
        return data
    }
    const token=fields=>request(tokenUrl,{method:'POST',body:new URLSearchParams(fields)})
    const get=(access,url,params)=>request(url+'?'+new URLSearchParams(params),{headers:{Authorization:'Bearer '+access}})
    async function authorize(profile){
        const client=await load('youtube-client')
        if(!client)throw Error('Set up a Google desktop client first.')
        if(flows.has(profile))flows.get(profile).cancel()
        const verifier=random(),state=random()
        const challenge=createHash('sha256').update(verifier).digest('base64url')
        const flow={stage:'waiting',error:''}
        let redirect,timer
        const server=http.createServer(async(req,res)=>{
            const send=(status,msg)=>{
                res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"})
                res.end(msg)
            }
            if(req.method!=='GET'||!redirect||req.headers.host!==new URL(redirect).host)return send(400,'Invalid request.')
            const u=new URL(req.url,redirect)
            if(u.pathname!=='/'||flow.stage!=='waiting'||u.searchParams.get('state')!==state)return send(400,'This sign-in did not start in Vega.')
            flow.stage='connecting'
            clearTimeout(timer)
            try{
                const code=u.searchParams.get('code')
                if(!code||u.searchParams.get('error'))throw Error('Google sign-in was cancelled or access was denied.')
                const grant=await token({...client,code,code_verifier:verifier,redirect_uri:redirect,grant_type:'authorization_code'})
                if(!grant.access_token||!grant.refresh_token||!scopes.every(s=>grant.scope?.split(' ').includes(s)))throw Error('Allow both read-only scopes and reconnect YouTube.')
                const channel=(await get(grant.access_token,api+'channels',{part:'snippet',mine:'true',maxResults:'1'})).items?.[0]
                if(!channel)throw Error('No YouTube channel was found for this Google account.')
                if(flow.stage!=='connecting')throw Error('Vega sign-in cancelled.')
                await sealed('yt-'+profile,{channel:channel.snippet.title,channelId:channel.id,refresh:grant.refresh_token,client:client.client_id,access:grant.access_token,expires:Date.now()+grant.expires_in*1000})
                if(flow.stage==='cancelled'){remove('yt-'+profile);throw Error('Vega sign-in cancelled.')}
                flow.stage='linked'
                send(200,'YouTube connected to Vega. You can close this tab and return to the editor.')
            }catch(e){flow.stage='error';flow.error=e.message;send(400,'Vega could not connect. Return to Vega to check the details.')}
            finally{server.close()}
        })
        server.listen(0,'127.0.0.1')
        await once(server,'listening')
        redirect='http://127.0.0.1:'+server.address().port+'/'
        flow.cancel=()=>{flow.stage='cancelled';clearTimeout(timer);server.close();flows.delete(profile)}
        timer=setTimeout(()=>{flow.cancel()},300000);timer.unref()
        flows.set(profile,flow)
        const params=new URLSearchParams({client_id:client.client_id,redirect_uri:redirect,response_type:'code',scope:scopes.join(' '),code_challenge:challenge,code_challenge_method:'S256',access_type:'offline',prompt:'consent select_account',state})
        try{openExternal('https://accounts.google.com/o/oauth2/v2/auth?'+params)}
        catch(e){flow.cancel();throw e}
        return {stage:flow.stage}
    }
    async function accessFor(profile){
        const link=await load('yt-'+profile)
        if(!link)throw Error('Connect a YouTube channel first.')
        if(link.expires>Date.now()+90000)return link.access
        const client=await load('youtube-client')
        if(!client||client.client_id!==link.client)throw Error('Google client changed. Reconnect this channel.')
        const grant=await token({...client,grant_type:'refresh_token',refresh_token:link.refresh})
        if(!grant.access_token)throw Error('Reconnect YouTube to refresh your access.')
        if(!ready('yt-'+profile))throw Error('Channel disconnected.')
        await sealed('yt-'+profile,{...link,access:grant.access_token,refresh:grant.refresh_token||link.refresh,expires:Date.now()+grant.expires_in*1000})
        return grant.access_token
    }
    async function report(profile,data){
        const key=await accessFor(profile)
        const days=[7,28,90,365].includes(data.days)?data.days:28
        const dates={ids:'channel==MINE',startDate:dateBefore(days),endDate:dateBefore(1)}
        if(data.op==='retention'){
            if(!idOK(data.video))throw Error('Choose a video from this channel.')
            const rows=table(await get(key,analytics,{...dates,dimensions:'elapsedVideoTimeRatio',metrics:'audienceWatchRatio',filters:'video=='+data.video}))
            return {points:rows.map(r=>[Number(r.elapsedVideoTimeRatio),Number(r.audienceWatchRatio)]).sort((a,b)=>a[0]-b[0]),dates}
        }
        const result=await get(key,analytics,{...dates,dimensions:'video,creatorContentType',
            metrics:'views,engagedViews,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,likes,comments,shares,subscribersGained',
            sort:'-views',maxResults:'50'})
        const rows=table(result).filter(r=>idOK(r.video))
        const ids=[...new Set(rows.map(r=>r.video))]
        const videos=ids.length?(await get(key,api+'videos',{id:ids.join(','),part:'snippet,contentDetails',maxResults:'50'})).items:[]
        const byId=new Map(videos.map(v=>[v.id,v]))
        for(const row of rows){
            const v=byId.get(row.video)
            row.title=v?.snippet?.title||row.video
            row.duration=toSeconds(v?.contentDetails?.duration)
        }
        return {rows,dates}
    }
    return async function youtube(data){
        const profile=data.profile
        if(typeof profile!=='string'||!/^([a-f0-9-]{36}|default)$/.test(profile))throw Error('Choose a creator profile first.')
        const name='yt-'+profile
        switch(data.op){
            case 'state':{
                const flow=flows.get(profile),entry=await load(name)
                return {configured:ready('youtube-client'),linked:!!entry,channel:entry?.channel||'',stage:flow?.stage||'',error:flow?.error||''}
            }
            case 'page':
                if(!Object.hasOwn(pages,data.page))throw Error('Unknown setup page.')
                openExternal(pages[data.page]);return {}
            case 'configure':
                await sealed('youtube-client',clientDetails(data.config));return {configured:true}
            case 'authorize':return authorize(profile)
            case 'cancel':flows.get(profile)?.cancel();return {}
            case 'report':case 'retention':{
                if(busy.has(profile))throw Error('A report for this channel is already running.')
                const p=report(profile,data)
                busy.set(profile,p)
                try{return await p}finally{busy.delete(profile)}
            }
            case 'disconnect':{
                flows.get(profile)?.cancel()
                if(busy.has(profile))await busy.get(profile).catch(()=>{})
                const link=await load(name).catch(()=>null)
                remove(name)
                let revoked=false
                if(link&&data.revoke===true){
                    try{
                        const res=await fetchData('https://oauth2.googleapis.com/revoke',{method:'POST',body:new URLSearchParams({token:link.refresh}),signal:AbortSignal.timeout(12000)})
                        revoked=res.ok
                    }catch{}
                }
                return {revoked}
            }
            default:throw Error('Unknown YouTube operation')
        }
    }
}
