import https from 'node:https'
import {lookup} from 'node:dns/promises'
import {isIP,BlockList} from 'node:net'
import path from 'node:path'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {decodeAudio} from './audio-import.mjs'
import {musicStyles} from './web/music-request.mjs'
import {audioItems,withAudio,newAudio} from './web/mixer.mjs'
import {lengthOf,clamp} from './web/engine.mjs'
import {findAsset} from './web/assets.mjs'

const limit=48*1024*1024
const local=new BlockList()
for(const [net,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]])local.addSubnet(net,bits,'ipv4')
for(const [net,bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]])local.addSubnet(net,bits,'ipv6')
export function publicAddress(ip){
    const family=isIP(ip)
    return family===4?!local.check(ip,'ipv4'):family===6&&/^[23][\da-f]{3}:/i.test(ip)&&!local.check(ip,'ipv6')
}
export function audioLink(s){
    let u
    try{u=new URL(s)}catch{throw Error('Paste a direct HTTPS link to an audio file.')}
    if(u.protocol!=='https:'||u.username||u.password||u.port||u.href.length>4096||
       !u.hostname.includes('.')||isIP(u.hostname)||/(?:^|\.)(localhost|local|internal|test|invalid|lan|home|arpa)\.?$/i.test(u.hostname))
        throw Error('Only public HTTPS audio links without a login are supported.')
    u.hash=''
    return u
}
const audioFile=/\.(?:mp3|wav|m4a|aac|ogg|oga|opus|flac|aiff?)$/i
export function pageAudio(html,base){
    const downloads=new Set(),files=new Set()
    for(const [tag] of html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'').matchAll(/<a\s[^<>]{1,4096}>/gi)){
        const raw=tag.match(/\shref\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'<>]+))/i)?.slice(1).find(Boolean)
        if(!raw)continue
        try{
            const u=audioLink(new URL(raw.replace(/&amp;|&#38;/gi,'&'),base).href)
            const download=/\sdownload(?:\s|=|>)/i.test(tag)
            if(audioFile.test(u.pathname)||download&&/\stype\s*=\s*["']audio\//i.test(tag)){
                files.add(u.href)
                if(download)downloads.add(u.href)
            }
        }catch{continue}
    }
    const options=downloads.size?downloads:files
    // A single CC0 work on OpenGameArt can offer several encodings.
    if(options.size>1&&new URL(base).origin===oga&&new URL(base).pathname.startsWith('/content/')){
        const preferred=gameAudio({},html)
        const formats=new Set([...options].map(v=>path.extname(new URL(v).pathname).toLowerCase()))
        if(preferred&&options.has(preferred.url)&&formats.size===options.size)return preferred.url
    }
    if(options.size>1)throw Error('This page offers several tracks. Right-click the one you want, copy its download link and paste it here.')
    if(!options.size)throw Error('No downloadable audio found. Paste a public audio file link or import a local file.')
    return [...options][0]
}
const check=job=>{if(job.cancelled)throw Error('Import cancelled.')}
const clean=s=>String(s||'').replace(/[\x00-\x1f<>]/g,' ').replace(/\s+/g,' ').trim().slice(0,86)
const headers={ 'User-Agent':'VegaDesktop/1.1 (music import)', 'Accept-Encoding':'identity' }
// Pin the resolved IP for this socket. Apply the same checks after every redirect.
// No ambient cookies, service credentials or proxy settings are passed to a media host.
async function get(value,type,job,signal,hosts,remaining=3){
    check(job)
    const u=audioLink(value)
    if(hosts&&!hosts.includes(u.hostname))throw Error('Unexpected music host.')
    const ips=await lookup(u.hostname,{all:true,order:'ipv4first'})
    check(job);signal.throwIfAborted()
    if(!ips.length||!ips.every(v=>publicAddress(v.address)))throw Error('This address is not a public music host.')
    const {address,family}=ips[0]
    const res=await new Promise((resolve,reject)=>{
        const req=https.get(u,{agent:false,family,headers,signal,lookup:(_name,_opts,cb)=>cb(null,address,family)},resolve)
        req.on('error',reject)
        req.setTimeout(12000,()=>req.destroy(Error('The music server stopped responding.')))
    })
    const stop=message=>{res.destroy();throw Error(message)}
    if([301,302,303,307,308].includes(res.statusCode)){
        res.destroy()
        if(!remaining||!res.headers.location)throw Error('The audio link redirected too many times.')
        return get(new URL(res.headers.location,u).href,type,job,signal,hosts,remaining-1)
    }
    if(res.statusCode===429){
        const e=Error('The music service reached its request limit.')
        e.retryAfter=Math.max(60,Math.min(86400,Number(res.headers['retry-after'])||1800))
        res.destroy();throw e
    }
    if(res.statusCode!==200)stop('Music host responded with HTTP '+res.statusCode+'. Check the link or use another source.')
    const mime=(res.headers['content-type']||'').split(';')[0].trim().toLowerCase()
    const page=type==='link'&&mime==='text/html'
    const audio=type==='audio'||type==='link'&&!page
    const max=audio?limit:1700000
    if(Number(res.headers['content-length'])>max)stop(audio?'Use a track under 48 MB.':'Music page is too large.')
    if(audio&&!/^(?:audio\/(?:mpeg|mp3|aac|mp4|x-m4a|wav|wave|x-wav|flac|x-flac|ogg|opus|aiff|x-aiff|webm)|application\/(?:ogg|octet-stream))$/.test(mime))
        stop('This is not a downloadable audio file. Use a direct HTTPS audio link.')
    if(type==='html'&&mime!=='text/html')stop('Unexpected catalogue response.')
    const chunks=[]
    let n=0
    for await(const chunk of res){
        check(job)
        if((n+=chunk.length)>max)stop(audio?'Use a track under 48 MB.':'Music page is too large.')
        chunks.push(chunk)
        if(audio){
            job.detail='Downloading · '+(n/1048576).toFixed(1)+' MB'
            job.progress=.1+.36*Math.min(1,n/(+res.headers['content-length']||limit))
        }
    }
    if(!res.complete||!n)throw Error('The audio connection closed before the file arrived.')
    const bytes=Buffer.concat(chunks,n)
    if(page)return get(pageAudio(bytes.toString('utf8'),u),'audio',job,signal,hosts,remaining)
    return audio?bytes:bytes.toString('utf8')
}
const oga='https://opengameart.org'
const release='https://creativecommons.org/publicdomain/zero/1.0/'
const decode=s=>clean(s?.replace(/&amp;/g,'&').replace(/&#0?39;|&apos;/g,"'").replace(/&quot;/g,'"').replace(/&nbsp;/g,' '))
export function gameItems(html){
    if(!/<option[^>]*value="4"[^>]*selected[^>]*>CC0<\/option>/i.test(html))return []
    return [...html.matchAll(/class="art-preview-title">\s*<a href="(\/content\/[a-z0-9_-]+)">([^<]+)<\/a>/gi)]
        .map(([,p,title])=>({source:oga+p,name:decode(title)})).filter(v=>!/\b(?:collection|pack|album|sfx)\b/i.test(v.name))
}
export function gameAudio(row,html){
    const license=html.match(/field-name-field-art-licenses\b[\s\S]{1,2000}?class=['"]license-name['"]>CC0<\/div>/i)?.[0]||''
    if(!/href=['"]https?:\/\/creativecommons.org\/publicdomain\/zero\/1\.0\/?['"]/i.test(license))return
    const section=html.split('field-name-field-art-files ')[1]?.split(/field-name-field-|class="field field-name/)[0]?.slice(0,22000)||''
    const candidates=[]
    for(const [,url,ext,attrs] of section.matchAll(/<a href="(https:\/\/opengameart\.org\/sites\/default\/files\/[a-z\d%_.+~-]+\.(mp3|ogg|wav|flac|m4a))"([^>]{1,800})>/gi)){
        const size=Number(attrs.match(/length=(\d+)/)?.[1])
        if(/\bdownload(?:=|\s|$)/i.test(attrs)&&size>75000&&size<=limit)candidates.push({url,order:['mp3','ogg','m4a','flac','wav'].indexOf(ext.toLowerCase())})
    }
    if(!candidates.length)return
    const by=html.match(/field-name-author-submitter[\s\S]{0,650}?href="\/users\/[^"]+">([^<]+)<\/a>/i)?.[1]
    return {...row,by:decode(by)||'OpenGameArt',provider:'OpenGameArt',license:'CC0',licenseURL:release,url:candidates.sort((a,b)=>a.order-b.order)[0].url,hosts:['opengameart.org']}
}
async function* sources(style,job,signal,avoid){
    const q=new URLSearchParams({keys:style,'field_art_type_tid[]':12,'field_art_licenses_tid[]':4,sort_by:'count',sort_order:'DESC'})
    try{
        const list=gameItems(await get(oga+'/art-search-advanced?'+q,'html',job,signal,['opengameart.org']))
        for(const row of list.filter(v=>!avoid.has(v.source)).slice(0,3)){
            check(job)
            try{
                const hit=gameAudio(row,await get(row.source,'html',job,signal,['opengameart.org']))
                if(hit)yield hit
            }catch(err){if(err.retryAfter)break;check(job)}
        }
    }catch{check(job)}
    // Previously verified Freesound metadata. Both files are fetched from the
    // original host and distinct from the shipped four music loops.
    if(['lofi','chill'].includes(style))for(const [id,name] of [['679187','Aesthetic Lofi Loop'],['680333','Fat Lofi Loop']]){
        const source='https://freesound.org/people/Seth_Makes_Sounds/sounds/'+id
        if(!avoid.has(source))yield {name,by:'Seth_Makes_Sounds',source,provider:'Freesound',license:'CC0',licenseURL:release,
            url:'https://cdn.freesound.org/previews/'+id.slice(0,3)+'/'+id+'_13228046-hq.mp3',hosts:['cdn.freesound.org']}
    }
}
async function materialize(dir,item,job,signal){
    const bytes=await get(item.url,item.hosts?'audio':'link',job,signal,item.hosts)
    check(job)
    const key=randomUUID()
    const upload=path.join(dir,'audio-'+key+'.upload')
    const written=path.join(dir,'music-'+key+'.wav')
    if(fs.statfsSync(dir).bavail*fs.statfsSync(dir).bsize<bytes.length+220e6)throw Error('Not enough disk space for this track.')
    const state={set progress(x){job.progress=.47+.51*x},set detail(x){job.detail=x}}
    const cancel=job.cancel
    try{
        fs.writeFileSync(upload,bytes,{flag:'wx'})
        job.cancel=()=>{cancel();state.cancel?.()}
        const ref=await decodeAudio(dir,{key,name:item.name,web:true},state)
        check(job)
        if(!ref.peaks.some(v=>v>0)||item.license==='CC0'&&ref.duration<5)throw Error('Choose a longer audible track.')
        const {provider,source,by,license,licenseURL}=item
        return {...ref,sourceInfo:{provider,source,by,license,licenseURL}}
    }catch(err){
        fs.rmSync(written,{force:true});throw err
    }finally{job.cancel=cancel;fs.rmSync(upload,{force:true})}
}
export async function importTrack(dir,request,o,job={}){
    check(job)
    const control=new AbortController()
    const signal=AbortSignal.any([control.signal,AbortSignal.timeout(42000)])
    job.cancel=()=>{job.cancelled=true;control.abort()}
    job.title='Finding music';job.detail='Checking the source…';job.progress=.03
    try{
        if(request.url){
            const u=audioLink(request.url)
            const file=decodeURIComponent(u.pathname.split('/').at(-1)||'Audio')
            const name=/^[^?]{1,78}\.(mp3|wav|m4a|aac|flac|ogg|opus|aiff?)$/i.test(file)?clean(file):'Web audio'
            // The actual download may need a query string. Never store its tokens in the edit or chat.
            const source=u.search?u.origin+u.pathname:u.href
            if(request.searched&&!u.search&&audioItems(o).some(c=>c.sourceInfo?.source===source))
                throw Error('That web track is already in the edit. Try a different track.')
            return await materialize(dir,{name,url:u.href,provider:u.hostname,
                ...(request.searched?{source,license:'Check usage terms'}:{license:'User link'})},job,signal)
        }
        const style=musicStyles.includes(request.style)?request.style:'lofi'
        const avoid=new Set(audioItems(o).map(c=>c.sourceInfo?.source).filter(Boolean))
        job.detail='Searching CC0 music · '+style
        let tried=0
        for await(const s of sources(style,job,signal,avoid)){
            check(job)
            if(++tried>4)break
            try{return await materialize(dir,s,job,signal)}
            catch(err){
                check(job);signal.throwIfAborted()
                if(/disk space|free space/i.test(err.message))throw err
            }
        }
        throw Error('No downloadable CC0 match for '+style+'. Try a different style or paste a direct audio link.')
    }catch(e){
        check(job)
        if(signal.aborted)throw Error('Music lookup timed out. Try a direct audio link.')
        if(e.code||e.name==='URIError')throw Error('Could not read the track. Check the HTTPS link or your connection.')
        throw e
    }finally{delete job.cancel}
}
export function addBed(o,track,level){
    const duration=lengthOf(o.cuts)
    const items=audioItems(o)
    const isBed=c=>c.webBed||findAsset(c.id)?.type==='music'&&c.loop&&c.at===0
    const previous=items.find(isBed)
    const clips=items.filter(c=>!isBed(c))
    if(clips.length>=64)throw Error('The timeline already has 64 audio clips.')
    const volume=level>0?clamp(level,1,100):previous?.volume??17
    const clip={...newAudio(track,0,volume),webBed:true,sourceInfo:track.sourceInfo,
        length:duration,loop:duration>track.duration,fadeIn:Math.min(duration/4,.22),fadeOut:Math.min(duration/3,.72),duck:previous?.duck??true,
        ...(previous?.muted?{muted:true}:{})}
    return withAudio(o,[...clips,clip])
}
