import path from 'node:path'
import fs from 'node:fs'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {soundPlan,editDuration} from './web/mixer.mjs'
import {findAsset} from './web/assets.mjs'

const sr=48000
// Commit each cut to a frame of the output once. Rounding the running length
// prevents a small error at each cut from growing into a lip-sync problem.
export function exportClock(o,fps){
    const first=Math.floor(o.cuts[0][0]*fps+1e-6)
    let duration=0,frames=0
    const spans=[]
    for(const [a,b] of o.cuts){
        duration+=b-a
        const end=Math.round(duration*fps),count=end-frames
        if(count<=0)continue
        const start=Math.max(spans.at(-1)?.[1]||0,Math.round(a*fps)-first)
        if(spans.at(-1)?.[1]===start)spans.at(-1)[1]+=count
        else spans.push([start,start+count])
        frames=end
    }
    if(!frames)throw Error('Select at least one video frame.')
    const videoFrames=frames
    frames=Math.max(videoFrames,Math.round(editDuration(o)*fps))
    return {frames,videoFrames,d:frames/fps,ss:first/fps,read:(spans.at(-1)[1]+2)/fps,
        filter:spans.map(([a,b])=>'between(n,'+a+','+(b-1)+')').join('+')}
}
function pcmSource(dir,id){
    const asset=findAsset(id)
    if(!asset&&!/^[a-f0-9-]{36}$/.test(id))throw Error('Invalid audio source.')
    const filename=asset?path.join('web','sound',id+'.wav'):path.join(dir,'music-'+id+'.wav')
    const fd=fs.openSync(filename,'r'),header=Buffer.alloc(44)
    try{
        fs.readSync(fd,header,0,44,0)
        const length=(fs.fstatSync(fd).size-44)/4
        if(header.toString('ascii',0,4)!=='RIFF'||header.readUInt32LE(24)!==sr||header.readUInt16LE(22)!==2||header.readUInt16LE(34)!==16||header.toString('ascii',36,40)!=='data'||!Number.isInteger(length)||length<1)throw Error('Invalid sound file.')
        return {length,close:()=>fs.closeSync(fd),read:(buf,at,count)=>{
            if(fs.readSync(fd,buf,0,count*4,44+at*4)!==count*4)throw Error('Audio data is incomplete.')
        }}
    }catch(e){fs.closeSync(fd);throw e}
}
export function* audioBlocks(plan,d,dir='.'){
    const size=9600,n=Math.round(sr*d),bank=new Map()
    const buf=Buffer.alloc(size*4),samples=new Int16Array(buf.buffer,buf.byteOffset,size*2)
    const clips=[...plan.tracks.filter(c=>!c.muted&&c.volume).map(c=>({c,at:Math.round(c.at*sr),end:Math.round((c.at+c.length)*sr),offset:Math.round(c.offset*sr)})),
        ...plan.cues.map(v=>({cue:v,at:Math.round(v.at*sr),end:Math.round(v.end*sr),offset:Math.round((v.offset||0)*sr)}))].sort((a,b)=>a.at-b.at)
    try{
        let first=0
        for(let i=0;i<n;i+=size){
            const count=Math.min(n-i,size),out=new Float32Array(count*2)
            while(first<clips.length&&clips[first].end<=i)first++
            for(let k=first;k<clips.length&&clips[k].at<i+count;k++){
                const {c,cue,at,end,offset}=clips[k]
                if(end<=i)continue
                const id=(c||cue).id
                if(!bank.has(id))bank.set(id,pcmSource(dir,id))
                const pcm=bank.get(id)
                let cursor=Math.max(i,at)
                const stop=Math.min(end,i+count)
                while(cursor<stop){
                    let pos=cursor-at+offset
                    if(c?.loop)pos%=pcm.length
                    if(pos>=pcm.length)break
                    const chunk=Math.min(stop-cursor,pcm.length-pos)
                    pcm.read(buf,pos,chunk)
                    for(let j=0;j<chunk;j++){
                        const gain=(c?plan.trackGain(c,(cursor+j)/sr):cue.volume)/32768
                        const p=(cursor-i+j)*2
                        out[p]+=samples[2*j]*gain;out[p+1]+=samples[2*j+1]*gain
                    }
                    cursor+=chunk
                }
            }
            yield Buffer.from(out.buffer)
        }
    }finally{for(const entry of bank.values())entry.close()}
}
export async function soundtrack(m,o,clock,fps,dest,spawn,dir){
    const plan=soundPlan(m,o)
    const mix=!!(plan.tracks.length||plan.cues.length)
    if(!mix&&!plan.source)return false
    const {d,ss,read,filter}=clock
    const args=[],chain=[]
    if(plan.source){
        args.push('-ss',ss,'-t',read,'-i','source.mp4')
        chain.push("[0:a:0]aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,apad=whole_len="+Math.ceil(read*sr)+",asetnsamples=n="+sr/fps+":p=1,aselect='"+filter+"',asetpts=N/SR/TB,volume="+plan.source+"[original]")
    }
    if(mix)args.push('-f','f32le','-ar',sr,'-ac',2,'-i','pipe:0')
    const mixIn=plan.source&&mix?'[original][1:a]amix=inputs=2:duration=longest:normalize=0,':plan.source?'[original]':'[0:a]'
    chain.push(mixIn+'alimiter=limit=0.97:attack=4:release=55:level=false:latency=1[out]')
    const proc=spawn([...args,'-vn','-filter_complex',chain.join(';'),'-map','[out]','-t',d,'-c:a','aac','-b:a','192k',dest])
    if(!mix)proc.stdin.end()
    const written=mix?pipeline(Readable.from(audioBlocks(plan,d,dir)),proc.stdin):Promise.resolve()
    const result=await Promise.allSettled([proc.done,written])
    for(const r of result)if(r.status==='rejected')throw r.reason
    return true
}

