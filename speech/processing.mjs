import fs from 'node:fs'
import path from 'node:path'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {createInterface} from 'node:readline'
import {start,root,run} from '../media.mjs'
import {audioBlocks} from '../audio.mjs'
import {soundPlan} from '../web/mixer.mjs'
import {round} from './voice.mjs'
const durationText=v=>String(+v.toFixed(8))
export const cancelled=job=>{if(job.cancelled)throw Error('Speech edit cancelled. No master was created.')}
export function begin(job,label,detail,value){
    cancelled(job)
    job.title=label;job.detail=detail;job.progress=value
}
export async function command(dir,program,args,job,options={}){
    cancelled(job)
    const proc=start(program,args,dir,options.env)
    let output='',diagnostics='',failed=false
    proc.stderr.on('data',c=>{diagnostics=(diagnostics+c).slice(-96000)})
    if(options.block)proc.stdout.on('data',options.block)
    else proc.stdout.setEncoding('utf8').on('data',c=>{output=(output+c).slice(-200000);options.status?.(c)})
    job.cancel=()=>{job.cancelled=true;proc.kill()}
    const timed=options.timeout?setTimeout(()=>{failed=true;proc.kill()},options.timeout):null
    const data=options.stream?pipeline(Readable.from(options.stream),proc.stdin):Promise.resolve()
    if(!options.stream)proc.stdin.end()
    try{
        const results=await Promise.allSettled([proc.done,data])
        cancelled(job)
        if(failed)throw Error('The local renderer did not finish in time.')
        if(!options.acceptExit)for(const r of results)if(r.status==='rejected')throw Error((diagnostics.trim()||output.trim()||r.reason?.message||'Media processing failed.').slice(-850))
        return {output,diagnostics,ok:results.every(r=>r.status==='fulfilled')}
    }finally{clearTimeout(timed);delete job.cancel}
}
export const mediaRun=(dir,args,job,options={})=>command(dir,'ffmpeg',['-nostdin','-hide_banner','-loglevel',options.info?'info':'error','-y','-protocol_whitelist','file,pipe',...args],job,options)
export async function probe(dir,file){
    const v=JSON.parse(await run('ffprobe',['-v','error','-show_entries','stream=codec_type,width,height,avg_frame_rate,duration,nb_frames:format=duration','-of','json',file],dir))
    const a=v.streams.find(v=>v.codec_type==='audio'),s=v.streams.find(v=>v.codec_type==='video')
    const [num,den]=(s?.avg_frame_rate||'0/1').split('/').map(Number)
    return {duration:+v.format.duration,audio:a?+a.duration||+v.format.duration:null,w:s?.width,h:s?.height,frames:+s?.nb_frames||0,fps:num/den||0}
}
export function frameRate(fps){
    const rates=[24,25,30,50,60,120,24000/1001,30000/1001,60000/1001]
    const match=rates.find(v=>Math.abs(v-fps)<.008)
    const n=match??Math.max(1,Math.min(120,Math.round(fps)||30))
    return {value:n,label:Number.isInteger(n)?String(n):Math.round(n*1001)+'/1001'}
}
export async function envelope(dir,file,job={}){
    const values=[]
    let square=0,count=0,remainder
    const block=buffer=>{
        let i=0
        function add(n){
            square+=n*n;count++
            if(count===160){
                values.push(Math.max(-120,Math.round(100*Math.log10(square/(160*32768**2)))/10))
                count=square=0
            }
        }
        if(remainder!==undefined){add((remainder|(buffer[0]<<8))<<16>>16);i=1;remainder=undefined}
        for(;i+1<buffer.length;i+=2)add(buffer.readInt16LE(i))
        if(i<buffer.length)remainder=buffer[i]
    }
    await mediaRun(dir,['-i',file,'-vn','-map','0:a:0','-ac','1','-ar','16000','-f','s16le','pipe:1'],job,{block})
    if(count)values.push(Math.max(-120,Math.round(100*Math.log10(square/(count*32768**2)))/10))
    return values
}

