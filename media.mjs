import {sourceFile} from './web/editing.mjs'
import {overlayDecoder} from './overlay-frames.mjs'
import {validateExtras} from './project-files.mjs'
import {spawn} from 'node:child_process'
import {useCanvasFactory} from './web/motion.mjs'
import {validShort} from './web/shorts.mjs'
import {exportClock,soundtrack} from './audio.mjs'
import {findAsset,wallpaper,previewScene} from './web/assets.mjs'
import {drawScene} from './web/scenes.mjs'
import {createCanvas,ImageData,GlobalFonts,loadImage} from '@napi-rs/canvas'
import fs from 'node:fs'
import path from 'node:path'
import {draw,dimensions,locate,lengthOf,clamp} from './web/engine.mjs'
useCanvasFactory(createCanvas)
for(const lang of ['latin','cyrillic'])GlobalFonts.registerFromPath('node_modules/@fontsource/montserrat/files/montserrat-'+lang+'-800-normal.woff2','VegaMont')
for(const lang of ['latin','cyrillic'])GlobalFonts.registerFromPath('node_modules/@fontsource/montserrat/files/montserrat-'+lang+'-900-normal.woff2','VegaPop')
export const root=process.cwd()
export const dataRoot=process.env.VEGA_DATA?path.resolve(process.env.VEGA_DATA):root
export const library=path.join(dataRoot,'library')
export const exportsDir=path.join(!process.env.VEGA_DATA&&process.env.LOCALAPPDATA
    ?path.join(process.env.LOCALAPPDATA,'Vega Editor'):dataRoot,'Exports')
