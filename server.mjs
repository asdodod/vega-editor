import {decodeOverlay} from './overlay-import.mjs'
import http from 'node:http'
import {createInterface} from 'node:readline'
import {spawn} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {pipeline} from 'node:stream/promises'
import {randomUUID} from 'node:crypto'
import {analyze} from './analysis.mjs'
import {metadata,root,library,exportsDir,project,prepare,read,save,saveAsset,render,run,validate,ff} from './media.mjs'
import {youtubeService} from './youtube.mjs'
import {storeAudio,decodeAudio} from './audio-import.mjs'
import {record,sources,area} from './record.mjs'
import {searchStock,stockPage,stockThumb,stockSource} from './stock.mjs'
import {findAsset} from './web/assets.mjs'
import {listProjects,modifyProject} from './projects.mjs'
import {addSource,sidecar} from './project-files.mjs'
import {chat} from './assistant.mjs'
import {models,connection} from './models.mjs'
import {idea,review} from './intelligence.mjs'
import {critique} from './critic.mjs'
import {plan} from './codex.mjs'
import {lengthOf} from './web/engine.mjs'
const port=Number(process.env.VEGA_PORT||48631),host='127.0.0.1:'+port
const blender=process.env.VEGA_BLENDER||['D:/SteamLibrary/steamapps/common/Blender/blender.exe','C:/Program Files (x86)/Steam/steamapps/common/Blender/blender.exe','C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'].find(p=>fs.existsSync(p))||'blender.exe'
const open=(exe,args)=>{const p=spawn(exe,args,{detached:true,stdio:'ignore',windowsHide:true});p.on('error',console.error);p.unref()}
const youtube=youtubeService({openExternal:url=>open('explorer.exe',[url])})
function openApp(){
    const desktop=path.join(root,'desktop','VegaDesktop.exe')
    if(fs.existsSync(desktop)&&!process.env.VEGA_BROWSER){
        const p=spawn(desktop,[String(port),String(process.pid)],{stdio:'ignore',cwd:root,windowsHide:true})
        p.once('error',openBrowser)
        p.once('exit',code=>{if(code===2)openBrowser()})
        return
    }
    openBrowser()
}
function openBrowser(){
    const edge=path.join(process.env['ProgramFiles(x86)'],'Microsoft/Edge/Application/msedge.exe')
    if(fs.existsSync(edge))open(edge,['--app=http://'+host,'--window-size=1480,960'])
    else open('explorer.exe',['http://'+host])
}
const json=(res,v,status=200)=>{if(res.send)return res.send(v,status);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(v))}
function media(req,res,p){
    if(!fs.existsSync(p)||!fs.statSync(p).isFile()){res.writeHead(404);return res.end()}
    const size=fs.statSync(p).size
    const type={'.webp':'image/webp','.wav':'audio/wav','.woff2':'font/woff2','.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.mp4':'video/mp4','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'}[path.extname(p)]
    const headers={'Content-Type':type,'Accept-Ranges':'bytes'}
    const match=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'')
    const start=match?Number(match[1]):0,end=match&&match[2]?Math.min(Number(match[2]),size-1):size-1
    if(start>end){res.writeHead(416);return res.end()}
    if(match)headers['Content-Range']='bytes '+start+'-'+end+'/'+size
    headers['Content-Length']=end-start+1
    res.writeHead(match?206:200,headers)
    const stream=fs.createReadStream(p,{start,end})
    res.on('close',()=>stream.destroy());stream.on('error',()=>res.destroy());stream.pipe(res)
}
function versionList(dir){
    return fs.readdirSync(dir).filter(f=>/^v-\d{13}\.json$/.test(f)).map(f=>f.slice(0,-5)).sort().reverse()
}
function fresh(){
    const dir=project(randomUUID())
    fs.mkdirSync(dir)
    return dir
}
const jobs=new Map()
let active=null
function job(res,title,work){
    const id=randomUUID(),state={title,progress:0}
    jobs.set(id,state)
    Promise.resolve().then(()=>work(state)).then(value=>state.value=value).catch(error=>{console.error(error);state.error=error.message||'Task failed'}).finally(()=>{
        state.done=true
        setTimeout(()=>jobs.delete(id),600000).unref()
    })
    return json(res,{job:id})
}
async function body(req){
    if(req.input!==undefined)return req.input
    let s='';req.setEncoding('utf8')
    for await(const part of req){s+=part;if(s.length>5000000)throw Error('Request too large')}
    return JSON.parse(s||'{}')
}
async function handle(req,res){
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'")
    if(req.headers.host!==host||req.headers.origin&&req.headers.origin!=='http://'+host||req.headers['sec-fetch-site']==='cross-site')return json(res,{},403)
    const url=new URL(req.url,'http://'+host),route=url.pathname
    if(req.method==='GET'){
        if(route==='/art/library.webp')return media(req,res,'web/art/library.webp')
        if(['/music-request.mjs','/sound-edits.mjs','/cut-buffer.mjs'].includes(route))return media(req,res,'web'+route)
        if(route==='/')return media(req,res,'web/index.html')
        if(/^\/(chat\.mjs|details\.css|editing\.mjs|mixer\.mjs|spring\.mjs|home\.mjs|library\.mjs|assets\.mjs|home\.css|glass\.mjs|glass\.css|tide\.svg|picker\.mjs|scenes\.mjs|transcript\.mjs|workshop\.mjs|storyboard\.mjs|writing\.mjs|review\.mjs|app\.mjs|insights\.mjs|creator\.mjs|motion\.mjs|engine\.mjs|shorts\.mjs|style\.css|vega\.png)$/.test(route))return media(req,res,'web'+route)
        if(/^\/mont-(cyrillic|latin)\.woff2$/.test(route))return media(req,res,'node_modules/@fontsource/montserrat/files/montserrat-'+route.slice(6,-6)+'-800-normal.woff2')
        if(/^\/pop-(cyrillic|latin)\.woff2$/.test(route))return media(req,res,'node_modules/@fontsource/montserrat/files/montserrat-'+route.slice(5,-6)+'-900-normal.woff2')
        if(/^\/art\/slate-(?:[0-9]|1[0-5])\.png$/.test(route))return media(req,res,'web'+route)
        if(/^\/sound\/[a-z]+\.wav$/.test(route)&&findAsset(route.slice(7,-4)))return media(req,res,'web'+route)
        if(/^\/stock-thumb\/[a-f0-9-]{36}$/.test(route)){
            try{
                const {type,bytes}=await stockThumb(route.slice(13))
                res.writeHead(200,{'Content-Type':type,'Content-Length':bytes.length,'Cache-Control':'private, max-age=3600'});return res.end(bytes)
            }catch{return json(res,{},404)}
        }
        if(['/audio-tracks.mjs','/shortcuts.mjs','/timeline.css','/transform.mjs','/effects.mjs','/effects-ui.mjs','/speech-ui.mjs','/speech-art.mjs','/screen-edit.mjs','/launch.mjs','/layers.mjs','/titles.mjs','/shorts-preview.mjs','/setup.mjs','/setup.css','/studio.css'].includes(route))return media(req,res,'web'+route)
        if(route==='/inter.woff2')return media(req,res,'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')
        if(route==='/inter-cyrillic.woff2')return media(req,res,'node_modules/@fontsource-variable/inter/files/inter-cyrillic-wght-normal.woff2')
        if(route==='/sora.woff2')return media(req,res,'node_modules/@fontsource/sora/files/sora-latin-700-normal.woff2')
        if(route==='/icons.svg')return media(req,res,'node_modules/lucide-static/sprite.svg')
        const match=route.match(/^\/file\/([a-z0-9-]+)\/(source\.mp4|thumb\.jpg|cards\.jpg|music-[a-f0-9-]{36}\.wav|overlay-[a-f0-9-]{36}\.mp4|source-[a-f0-9-]{36}\.(?:jpg|png))$/)
        if(match)return media(req,res,path.join(project(match[1]),match[2]))
        if(/^\/preview\/[0-9]+$/.test(route))return media(req,res,path.join(exportsDir,route.slice(9),'preview.png'))
        if(/^\/speech-preview\/[0-9a-f-]{36}$/.test(route))return media(req,res,path.join(exportsDir,'Speech-'+route.slice(16),'out','preview.mp4'))
        return json(res,{},404)
    }
    if(req.method!=='POST'||req.headers['x-vega']!=='1')return json(res,{},403)
    if(route==='/overlay-upload'&&!worker){
        const overlay=await storeAudio(req,url.searchParams,true)
        return job(res,'Importing video layer',state=>decodeOverlay(project(overlay.id),overlay,state))
    }
    if(route==='/audio-upload'&&!worker){
        const audio=await storeAudio(req,url.searchParams)
        return job(res,'Importing audio',state=>decodeAudio(project(audio.id),audio,state))
    }
    if(route==='/upload'){
        const dir=fresh()
        const size=Number(req.headers['content-length'])
        const space=fs.statfsSync(dir)
        if(size*2+250e6>space.bavail*space.bsize)throw Error('Low disk space. Import needs twice the file size plus 250 MB.')
        await pipeline(req,fs.createWriteStream(path.join(dir,'input')))
        return job(res,'Analyzing motion and audio',()=>prepare(dir,(url.searchParams.get('name')||'Video').slice(0,90),true))
    }
    const data=await body(req)
    if(route==='/asset-save')return job(res,'Saving asset',state=>saveAsset(data.key,state))
    if(route==='/stock-search')return json(res,await searchStock(data))
    if(route==='/stock-page'){open('explorer.exe',[stockPage(data.key,data.page)]);return json(res,{})}
    if(route==='/list')return json(res,{list:listProjects(),recording:active?.id,atlas:true})
    if(route==='/project')return json(res,modifyProject(data))
    if(route==='/cancel'){jobs.get(data.job)?.cancel?.();return json(res,{})}
    if(route==='/status'){
        const s=jobs.get(data.job)
        return json(res,s?{...s,cancellable:!!s.cancel&&!s.done}:{error:'Task not found',done:true})
    }
    if(route==='/connection')return json(res,await connection(data.refresh===true))
    if(route==='/models')return json(res,{models:await models(data.refresh===true)})
    if(route==='/script-save'){
        if(typeof data.text!=='string'||data.text.length>500000)throw Error('Script must be under 500,000 characters.')
        const file=path.join(exportsDir,'Vega-script-'+Date.now()+'.txt')
        fs.writeFileSync(file,data.text,{encoding:'utf8',flag:'wx'})
        return json(res,{file})
    }
    if(route==='/ideas')return job(res,data.kind==='script'?'Writing your script':'Developing four ideas',s=>idea(data,s))
    if(route==='/review-chart'){
        const duration=Math.max(0,Math.min(43200,Number(data.seconds)||0))
        const length=duration||100
        const m={duration:length,sound:false,track:[],clicks:[],marks:[]},o={cuts:[[0,length]]}
        return job(res,'Reviewing the chart',state=>review(null,m,o,{...data,frames:false,speech:false,matched:false,seconds:duration,percentTime:!duration},state))
    }
    if(route==='/youtube')return json(res,await youtube(data))
    if(route==='/sources')return json(res,await sources(data.windows===true))
    if(route==='/area')return json(res,await area(data.display))
    if(route==='/record'){
        if(active)throw Error('Recording already in progress')
        const dir=fresh()
        return job(res,'Preparing recorder',async state=>{
            active={id:[...jobs].find(([,s])=>s===state)[0]}
            try{
                const proc=await record(dir,data,state)
                Object.assign(active,{stop:proc.stop,pause:proc.pause,resume:proc.resume})
                if(active.requestedStop)proc.stop()
                return await proc.done
            }finally{active=null}
        })
    }
    if(route==='/stop'){if(active)active.requestedStop=true;active?.stop?.();return json(res,{})}
    if(route==='/pause'){active?.pause?.();return json(res,{})}
    if(route==='/resume'){active?.resume?.();return json(res,{})}
    if(route==='/export-folder'&&!worker){
        if(data.mode==='choose'){
            const app=path.resolve('native','Vega.exe')
            if(!fs.existsSync(app))throw Error('Build the Vega desktop app to choose a folder.')
            await run(app,['--choose-export-folder'])
        }
        if(data.mode==='reset')save(library,'.mp4-folder',null)
        const dir=videoFolder()
        return json(res,{path:dir,custom:dir!==exportsDir,available:!!fs.statSync(dir,{throwIfNoEntry:false})?.isDirectory()})
    }
    if(route==='/folder'){open('explorer.exe',[data.mp4?videoFolder():exportsDir]);return json(res,{})}
    if(route==='/blender-open'&&/^\d{13}$/.test(data.key)){
        open(blender,['--disable-autoexec',path.join(exportsDir,data.key,'Vega.blend')]);return json(res,{})
    }
    const dir=project(data.id),m=metadata(dir)
    if(!m)throw Error('Project not found')
    if(route==='/overlay-path')return job(res,'Attaching video locally',state=>decodeOverlay(dir,data,state,true))
    if(route==='/decode-overlay'&&worker)return job(res,'Importing video layer',state=>decodeOverlay(dir,data,state))
    if(route==='/decode-audio'&&worker)return job(res,'Importing audio',state=>decodeAudio(dir,data,state))
    if(route==='/load')return json(res,{m,edit:read(dir,'edit'),versions:versionList(dir)})
    if(route==='/restore'){
        if(!/^v-\d{13}$/.test(data.key))throw Error('Invalid version')
        return json(res,{edit:validate(m,read(dir,data.key))})
    }
    if(route==='/stock-add')return json(res,await stockSource(dir,data.key))
    if(route==='/source-add')return json(res,await addSource(dir,data.jpeg))
    if(route==='/analyze')return job(res,'Analyzing locally',state=>analyze(dir,m,data,state))
    const options=validate(m,data.edit)
    if(route==='/speech-edit')return job(res,'Speech edit',async state=>(await import('./speech/workflow.mjs')).speechEdit(dir,m,options,data,state))
    if(route==='/sidecar')return json(res,sidecar(exportsDir,m,options,data.kind))
    if(route==='/snapshot'){
        save(dir,'v-'+Date.now(),options)
        return json(res,{versions:versionList(dir)})
    }
    if(route==='/save'){save(dir,'edit',options);return json(res,{})}
    if(route==='/photos')return job(res,'Adding photos',s=>chat(dir,m,options,{...data,localPhotos:true},s))
    if(route==='/chat')return job(res,data.localPhotos===true?'Adding photos':'Astra is editing',s=>chat(dir,m,options,data,s))
    if(route==='/codex')return job(res,'Planning your edit',state=>plan(dir,m,options,data,state))
    if(route==='/critique')return job(res,'Reviewing video',s=>critique(dir,m,options,data,s))
    if(route==='/review')return job(res,'Reviewing retention',s=>review(dir,m,options,data,s))
    const key=String(Date.now())
    if(route==='/export')return job(res,'Export MP4',async state=>{
        const destination=worker?data.destination||exportsDir:videoFolder()
        if(!fs.statSync(destination,{throwIfNoEntry:false})?.isDirectory())throw Error('Export folder unavailable. Choose another folder in Export.')
        const file=path.join(destination,'Vega-'+key+'.mp4')
        if(fs.existsSync(file))throw Error('The filename is already in use. Try saving again.')
        await render(dir,options,file,data.quality,data.fps,p=>state.progress=p,state)
        return {file}
    })
    if(route==='/blender')return job(res,'Preparing video for Blender',async state=>{
        const out=path.join(exportsDir,key);fs.mkdirSync(out)
        const video=path.join(out,'screen.mp4'),file=path.join(out,'Vega.blend')
        const duration=Math.min(lengthOf(options.cuts),6)
        let left=duration
        const cuts=[]
        for(const [a,b] of options.cuts){
            if(left<.03)break
            cuts.push([a,Math.min(b,a+left)]);left-=b-a
        }
        await render(dir,{...options,cuts},video,720,30,p=>state.progress=p*.4,state)
        state.title='Building the scene in Blender';state.progress=.42
        const frames=Math.max(1,Math.floor(duration*30))
        await run(blender,['-b','--factory-startup','-t',6,'--python-exit-code',1,'-P',path.join(root,'tools/scene.py'),'--',video,['orbit','stack','studio'].includes(data.style)?data.style:'orbit',file,frames])
        if(data.animate){
            state.title='Rendering 3D animation';state.progress=.5
            await run(blender,['-b',file,'-t',6,'-a'])
            await ff(['-framerate',30,'-i','frame_%04d.png','-i','screen.mp4','-map','0:v','-map','1:a?','-c:v','libx264','-pix_fmt','yuv420p','-c:a','copy','Vega-3D.mp4'],out)
            for(const f of fs.readdirSync(out))if(/^frame_\d{4}\.png$/.test(f))fs.unlinkSync(path.join(out,f))
        }
        return {file,key}
    })
    return json(res,{},404)
}
// The desktop binary starts this process only for the shared compositor and optional integrations.
// A private stdio channel avoids a second HTTP listener and keeps rendering away from the window.
const worker=process.argv.includes('--worker')
function startWorker(){
    const input=createInterface({input:process.stdin,crlfDelay:Infinity})
    input.on('line',line=>{
        let entry
        try{entry=JSON.parse(line)}catch{return}
        const {seq,route,body}=entry
        const send=(value,status=200)=>process.stdout.write(JSON.stringify({seq,status,value})+'\n')
        if(route==='/thumbnail'){
            stockThumb(body.key).then(({bytes,type})=>send({type,image:bytes.toString('base64')})).catch(()=>send({},404))
            return
        }
        if(route==='/quit'){quit();return}
        const req={url:route,method:'POST',headers:{host,'x-vega':'1'},input:body}
        const response={setHeader(){},send}
        handle(req,response).catch(err=>send({error:err.message||'Vega could not finish this task.'},400))
    })
    input.on('close',quit)
}
if(!worker){
const server=http.createServer((req,res)=>handle(req,res).catch(err=>{if(req.url!=='/youtube')console.error(err);if(!res.headersSent)json(res,{error:err.message},400);else res.destroy()}))
server.requestTimeout=0
server.on('error',e=>{if(e.code==='EADDRINUSE'&&process.argv.includes('--app'))openApp();else throw e})
server.listen(port,'127.0.0.1',()=>{console.log('Vega • http://'+host);if(process.argv.includes('--app'))openApp()})
}
let closing=false
if(worker)startWorker()
function videoFolder(){
    const dir=read(library,'.mp4-folder')
    return typeof dir==='string'&&path.isAbsolute(dir)?dir:exportsDir
}
function quit(){
    if(closing)return
    closing=true
    const check=()=>{
        active?.stop?.()
        if([...jobs.values()].some(s=>!s.done))return setTimeout(check,500)
        process.exit(0)
    }
    check()
}
process.on('SIGINT',quit)
if(process.argv.includes('--app')){
    const input=createInterface({input:process.stdin})
    input.on('line',cmd=>{
        if(cmd==='stop')active?.stop?.()
        if(cmd==='show')openApp()
        if(cmd==='quit')quit()
    })
    input.on('close',quit)
}