// Make a single frame-quantized EDL. Video and audio are cut by the same graph.
export function cutGraph(cuts,rate){
    const graph=[],labels=[]
    let output=0
    for(const [i,[a,b]] of cuts.entries()){
        const first=Math.round(a*rate.value),n=Math.max(1,Math.round((output+b-a)*rate.value)-Math.round(output*rate.value))
        const start=durationText(first/rate.value),end=durationText((first+n)/rate.value),d=n/rate.value
        const samples=Math.round((output+d)*48000)-Math.round(output*48000)
        const fade=durationText(Math.min(.015,d*.45))
        graph.push('[0:v:0]trim=start='+start+':end='+end+',setpts=PTS-STARTPTS,fps='+rate.label+':start_time=0:eof_action=pass,tpad=stop_mode=clone:stop=2,trim=end_frame='+n+',setpts=PTS-STARTPTS[v'+i+']')
        graph.push('[0:a:0]atrim=start='+start+':end='+end+',asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,apad=whole_len='+samples+',atrim=end_sample='+samples+',afade=t=in:st=0:d='+fade+',afade=t=out:st='+durationText(d-fade)+':d='+fade+'[a'+i+']')
        labels.push('[v'+i+'][a'+i+']')
        output+=d
    }
    graph.push(labels.join('')+'concat=n='+cuts.length+':v=1:a=1[v][a]')
    return {graph:graph.join(';\n'),duration:output,frames:Math.round(output*rate.value)}
}
export async function cutSource(dir,out,cuts,rate,job){
    const {graph,duration,frames}=cutGraph(cuts,rate)
    fs.writeFileSync(path.join(out,'cuts.ffgraph'),graph)
    const args=['-i',path.join(dir,'source.mp4'),'-filter_complex_threads','2','-/filter_complex','cuts.ffgraph',
        '-map','[v]','-map','[a]','-c:v','libx264','-preset','veryfast','-threads','6','-pix_fmt','yuv420p','-crf','16','-g',Math.round(rate.value*1.5),'-r',rate.label,'-c:a','pcm_s16le','cut.mkv']
    await mediaRun(out,args,job)
    const info=await probe(out,'cut.mkv')
    if(Math.abs(info.duration-duration)>Math.max(.08,1.25/rate.value))throw Error('The cut is shorter than the timing plan. Check the source before continuing.')
    return {duration,frames}
}
async function normalize(dir,source,target,goal,job,filter='anull',peak=-1.2){
    const params='loudnorm=I='+goal+':TP='+peak+':LRA=8'
    const measured=await mediaRun(dir,['-i',source,'-vn','-af',filter+','+params+':print_format=json','-f','null','-'],job,{info:true})
    const raw=measured.diagnostics.match(/\{\s*"input_i"[^{}]+\}/)?.[0]
    if(!raw)throw Error('Loudness measurement failed.')
    const stats=JSON.parse(raw)
    if(!Number.isFinite(+stats.input_i))throw Error('This track is too short or too quiet to measure loudness.')
    const eq=params+':measured_I='+stats.input_i+':measured_TP='+stats.input_tp+':measured_LRA='+stats.input_lra+':measured_thresh='+stats.input_thresh+':offset='+stats.target_offset+':linear=true'
    await mediaRun(dir,['-i',source,'-vn','-af',filter+','+eq+',aresample=48000,alimiter=limit='+Number((10**(peak/20)).toFixed(6))+':attack=5:release=60:level=0:latency=1','-ac','2','-ar','48000','-c:a','pcm_s24le',target],job)
    return {integrated:+stats.input_i,peak:+stats.input_tp,target:goal}
}
export function dropTime(env){
    if(env.length<100)return 0
    let best=2,at=0
    const avg=(a,b)=>env.slice(a,b).reduce((s,v)=>s+Math.max(-65,v),0)/(b-a)
    for(let i=55;i<env.length-35;i+=5){
        const level=avg(i,i+35),change=level-avg(i-55,i)
        const score=change+level*.16
        if(level>-38&&score>best){best=score;at=i*.01}
    }
    return round(at)
}
export async function mixSpeech(dir,tmp,m,o,d,job,options){
    const speech=await normalize(tmp,'cut.mkv','voice.wav',-14,job,'highpass=f=80')
    const plan=soundPlan(m,o),meta={speech,duck:false,targetGap:options.gap}
    const tracks=plan.tracks.filter(c=>!c.muted&&c.volume>0&&c.at<d)
    const hasMusic=tracks.length>0,hasEffects=plan.cues.length>0
    let input='voice.wav'
    const writeBed=async (name,plan)=>mediaRun(tmp,['-f','f32le','-ar','48000','-ac','2','-i','pipe:0','-c:a','pcm_s24le',name],job,{stream:audioBlocks(plan,d,dir)})
    if(hasMusic){
        const bed=soundPlan(m,{...o,audioClips:tracks.map(c=>({...c,duck:false})),sounds:[],soundFx:false})
        await writeBed('bed.wav',bed)
        await normalize(tmp,'bed.wav','music.wav',-24+(15-options.gap),job)
        const chain='[0:a]asplit=2[speech][key];[key]apad=pad_dur=2[sc];[1:a]apad=pad_dur=2[bed];[bed][sc]sidechaincompress=threshold=0.10:ratio=3:attack=20:release=380,apad,atrim=duration='+durationText(d)+'[soft];[speech][soft]amix=inputs=2:duration=longest:normalize=0,apad,atrim=duration='+durationText(d)+'[out]'
        await mediaRun(tmp,['-i','voice.wav','-i','music.wav','-filter_complex',chain,'-map','[out]','-c:a','pcm_f32le','mixed.wav'],job)
        input='mixed.wav';meta.duck=true
    }
    if(hasEffects){
        await writeBed('fx.wav',{...plan,tracks:[]})
        await mediaRun(tmp,['-i',input,'-i','fx.wav','-filter_complex','[0:a][1:a]amix=inputs=2:duration=longest:normalize=0','-c:a','pcm_f32le','mixed-fx.wav'],job)
        input='mixed-fx.wav'
    }
    await normalize(tmp,input,'master.wav',-14,job,'anull',-1.5)
    const info=await probe(tmp,'master.wav')
    if(Math.abs(info.duration-d)>.055)throw Error('The audio duration differs from the approved cut.')
    return {...meta,duration:info.duration}
}
export async function measureMaster(dir,file,job){
    const stats=await mediaRun(dir,['-i',file,'-vn','-af','ebur128=peak=true:framelog=verbose','-f','null','-'],job,{info:true})
    const part=stats.diagnostics.split('Summary:').at(-1)
    const loudness=Number(part.match(/I:\s*([-\d.]+) LUFS/)?.[1])
    const peak=Number(part.match(/Peak:\s*([-\d.]+) dBFS/)?.[1])
    if(!Number.isFinite(loudness)||!Number.isFinite(peak))throw Error('Could not verify the final sound levels.')
    return {loudness,peak}
}
export async function transcribeCheck(tmp,file,lang,job,from,to){
    const proc=start(process.env.VEGA_PYTHON||'python',['-I',path.join(root,'tools','speech-check.py'),file,lang,'check-spans.json'],tmp)
    job.cancel=()=>{job.cancelled=true;proc.kill()}
    proc.stdin.end()
    const words=[],excerpts=[],notes=[]
    try{
        for await(const line of createInterface({input:proc.stdout})){
            if(!line.startsWith('{'))continue
            const v=JSON.parse(line)
            if(v.words)words.push(...v.words)
            if(v.excerpt)excerpts.push(v.excerpt)
            if(v.progress)job.progress=from+(to-from)*v.progress
            if(v.note)notes.push(v.note)
        }
        await proc.done
        return {words,excerpts,notes}
    }finally{delete job.cancel;cancelled(job)}
}
