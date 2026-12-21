import {sourceFile} from './web/editing.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {createCanvas,ImageData,loadImage} from '@napi-rs/canvas'
import {encodingJob,validate} from './media.mjs'
import {overlayDecoder} from './overlay-frames.mjs'
import {clamp,lengthOf,locate,dimensions,draw,reviewFrames} from './web/engine.mjs'
import {exportClock} from './audio.mjs'
import {invoke,creatorData,quietSpans,transcriptFor} from './intelligence.mjs'

const round=t=>Math.round(t*1000)/1000
const clean=(s,n=480)=>typeof s==='string'?s.trim().slice(0,n):''
const cancellation=()=>Error('Video review cancelled. Your edit is unchanged.')
const check=job=>{if(job.cancelled)throw cancellation()}
// A balanced decision tree avoids checking several hundred expressions on every decoded frame.
function select(frames){
    if(frames.length===1)return 'eq(n,'+frames[0]+')'
    const mid=Math.floor(frames.length/2)
    return 'if(lt(n,'+frames[mid]+'),'+select(frames.slice(0,mid))+','+select(frames.slice(mid))+')'
}
export async function previewAssets(dir,o){
    const assets={images:new Map()}
    if(o.scenes?.some(s=>s.kind==='cards')){
        const cards=path.join(dir,'cards.jpg')
        const cover=fs.existsSync(cards)?cards:path.join(dir,'thumb.jpg')
        if(fs.existsSync(cover))assets.cards=await loadImage(cover)
    }
    for(const ref of o.sources||[]){
        if(o.scenes?.some(s=>s.asset===ref.id||s.kind==='cards')||o.effects?.some(e=>e.nodes.some(n=>n.kind==='photo'&&n.asset===ref.id))){
            const file=path.join(dir,sourceFile(ref))
            if(fs.existsSync(file))assets.images.set(ref.id,await loadImage(file))
        }
    }
    return assets
}
export async function evidenceSheets(dir,m,o,frames,fps,job={},inspect=null){
    validate(m,o)
    if(!frames.length)throw Error('Choose a longer clip for review.')
    job.title='Reading this edit'
    job.detail='Preparing the first and last frame…'
    job.cancel=()=>{job.cancelled=true}
    const {ss,read,filter}=exportClock(o,fps)
    const assets=await previewAssets(dir,o)
    const [fullW,fullH]=dimensions(m,o,720)
    const portrait=fullH>fullW,columns=portrait?4:3
    const side=Math.max(64,Math.round((portrait?486:464)*Math.min(fullH/fullW,fullW/fullH)/2)*2)
    const [w,h]=dimensions(m,o,side)
    if(w>1800||h>1800)throw Error('Choose Wide, Square or Portrait to review this aspect ratio.')
    const scale=inspect?Math.min(1,1920/Math.max(m.w,m.h)):Math.min(1,Math.max(w/m.w,h/m.h)*1.48,1850/Math.max(m.w,m.h))
    const sw=m.blank?16:Math.max(2,Math.round(m.w*scale/2)*2),sh=m.blank?16:Math.max(2,Math.round(m.h*scale/2)*2)
    const frame=createCanvas(sw,sh),source=frame.getContext('2d')
    const out=createCanvas(w,h),g=out.getContext('2d')
    const pixelBuffer=new Uint8ClampedArray(sw*sh*4),image=new ImageData(pixelBuffer,sw,sh)
    const sheets=[]
    let page,cells,offset=0,n=0
    const vf="fps="+fps+":start_time=0:round=near:eof_action=pass,tpad=stop_mode=clone:stop=2,select='"+filter+"',select='"+select(frames)+"',scale="+sw+':'+sh+':flags=bicubic'
    check(job)
    const pool=encodingJob(dir)
    const overlays=overlayDecoder(o,assets,pool,fps,inspect?720:480)
    let proc
    job.cancel=()=>{job.cancelled=true;proc?.kill();void pool.finish()}
    try{
        if(!m.blank){
            proc=pool.spawn(['-nostdin','-ss',ss,'-t',read,'-threads',6,'-i','source.mp4','-an','-vf',vf,'-fps_mode','passthrough','-frames:v',frames.length,'-threads:v',1,'-pix_fmt','rgba','-f','rawvideo','pipe:1'])
            proc.stdin.end()
        }
        // Blank projects have an editable canvas but no recording to decode.
        const chunks=proc?.stdout||Array(frames.length).fill(pixelBuffer)
        for await(const chunk of chunks){
            for(let i=0;i<chunk.length;){
                check(job)
                const take=Math.min(chunk.length-i,pixelBuffer.length-offset)
                pixelBuffer.set(chunk.subarray(i,i+take),offset)
                offset+=take;i+=take
                if(offset!==pixelBuffer.length)continue
                if(n>=frames.length)throw Error('Unexpected frame sequence.')
                const t=frames[n]/fps,sourceTime=locate(o.cuts,t)
                const index=n%12
                source.putImageData(image,0,0)
                if(overlays)await overlays(sourceTime)
                check(job)
                if(inspect)await inspect({frame,n,t,sourceTime,assets})
                draw(g,frame,m,o,sourceTime,assets)
                if(!index){
                    const rows=Math.ceil(Math.min(frames.length-n,12)/columns)
                    const sheet=createCanvas(columns*(w+6),rows*(h+34))
                    cells=sheet.getContext('2d')
                    cells.fillStyle='#131316';cells.fillRect(0,0,sheet.width,sheet.height)
                    cells.font='bold 19px Arial';cells.fillStyle='#fff'
                    page={sheet,times:[]}
                }
                const x=(index%columns)*(w+6)+3,y=Math.floor(index/columns)*(h+34)+2
                cells.drawImage(out,x,y)
                cells.fillText('#'+(n+1)+'    '+t.toFixed(2)+' s',x+7,y+h+23)
                page.times.push(round(t))
                n++;offset=0
                if(index===11||n===frames.length){
                    sheets.push({times:page.times,jpeg:await page.sheet.encode('jpeg',91)})
                    page=null
                }
                job.progress=.03+.31*n/frames.length
                job.detail=n+' / '+frames.length+' frames · captions, cuts and camera moves'
            }
        }
        if(proc)await proc.done
        check(job)
        if(n!==frames.length||offset)throw Error('The last frame could not be read. Try shortening the end of the last clip by a frame.')
        return sheets
    }catch(err){if(job.cancelled)throw cancellation();throw err}
    finally{delete job.cancel;await pool.finish()}
}
function sendSheets(sheets){
    return async cwd=>sheets.map(({jpeg},i)=>{
        const out=path.join(cwd,'frames-'+String(i+1).padStart(2,'0')+'.jpg')
        fs.writeFileSync(out,jpeg)
        return out
    })
}
const scores=['hook','clarity','pace','legibility','ending']
function safeFindings(list,d,o){
    return list.slice(0,7).map(f=>({
        start:round(clamp(Number(f.start),0,d)),end:round(clamp(Number(f.end),0,d)),
        observation:clean(f.observation,590),hypothesis:clean(f.hypothesis,500),change:clean(f.change,510),
        action:f.action==='trim'?'trim':f.action==='focus'&&!o.short&&o.ratio==='source'&&o.fit==='contain'&&!o.pad?'focus':'review',
        x:clamp(f.x,0,1),y:clamp(f.y,0,1),scale:clamp(f.scale,1.1,2.2)
    })).filter(f=>f.end>f.start&&f.observation&&f.change)
}
function audioSummary(m,o){
    if(!m.sound)return {source:'No audio track.',music:!!o.music}
    const levels=[]
    let t=0
    const step=Math.max(1,lengthOf(o.cuts)/70)
    let peak=0,last=0
    for(const [a,b] of o.cuts){
        for(let i=Math.floor(4*a);i<Math.floor(4*b);i++){
            peak=Math.max(peak,m.audio[i]||0)
            const at=t+i*.25-a
            if(at-last>=step){
                levels.push([round(last),Math.round(20*Math.log10(Math.max(.0001,peak)))])
                peak=0;last=at
            }
        }
        t+=b-a
    }
    levels.push([round(last),Math.round(20*Math.log10(Math.max(.0001,peak)))])
    return {source:'Peak of quarter-second source RMS in dBFS by edit time. No audio file sent.',levels,music:!!o.music,sourceVolume:o.volume,effects:o.sounds?.length||0,quietSource:quietSpans(m,o)}
}
export async function critique(dir,m,o,data,job={},call=invoke){
    if(data.frames!==true)throw Error('Confirm that Codex can review frames from this edit.')
    validate(m,o)
    const d=lengthOf(o.cuts),fps=data.fps===60?60:30
    const frames=reviewFrames(m,o,data.depth,fps)
    const sheets=await evidenceSheets(dir,m,o,frames,fps,job)
    const timeline=sheets.flatMap(p=>p.times)
    const section=async (kind,input,pages)=>{
        check(job)
        return call(kind,input,{model:data.model||'astra',effort:data.effort,job,images:sendSheets(pages)})
    }
    let elapsed=0
    const evidence={reportLanguage:data.language==='en'?'English':'Russian',duration:round(d),timeUnit:'Edited seconds',
        creator:creatorData(data.creator),focus:clean(data.request,1300),
        format:o.short?.id||o.editMode||o.style||'general',shape:o.ratio,
        cuts:o.cuts.map(([a,b])=>{const start=elapsed;elapsed+=b-a;return [round(start),round(elapsed)]}),
        visibleCaptionTrack:!!o.captions,frames:timeline,audio:audioSummary(m,o),
        transcript:data.speech===true?transcriptFor(m,o,true):undefined}
    const batchSize=5,count=Math.ceil(sheets.length/batchSize)
    const notes=[]
    if(count>1){
        for(let i=0;i<count;i++){
            const group=sheets.slice(i*batchSize,(i+1)*batchSize)
            const times=group.flatMap(p=>p.times)
            const start=times[0],end=times.at(-1)
            job.title='Reviewing section '+(i+1)+' of '+count
            job.progress=.34+.5*i/count
            const observed=await section('watch',{...evidence,frames:times,section:[start,end],transcript:evidence.transcript?.filter(([a,b])=>a<=end+.5&&b>=start-.5)},group)
            notes.push({start,end,summary:clean(observed.summary,900),strength:clean(observed.strength),findings:safeFindings(observed.findings,d,o)})
        }
    }
    job.title='Evaluating the edit'
    job.progress=notes.length?.85:.41
    const cover=count>1?[sheets[0],sheets.at(-1)]:sheets
    const result=await section('critic',{...evidence,sections:notes},cover)
    const rating=Object.fromEntries(scores.map(k=>[k,clamp(Math.round(Number(result.scores[k])||1),1,10)]))
    return {type:'video',scores:rating,score:Math.round(scores.reduce((sum,k)=>sum+rating[k],0)*2)/10,summary:clean(result.summary,930),
        strength:clean(result.strength,570),priority:clean(result.priority,640),matched:true,findings:safeFindings(result.findings,d,o),
        coverage:{frames:timeline.length,from:0,to:round(d),last:timeline.at(-1),batches:count,transcript:!!evidence.transcript?.length,largestGap:round(Math.max(0,...timeline.slice(1).map((n,i)=>n-timeline[i])))}}
}

