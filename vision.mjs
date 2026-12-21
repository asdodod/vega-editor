import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {root,start,ffargs} from './media.mjs'
import {exportClock} from './audio.mjs'
import {evidenceSheets} from './critic.mjs'
import {clockAt,lengthOf,clamp,draw,dimensions} from './web/engine.mjs'
import {atScene} from './web/scenes.mjs'
const r=x=>+x.toFixed(4)
const midpoint=b=>[(b.x0+b.x1)/2,(b.y0+b.y1)/2]
const visible=(o,t)=>o.cuts.some(([a,b])=>t>=a&&t<b)
const cancelled=()=>Error('Video analysis cancelled. Your edit is unchanged.')
const heading=/обзор от (?:ии|и[иu]|ai)|ai overview|^ответ (?:ии|нейросети)|^ответ ассистента|^chatgpt(?: said)?[:：]?$|^gemini (?:said|ответил)|резюме от ии|огляд від ші|^ai response/i
const noise=/(?:https?:\/\/|www\.|[a-z]{2}\.(?:ru|org|com|net|ua|io)\/|[\w.+-]+@[\w.-]+|[?&](?:token|code|key)=)/i

// Consecutive frame differences detect short changes between regular samples.
// Long edits reuse the two-Hz analysis already saved at ingest.
async function transitions(dir,m,o,job){
    if(m.blank)return {changes:[],rate:0,count:0}
    const d=lengthOf(o.cuts),last=o.cuts.at(-1)[1]
    if(last-o.cuts[0][0]>100||o.cuts.length>96){
        const changes=[]
        for(const [i,v] of (m.motion||[]).entries())if(v>.005&&visible(o,i/2))changes.push([clockAt(o.cuts,i/2),v])
        return {changes,rate:2,count:Math.ceil(d*2)}
    }
    const rate=clamp(Math.round(m.fps||30),1,60)
    const {ss,read,filter,videoFrames}=exportClock(o,rate)
    const vf="fps="+rate+":start_time=0:round=near:eof_action=pass,tpad=stop_mode=clone:stop=2,select='"+filter+"',scale=192:108:flags=area,format=gray"
    const proc=start('ffmpeg',[...ffargs,'-nostdin','-ss',ss,'-t',read,'-threads',4,'-i','source.mp4','-an','-filter_threads',2,'-vf',vf,'-fps_mode','passthrough','-frames:v',videoFrames,'-pix_fmt','gray','-f','rawvideo','pipe:1'],dir)
    proc.stdin.end()
    job.cancel=()=>{job.cancelled=true;proc.kill()}
    const frame=Buffer.alloc(192*108),prev=Buffer.alloc(frame.length),changes=[]
    let n=0,offset=0
    try{
        for await(const chunk of proc.stdout){
            for(let i=0;i<chunk.length;){
                const take=Math.min(chunk.length-i,frame.length-offset)
                chunk.copy(frame,offset,i,i+take)
                offset+=take;i+=take
                if(offset!==frame.length)continue
                let diff=0
                if(n)for(let j=0;j<frame.length;j++)diff+=Math.abs(frame[j]-prev[j])
                const v=diff/frame.length/255
                if(v>.0012)changes.push([n/rate,v])
                frame.copy(prev);offset=0;n++
                if(n%15===1){job.detail='Scanning the edit · '+n+' / '+videoFrames+' frames';job.progress=.1*n/videoFrames}
            }
        }
        await proc.done
        if(!n)throw Error('Could not read this edit.')
        return {rate,changes,count:n}
    }catch(e){if(job.cancelled)throw cancelled();throw e}
    finally{if(proc.exitCode===null)proc.kill();delete job.cancel}
}