for(const p of [library,exportsDir])fs.mkdirSync(p,{recursive:true})
export function start(program,args,cwd=root,env=process.env){
    const proc=spawn(program,args.map(String),{cwd,env,windowsHide:true,stdio:'pipe'})
    let err=''
    proc.stderr.on('data',buf=>err=(err+buf).slice(-3000))
    proc.stdin.on('error',()=>{})
    proc.done=new Promise((resolve,reject)=>{
        proc.on('error',reject)
        proc.on('close',code=>code===0?resolve():reject(Error(err.trim().slice(-900)||program+' stopped')))
    })
    proc.done.catch(()=>{})
    return proc
}
export async function run(program,args,cwd,input=''){
    const proc=start(program,args,cwd)
    proc.stdin.end(input)
    let result=''
    proc.stdout.setEncoding('utf8').on('data',s=>result+=s)
    await proc.done
    return result
}
export const ffargs=['-hide_banner','-loglevel','error','-y','-protocol_whitelist','file,pipe']
export const ff=(args,dir)=>run('ffmpeg',[...ffargs,...args],dir)
const json=(dir,key)=>JSON.parse(fs.readFileSync(path.join(dir,key+'.json'),'utf8'))
export function save(dir,key,data){
    const p=path.join(dir,key+'.json')
    fs.writeFileSync(p+'.tmp',JSON.stringify(data));fs.renameSync(p+'.tmp',p)
}
export function read(dir,key,fallback=null){
    try{return json(dir,key)}catch{return fallback}
}
export function metadata(dir){
    const m=read(dir,'meta')
    if(!m)return null
    return {...m,...read(dir,'speech',{}),...read(dir,'faces',{})}
}
export function project(id){
    if(!/^(demo|[a-f0-9-]{36})$/.test(id))throw Error('Project not found')
    return path.join(library,id)
}
async function probe(dir,file){
    const data=JSON.parse(await run('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_streams','-show_format','-of','json',file],dir))
    const v=data.streams.find(s=>s.codec_type==='video'&&!s.disposition?.attached_pic)
    if(!v||!(Number(data.format.duration)>0)||!v.width||v.width*v.height>34000000)throw Error('Video is unreadable or resolution is too high')
    const a=data.streams.find(s=>s.codec_type==='audio')
    const [num,den]=v.avg_frame_rate.split('/')
    return {w:v.width,h:v.height,duration:Number(v.duration||data.format.duration),sound:!!a,fps:Math.round(num/den)||30,
        compatible:v.codec_name==='h264'&&v.pix_fmt==='yuv420p'&&(!a||a.codec_name==='aac')&&!v.side_data_list?.some(s=>s.rotation)}
}
async function scan(dir,args,size,handle){
    const p=start('ffmpeg',[...ffargs,'-i','source.mp4',...args,'pipe:1'],dir)
    let pending=Buffer.alloc(0)
    for await(const buf of p.stdout){
        let chunk=Buffer.concat([pending,buf]),i=0
        while(i+size<=chunk.length){handle(chunk.subarray(i,i+size));i+=size}
        pending=chunk.subarray(i)
    }
    await p.done
}
export async function prepare(dir,name,raw=false){
    if(raw){
        const info=await probe(dir,'input')
        await ff(['-i','input','-map','0:V:0','-map','0:a:0?',...(info.compatible?['-c','copy']:['-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2','-pix_fmt','yuv420p','-c:v','libx264','-preset','veryfast','-crf',18,'-c:a','aac']),'-movflags','faststart','source.mp4'],dir)
        fs.unlinkSync(path.join(dir,'input'))
    }
    const m=await probe(dir,'source.mp4')
    const motion=[],audio=[]
    let last
    await scan(dir,['-vf','fps=2:start_time=0,scale=64:36:flags=area,format=gray','-an','-f','rawvideo'],2304,frame=>{
        let sum=0
        if(last)for(let j=0;j<frame.length;j++)sum+=Math.abs(frame[j]-last[j])
        motion.push(sum/frame.length/255)
        last=frame
    })
    if(m.sound)await scan(dir,['-vn','-ac',1,'-ar',4000,'-f','s16le'],2000,buf=>{
        let sum=0
        for(let j=0;j<2000;j+=2)sum+=(buf.readInt16LE(j)/32768)**2
        audio.push(Math.sqrt(sum/1000))
    })
    await ff(['-i','source.mp4','-vf','fps='+18/m.duration+':start_time=0:round=up,scale=448:252:force_original_aspect_ratio=decrease,pad=448:252:(ow-iw)/2:(oh-ih)/2,tile=18x1','-frames:v',1,'-q:v',3,'cards.jpg'],dir)
    await ff(['-i','cards.jpg','-vf','scale=2880:90:flags=area','-frames:v',1,'-q:v',3,'thumb.jpg'],dir)
    const {track,marks,cursorEmbedded,recorded,pointerSamples}=read(dir,'track',{track:[],marks:[]})
    const meta={...m,name,hasCards:true,id:path.basename(dir),track,marks,cursorEmbedded,recorded,pointerSamples,motion,audio,clicks:track.filter(p=>p[3]&&p[4])}
    save(dir,'meta',meta)
    return meta
}
export function validate(m,o){
    const numeric=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b
    if(!o||(o.short!==undefined&&!validShort(o.short))||!Array.isArray(o.cuts)||!o.cuts.length||o.cuts.length>(o.speech?.id?1600:200)||!Array.isArray(o.zooms)||o.zooms.length>1000||
        !['source','wide','portrait','square'].includes(o.ratio)||!['contain','cover'].includes(o.fit)||
        !o.cuts.every(([a,b],i)=>numeric(a,i?o.cuts[i-1][1]:0,m.duration)&&numeric(b,a+.02,m.duration+.001))||
        !o.zooms.every(([a,b,x,y,z,mode,off])=>(mode===undefined||['auto','manual'].includes(mode))&&(off===undefined||typeof off==='boolean')&&numeric(a,0,m.duration)&&numeric(b,a,m.duration+.01)&&numeric(x,0,1)&&numeric(y,0,1)&&numeric(z,1,3))||
        !['size','volume','radius','bg','pad','smooth','blur'].every(k=>numeric(o[k],0,250))||o.pad>30||
        !Object.entries({zoomBlur:[0,100],panBlur:[0,100],zoomSpeed:[40,240],zoomScale:[1,3],shadow:[0,100],idle:[0,10]}).every(([key,range])=>o[key]===undefined||numeric(o[key],...range))||
        typeof o.title!=='string'||o.title.length>180)throw Error('Check edit settings and clip boundaries')
    return validateExtras(m,o)
}
const enc=['-c:v','libx264','-threads',6,'-preset','veryfast','-crf',17,'-pix_fmt','yuv420p']
export function encodingJob(dir,state){
    const workers=new Set()
    let cancelled=false
    function cancel(){
        cancelled=true
        for(const p of workers){p.kill();p.stdout.destroy()}
    }
    if(state)state.cancel=cancel
    const spawn=args=>{
        if(cancelled)throw Error('Export cancelled')
        const p=start('ffmpeg',[...ffargs,...args],dir)
        workers.add(p)
        p.once('close',()=>workers.delete(p))
        return p
    }
    const run=async args=>{const p=spawn(args);p.stdin.end();await p.done}
    const finish=async()=>{
        if(state)delete state.cancel
        for(const p of workers){p.kill();p.stdout.destroy()}
        await Promise.allSettled([...workers].map(p=>p.done))
        if(cancelled)throw Error('Export cancelled')
    }
    return {spawn,run,finish}
}
const raw=(w,h,fps)=>['-f','rawvideo','-pix_fmt','rgba','-s',w+'x'+h,'-r',fps,'-i','pipe:0']
async function pipePixels(proc,canvas){
    // Flush before overwriting the next frame. Do not retain a promise per frame.
    const pixels=canvas.data()
    if(proc.stdin.destroyed)throw Error('Video encoder stopped')
    await new Promise((resolve,reject)=>proc.stdin.write(pixels,e=>e?reject(e):resolve()))
}
export async function render(dir,o,file,quality,fps,progress=()=>{},state){
    const m=metadata(dir)
    validate(m,o)
    const [w,h]=dimensions(m,o,quality)
    if(Math.max(w,h)>4096||![720,1080].includes(quality)||![30,60].includes(fps))throw Error('Choose up to 1080p and 30 or 60 fps')
    const clock=exportClock(o,fps)
    const {videoFrames:frames,d,filter,ss,read}=clock
    const tail=clock.frames-frames
    const tailFilter=tail>0?`,tpad=stop_mode=add:stop=${tail}:color=black`:''
    const vf="fps="+fps+":start_time=0:round=near:eof_action=pass,tpad=stop_mode=clone:stop=2,select='"+filter+"',setpts=N/("+fps+"*TB)"
    const src=['-ss',ss,'-t',read,'-i','source.mp4']
    const target=path.resolve(dir,file),part=target+'.part.mp4',sound=target+'.part.m4a'
    const job=encodingJob(dir,state)
    try{
        const hasAudio=await soundtrack(m,o,clock,fps,sound,job.spawn,dir)
        const audio=hasAudio?['-i',sound,'-map','0:v:0','-map','1:a:0','-c:a','copy']:['-map','0:v:0','-an']
        const out=[...enc,'-t',d,'-movflags','+faststart',part]
        const plain=!m.blank&&!o.effects?.length&&!o.layers?.length&&!o.scenes?.length&&!o.captions&&!o.short&&!o.pad&&!o.radius&&!o.zooms.length&&!o.title&&(!o.show||!m.track.length)
        if(m.blank){
            const encoder=job.spawn([...raw(w,h,fps),...audio,...(tail?['-vf',tailFilter.slice(1)]:[]),...out])
            const output=createCanvas(w,h),g=output.getContext('2d')
            const img=createCanvas(16,16)
            const assets={images:new Map()}
            for(const ref of o.sources||[])assets.images.set(ref.id,await loadImage(path.join(dir,sourceFile(ref))))
            const overlays=overlayDecoder(o,assets,job,fps,quality)
            for(let i=0;i<frames;i++){
                const at=locate(o.cuts,i/fps)
                if(overlays)await overlays(at)
                draw(g,img,m,o,at,assets)
                await pipePixels(encoder,output)
                if(i%8===0)progress(i/frames)
            }
            encoder.stdin.end();await encoder.done
        }else if(plain&&(o.fit==='cover'&&!o.autoFace||Math.abs(w/h-m.w/m.h)<.001)){
            const fit=o.fit==='cover'?'increase,crop='+w+':'+h:'decrease,pad='+w+':'+h+':(ow-iw)/2:(oh-ih)/2'
            await job.run([...src,...audio,'-vf',vf+',scale='+w+':'+h+':force_original_aspect_ratio='+fit+',setsar=1'+tailFilter,...out])
        }else{
            await composite(dir,m,o,w,h,fps,frames,progress,job,src,vf,audio,tail?['-vf',tailFilter.slice(1),...out]:out)
        }
        fs.renameSync(part,target)
        progress(1)
    }finally{
        try{await job.finish()}finally{
            for(const f of [part,sound])fs.rmSync(f,{force:true})
        }
    }
}
async function composite(dir,m,o,w,h,fps,frames,progress,job,src,vf,audio,out){
    const assets={images:new Map()}
    if(o.scenes?.some(s=>s.kind==='cards')){
        assets.cards=await loadImage(path.join(dir,fs.existsSync(path.join(dir,'cards.jpg'))?'cards.jpg':'thumb.jpg'))
    }
    for(const ref of o.sources||[]){
        if(o.scenes?.some(s=>s.asset===ref.id||s.kind==='cards')||o.effects?.some(e=>e.nodes.some(n=>n.asset===ref.id)))assets.images.set(ref.id,await loadImage(path.join(dir,sourceFile(ref))))
    }
    const sw=Math.max(2,Math.round(m.w*Math.min(1,Math.max(w/m.w,h/m.h)*1.4)/2)*2)
    const sh=Math.max(2,Math.round(sw*m.h/m.w/2)*2)
    const decode=job.spawn([...src,'-vf',vf+',scale='+sw+':'+sh,'-an','-pix_fmt','rgba','-f','rawvideo','pipe:1'])
    const encode=job.spawn([...raw(w,h,fps),...audio,...out])
    const frame=createCanvas(sw,sh),buffer=new Uint8ClampedArray(sw*sh*4),source=frame.getContext('2d')
    const overlays=overlayDecoder(o,assets,job,fps,Math.min(w,h))
    const output=createCanvas(w,h),g=output.getContext('2d')
    let offset=0,n=0
    for await(const chunk of decode.stdout){
        let i=0
        while(i<chunk.length){
            const take=Math.min(chunk.length-i,buffer.length-offset)
            buffer.set(chunk.subarray(i,i+take),offset);i+=take;offset+=take
            if(offset===buffer.length){
                source.putImageData(new ImageData(buffer,sw,sh),0,0)
                const at=locate(o.cuts,n/fps)
                if(overlays)await overlays(at)
                draw(g,frame,m,o,at,assets)
                await pipePixels(encode,output)
                offset=0;n++
                if(n%8===0)progress(clamp(n/frames,0,.99))
            }
        }
    }
    await decode.done
    encode.stdin.end();await encode.done
    if(n!==frames)throw Error('The source ended early. Check the last clip and try again.')
}
// Input is the frame-accurate speech cut. Source-time overlays are still
// evaluated against the original timeline via locate(), exactly as in preview.
export async function renderSpeechBase(dir,m,o,src,voice,target,spec,state){
    const {w,h,rate,frames}=spec,job=encodingJob(dir,state)
    const vf='fps='+rate.label+':start_time=0:eof_action=pass,tpad=stop_mode=clone:stop=2,trim=end_frame='+frames
    const options={...o,speech:null}
    const audio=['-i',voice,'-map','0:v:0','-map','1:a:0','-c:a','aac','-b:a','256k','-ar','48000']
    try{
        await composite(dir,m,options,w,h,rate.value,frames,v=>state.progress=.37+v*.11,job,['-i',src],vf,audio,
            [...enc,'-crf',16,'-g',Math.round(rate.value*1.5),'-movflags','+faststart',target])
    }finally{await job.finish()}
}
export async function saveAsset(key,state={}){
    const item=findAsset(key)
    if(!item)throw Error('Unknown asset')
    const base=path.join(exportsDir,'Vega-'+key+'-'+Date.now())
    if(item.duration){
        const file=base+'.wav'
        fs.copyFileSync(path.join(root,'web','sound',item.id+'.wav'),file,fs.constants.COPYFILE_EXCL)
        return {file}
    }
    const w=1920,h=1080,fps=60,frames=(item.type==='motion'?3.5:12)*fps
    const file=base+'.mp4',part=base+'.part.mp4'
    const job=encodingJob(exportsDir,state)
    const canvas=createCanvas(w,h),g=canvas.getContext('2d')
    const src=createCanvas(w,h),sg=src.getContext('2d')
    try{
        const encoder=job.spawn([...raw(w,h,fps),...enc,'-movflags','+faststart',part])
        for(let i=0;i<frames;i++){
            const t=i/fps
            if(item.type==='background')wallpaper(g,w,h,key,t)
            else{
                wallpaper(sg,w,h,'dusk',t*.34)
                g.drawImage(src,0,0)
                drawScene(g,src,{w,h},{speaker:'off',scenes:[previewScene(item)]},t)
            }
            await pipePixels(encoder,canvas)
            if(i%4===0)state.progress=i/frames
        }
        encoder.stdin.end();await encoder.done
        fs.renameSync(part,file)
        return {file}
    }finally{
        try{await job.finish()}finally{fs.rmSync(part,{force:true})}
    }
}

