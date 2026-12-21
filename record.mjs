import {start,run,ff,save,prepare,root} from './media.mjs'
import path from 'node:path'
import fs from 'node:fs'
import {createInterface} from 'node:readline'

const program=path.join(root,'bin','Capture.exe')
export async function sources(windows=false){
    return JSON.parse(await run(program,['sources',...(windows?['windows']:[])]))
}
export async function area(display){
    if(!Number.isInteger(display)||display<0||display>64)throw Error('Choose a display first')
    return JSON.parse(await run(program,['pick',display]))
}
const power=(dir)=>{const s=fs.statfsSync(dir);return s.bavail*s.bsize}
const rate=input=>input===60?60:30
function settings(data){
    const args=[]
    if(data.embedded===true)args.push('embedded')
    if(data.system)args.push('system')
    if(data.mic)args.push('mic')
    const source=data.source||'screen'
    if(!['window','area','screen'].includes(source))throw Error('Choose a valid recording source')
    if(source==='window'){
        if(!/^[1-9]\d{0,15}$/.test(data.hwnd)||!Number.isInteger(data.pid)||data.pid<1)throw Error('Choose an open window')
        args.push('hwnd='+data.hwnd,'pid='+data.pid)
    }else{
        if(!Number.isInteger(data.display??0)||(data.display??0)<0||(data.display??0)>64)throw Error('Choose a display first')
        args.push('display='+(data.display??0))
        if(source==='area'){
            args.push('area')
            for(const k of ['x','y','w','h']){
                const n=data.rect?.[k]
                if(!Number.isInteger(n)||n<0||n>32768)throw Error('Draw a recording area on the selected display')
                args.push(k+'='+n)
            }
        }
    }
    return args
}
export function parseEvents(log,d,size){
    const track=[],marks=[]
    let samples
    for(const line of log.trim().split(/\r?\n/)){
        const [ms,x,y,down,visible,kind,held,w,h]=line.split(/\s+/)
        const t=Math.min(+ms/1000,Math.max(0,d-.00001))
        if(!Number.isFinite(t)||t<0)continue
        if(x==='mark'){marks.push(t);continue}
        if(x==='samples'){
            samples={polls:+y,inside:+down,visible:+visible,positions:+kind,info:+held,moves:+w}
            continue
        }
        if(!Number.isFinite(+x)||!Number.isFinite(+y)||!['0','1'].includes(visible))continue
        const px=+x/(+w||size.w),py=+y/(+h||size.h)
        const show=visible==='1'&&px>=0&&px<=1&&py>=0&&py<=1
        track.push([t,show?px:0,show?py:0,+(show&&down==='1'),+show,show&&['hand','text'].includes(kind)?kind:'arrow',+(show&&held==='1')])
    }
    return {track,marks,samples}
}
async function take(dir,data,dims,endOnEvent){
    const args=settings(data)
    const fps=rate(data.fps)
    if(dims)args.push('outw='+dims.w,'outh='+dims.h)
    if(data.hardware)args.push('hardware')
    const p=start(program,[...args,'fps='+fps],dir)
    const lines=createInterface({input:p.stdout})[Symbol.asyncIterator]()
    const initial=await lines.next()
    if(initial.done){await p.done;throw Error('Unable to open the recording source')}
    const size=JSON.parse(initial.value.replace(/^\uFEFF/,''))
    if((await lines.next()).value!=='ready'){await p.done;throw Error('Could not start recording')}
    p.stdin.write('start\n')
    const started=Date.now()
    let sent=false
    const stop=()=>{
        if(sent)return
        sent=true;p.stdin.end('stop\n')
    }
    lines.next().then(({value})=>{if(!sent)endOnEvent(value==='pause'?'pause':'stop')},()=>endOnEvent('stop'))
    const done=p.done.then(async()=>{
        const info=JSON.parse(await run('ffprobe',['-v','error','-show_entries','format=duration:stream=width,height','-of','json','video.mkv'],dir))
        const d=Number(info.format.duration)
        if(!Number.isFinite(d)||d<.015)throw Error('The recording was too short')
        const log=fs.readFileSync(path.join(dir,'events.txt'),'utf8')
        return {...parseEvents(log,d,size),d,dir,w:info.streams[0].width,h:info.streams[0].height}
    })
    return {started,done,stop}
}
const stemNames=['mic','system']
export async function joinTakes(dir,parts,data){
    const track=[],marks=[]
    let time=0
    for(const part of parts){
        for(const [t,...entry] of part.track)track.push([time+t,...entry])
        for(const t of part.marks)marks.push(time+t)
        time+=part.d
    }
    save(dir,'track',{track,marks,cursorEmbedded:data.embedded===true,recorded:true,
        pointerSamples:parts.reduce((sum,p)=>sum+(p.samples?.polls||0),0)})
    const paths=parts.map(p=>path.basename(p.dir))
    const stems=stemNames.filter(k=>data[k])
    const inputs=[]
    for(const name of ['video',...stems]){
        const file=name==='video'?'video.mkv':name+'.wav'
        const concat=paths.map((p,i)=>'file '+p+'/'+file+'\nduration '+parts[i].d.toFixed(6)+'\n').join('')
        fs.writeFileSync(path.join(dir,name+'.txt'),concat)
        inputs.push('-f','concat','-safe',1,'-i',name+'.txt')
    }
    const filters=stems.map((k,i)=>'['+(i+1)+':a]aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,apad,atrim=end='+time+'['+k+']')
    const mix=stems.length===2?'[mic][system]amix=inputs=2:normalize=0,alimiter=limit=0.965:latency=1[mixed]':''
    const audio=stems.length?['-filter_complex',[...filters,mix].filter(Boolean).join(';'),'-map',mix?'[mixed]':'['+stems[0]+']','-c:a','aac','-b:a','192k']:[]
    await ff([...inputs,'-map','0:v:0',...audio,'-c:v','copy','-movflags','faststart','source.mp4'],dir)
    const meta=await prepare(dir,'Record '+new Date().toLocaleString('en-US'))
    if(meta.duration<time-.24)throw Error('One part did not save correctly. The original capture files are still in your project folder.')
    for(const p of parts){
        for(const f of ['video.mkv','events.txt',...stems.map(k=>k+'.wav')])fs.rmSync(path.join(p.dir,f),{force:true})
        try{fs.rmdirSync(p.dir)}catch{}
    }
    for(const name of ['video',...stems])fs.rmSync(path.join(dir,name+'.txt'),{force:true})
    return meta
}
export async function record(dir,data,state){
    if(power(dir)<600e6)throw Error('Free at least 600 MB before recording.')
    settings(data)
    const parts=[]
    let finish,resolve,fail,live,action=null,closed=false,lowSpace=false,monitor,ended=false
    const done=new Promise((yes,no)=>{resolve=yes;fail=no})
    const running=()=>{state.started=live.started;state.paused=false;state.title='Recording'}
    const stop=()=>request('stop')
    const pause=()=>request('pause')
    function request(cmd){
        if(closed)return
        if(cmd==='stop')ended=true
        if(live){
            if(!action)action=cmd
            live.stop()
        }else if(state.paused&&ended)finish()
    }
    function failed(e){
        clearInterval(monitor);closed=true;live?.stop();fail(e)
    }
    finish=async()=>{
        if(closed)return
        closed=true
        clearInterval(monitor)
        state.paused=false;state.started=null;state.title='Processing recording'
        try{
            const meta=await joinTakes(dir,parts,data)
            resolve({...meta,lowSpace})
        }catch(e){fail(e)}
    }
    async function begin(){
        state.title='Preparing recorder';state.paused=false
        const sub=path.join(dir,'take-'+parts.length)
        fs.mkdirSync(sub,{recursive:true})
        action=null
        live=await take(sub,data,parts[0],request)
        running()
        if(ended)live.stop()
        live.done.then(part=>{
            live=null
            parts.push(part)
            state.elapsed=(state.elapsed||0)+part.d
            state.started=null
            if(ended||action!=='pause')return finish()
            state.paused=true;state.title='Recording paused'
        }).catch(failed)
    }
    const resume=()=>{
        if(closed||!state.paused)return
        begin().catch(e=>{
            if(ended)finish()
            else {state.paused=true;state.title='Paused • '+e.message.slice(0,130)}
        })
    }
    await begin()
    monitor=setInterval(()=>{
        if(!live||closed)return
        let bytes=0
        for(const f of ['video.mkv','system.wav','mic.wav']){
            bytes+=fs.statSync(path.join(dir,'take-'+parts.length,f),{throwIfNoEntry:false})?.size||0
        }
        if(power(dir)<bytes+parts.reduce((n,part)=>n+(fs.statSync(path.join(part.dir,'video.mkv'),{throwIfNoEntry:false})?.size||0),0)+450e6){lowSpace=true;stop()}
    },1800)
    return {done,stop,pause,resume}
}