function chooseTimes(m,o,scan,playhead,fps){
    const d=lengthOf(o.cuts),last=Math.max(0,Math.round(d*fps)-1)
    const budget=Math.min(last+1,Math.max(12,Math.min(48,Math.ceil(d*.85)+9)))
    const times=new Set()
    const add=(s,tolerance=.16)=>{
        if(times.size>=budget||!Number.isFinite(s))return
        const n=clamp(Math.round(s*fps),0,last)
        if(![...times].some(a=>Math.abs(a-n)<fps*tolerance))times.add(n)
    }
    add(playhead,0);add(0,0);add(d,0)
    const cuts=[]
    let t=0
    for(const [a,b] of o.cuts){if(t)cuts.push(t);t+=b-a}
    const clicks=(m.clicks||[]).filter(c=>visible(o,c[0])).map(c=>[clockAt(o.cuts,c[0]),...c.slice(1)])
    const strongest=[]
    for(const [at,v] of [...scan.changes].sort((a,b)=>b[1]-a[1])){
        if(strongest.length===8||v<.003)break
        if(strongest.every(x=>Math.abs(at-x)>.8))strongest.push(at)
    }
    const even=Math.max(4,Math.floor(budget*.47))
    for(let i=1;i<even;i++)add(d*i/even,.055)
    for(const at of strongest.slice(0,3))for(const q of [-.25,.12,.66])add(at+q,.1)
    for(const click of clicks.slice(0,3))add(click[0]+.38)
    for(const time of cuts.slice(0,3))add(time+.14)
    for(const a of [...o.zooms,...(o.effects||[]).map(s=>[s.start,s.end])].slice(0,5))add(clockAt(o.cuts,(a[0]+a[1])/2))
    for(const at of strongest.slice(3))add(at+.28)
    while(times.size<budget){
        const sorted=[...times].sort((a,b)=>a-b)
        let gap=1,n
        for(let i=1;i<sorted.length;i++)if(sorted[i]-sorted[i-1]>gap){gap=sorted[i]-sorted[i-1];n=sorted[i-1]+Math.floor(gap/2)}
        if(n==null)break
        times.add(n)
    }
    return {frames:[...times].sort((a,b)=>a-b),clicks,strongest}
}

async function recognize(dir,entries,job){
    const dll=path.join(root,'bin','VegaVision.dll')
    if(!entries.length||!fs.existsSync(dll))return []
    job.detail='Finding text on this PC…'
    const proc=start('dotnet',[dll,...entries.map(f=>f.name)],dir)
    proc.stdin.end()
    job.cancel=()=>{job.cancelled=true;proc.kill()}
    const timeout=setTimeout(()=>proc.kill(),22000)
    let raw=''
    try{
        for await(const b of proc.stdout.setEncoding('utf8'))raw+=b
        await proc.done
        const lines=new Map(raw.trim().split(/\r?\n/).filter(Boolean).map(l=>{const row=JSON.parse(l);return [row.name,row.lines]}))
        return entries.map(e=>({...e,lines:(lines.get(e.name)||[]).filter(l=>l.t.length>=2&&l.x1>l.x0&&l.y1>l.y0&&!noise.test(l.t))}))
    }catch{if(job.cancelled)throw cancelled();return []}
    finally{clearTimeout(timeout);delete job.cancel}
}

function region(id,kind,frame,lines,begin,end,padX=.009,padY=.012){
    const x0=Math.max(0,Math.min(...lines.map(l=>l.x0))-padX),y0=Math.max(0,Math.min(...lines.map(l=>l.y0))-padY)
    const x1=Math.min(1,Math.max(...lines.map(l=>l.x1))+padX),y1=Math.min(1,Math.max(...lines.map(l=>l.y1))+padY)
    return {id,kind,at:r(frame.time),start:r(begin),end:r(end),x:r((x0+x1)/2),y:r((y0+y1)/2),w:r(x1-x0),h:r(y1-y0),
        text:lines.map(l=>l.t).join(' ').slice(0,108)}
}
export function textRegions(rows,d,clicks,changes,playhead){
    const results=[]
    const transitions=changes.filter(([,v])=>v>.032).map(([t])=>t)
    const stop=t=>transitions.find(v=>v>t+.35)??d
    const starts=t=>transitions.findLast(v=>v<t-.12)??0
    for(const c of clicks.filter(v=>v[5]==='text'||v[2]<.2).slice(0,6)){
        const end=stop(c[0]+.28)
        const matches=[]
        for(const f of rows){
            if(f.time<c[0]+.1||f.time>=end||f.time>c[0]+26)continue
            const line=f.lines.filter(l=>Math.abs(midpoint(l)[1]-c[2])<.022&&l.x0<c[1]+.04&&l.x1>c[1]-.19&&l.x1-l.x0<.73)
                .sort((a,b)=>Math.abs(c[1]-a.x1)-Math.abs(c[1]-b.x1))[0]
            if(!line)continue
            const cluster=f.lines.filter(l=>Math.abs(midpoint(l)[1]-midpoint(line)[1])<.0075&&l.x0>=line.x0-.02&&l.x0<=line.x1+.023)
            matches.push({f,line,cluster})
        }
        const last=matches.at(-1)
        if(!last||end-c[0]<.5)continue
        const recent=matches.filter(v=>Math.abs(v.line.x0-last.line.x0)<.014&&v.f.time>=last.f.time-6)
        if(recent.length<2||new Set(recent.map(v=>v.line.t)).size<2)continue
        // Keep the rectangle stable while a completion suggestion appears/disappears.
        const samples=recent.flatMap(v=>v.cluster)
        const rect=region('R'+(results.length+1),'typing',last.f,samples,Math.max(c[0]-.25,starts(last.f.time)),Math.min(end,last.f.time+1.8),.009,.011)
        rect.text=last.cluster.map(v=>v.t).join(' ').slice(0,100)
        if(rect.w>.018&&rect.h<.12&&!results.some(t=>t.kind==='typing'&&Math.abs(t.at-rect.at)<1))results.push(rect)
    }
    for(const f of rows){
        const head=f.lines.find(l=>heading.test(l.t)&&l.y0>.045&&l.x0<.8)
        if(!head||results.some(t=>t.kind==='answer'&&Math.abs(t.at-f.time)<12))continue
        const lines=f.lines.filter(l=>l!==head&&l.y0>=head.y1&&l.y0<head.y1+.132&&Math.abs(l.x0-head.x0)<.07&&l.x1-head.x0<.74)
            .sort((a,b)=>a.y0-b.y0)
        if(!lines.length)continue
        const end=Math.min(stop(f.time),f.time+6.2)
        const start=Math.max(starts(f.time),f.time-.25,results.at(-1)?.kind==='typing'?results.at(-1).end:0)
        if(end>start+.4)results.push(region('R'+(results.length+1),'answer',f,[head,...lines.slice(0,4)],start,end,.013,.019))
    }
    const closest=[...rows].sort((a,b)=>Math.abs(a.time-playhead)-Math.abs(b.time-playhead))
    const seen=new Set()
    for(const f of closest){
        for(const line of f.lines.filter(l=>l.t.length>=5&&l.y1<.95&&l.y0>.065).sort((a,b)=>(b.y1-b.y0)-(a.y1-a.y0)).slice(0,4)){
            if(results.length>=23)return results
            const key=line.t.toLowerCase().replace(/\s/g,'').slice(0,18)
            if(seen.has(key))continue
            seen.add(key)
            results.push(region('R'+(results.length+1),'text',f,[line],Math.max(starts(f.time),f.time-.65),Math.min(stop(f.time),f.time+1.7)))
        }
    }
    return results
}

async function detailPage(dir,rows,targets){
    const items=targets.filter(t=>t.kind!=='text').slice(0,4)
    if(!items.length)return null
    const c=createCanvas(1024,items.length*322),g=c.getContext('2d')
    g.fillStyle='#131316';g.fillRect(0,0,c.width,c.height)
    g.fillStyle='white';g.font='bold 20px Arial'
    for(const [i,s] of items.entries()){
        const row=rows.find(f=>Math.abs(f.time-s.at)<.001)
        const frame=await loadImage(path.join(dir,row.name))
        const w=Math.min(frame.width,frame.width*s.w+58),h=Math.min(frame.height,frame.height*s.h+45)
        const x=clamp(frame.width*s.x-w/2,0,frame.width-w),y=clamp(frame.height*s.y-h/2,0,frame.height-h)
        const k=Math.min(1000/w,270/h,3)
        g.fillText(s.id+'    '+s.at.toFixed(2)+' s    detail',12,i*322+28)
        g.drawImage(frame,x,y,w,h,12,i*322+39,w*k,h*k)
    }
    return {jpeg:await c.encode('jpeg',94),times:[]}
}

// Model images are prepared only after Send, never when opening or scrubbing.
export async function observeVideo(dir,m,o,position,job={}){
    if(m.blank&&!o.effects?.length&&!o.scenes?.length&&!o.layers?.length)return {pages:[],info:{frames:0,regions:[]}}
    const d=lengthOf(o.cuts),fps=30,at=clamp(position||0,0,d)
    job.title='Watching your edit';job.detail='Locating changes…'
    const scan=await transitions(dir,m,o,job)
    if(job.cancelled)throw cancelled()
    const {frames,clicks,strongest}=chooseTimes(m,o,scan,at,fps)
    const dirTmp=fs.mkdtempSync(path.join(os.tmpdir(),'vega-frames-'))
    const entries=[],idx=frames.reduce((b,v,i)=>Math.abs(v-at*fps)<Math.abs(frames[b]-at*fps)?i:b,0)
    const take=new Set([idx,0,frames.length-1])
    for(const p of strongest.slice(0,3))for(const dt of [-.25,.66]){
        const target=(p+dt)*fps
        take.add(frames.reduce((b,v,i)=>Math.abs(v-target)<Math.abs(frames[b]-target)?i:b,0))
    }
    for(let i=0;i<Math.min(17,frames.length);i++)take.add(Math.round(i*(frames.length-1)/Math.max(1,Math.min(frames.length,17)-1)))
    let still
    try{
        const pages=await evidenceSheets(dir,m,o,frames,fps,job,async({frame,n,t,sourceTime,assets})=>{
            if(n===idx){
                const [w,h]=dimensions(m,o,Math.min(900,Math.max(180,Math.round(1600*Math.min(m.w,m.h)/Math.max(m.w,m.h)))))
                const out=createCanvas(w,h)
                draw(out.getContext('2d'),frame,m,o,sourceTime,assets)
                still={jpeg:await out.encode('jpeg',94),times:[]}
            }
            if(!take.has(n)||m.blank||atScene(o,sourceTime)||o.short&&['steps','stream'].includes(o.short.id))return
            const name='v-'+n+'.jpg'
            fs.writeFileSync(path.join(dirTmp,name),await frame.encode('jpeg',96))
            entries.push({name,time:t})
        })
        if(job.cancelled)throw cancelled()
        if(still)pages.push(still)
        const rows=await recognize(dirTmp,entries,job)
        const regions=textRegions(rows,d,clicks,scan.changes,at)
        const details=await detailPage(dirTmp,rows,regions)
        if(details)pages.push(details)
        return {pages,info:{frames:frames.length,analyzed:scan.count,scanRate:scan.rate,playhead:r(frames[idx]/fps),
            pageCount:pages.filter(p=>p.times.length).length,details:!!details,ocrFrames:rows.length,
            changes:strongest.map(r),regions}}
    }finally{
        if(path.dirname(dirTmp)===path.resolve(os.tmpdir())&&path.basename(dirTmp).startsWith('vega-frames-'))
            fs.rmSync(dirTmp,{recursive:true,force:true,maxRetries:2})
    }
}
