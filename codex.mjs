import {journalChapters} from './web/storyboard.mjs'
import {validate} from './media.mjs'
import {clamp,lengthOf} from './web/engine.mjs'
import {templateById} from './web/shorts.mjs'
import {invoke,contactSheet,transcriptFor,creatorData,wordsFor} from './intelligence.mjs'

const clean=(s,n)=>String(s||'').replace(/\s+/g,' ').trim().slice(0,n)
function align(words,t,end){
    let lo=0,hi=words.length
    while(lo<hi){
        const mid=(lo+hi)>>>1
        if(words[mid][1]<=t)lo=mid+1
        else hi=mid
    }
    const item=words[lo]
    return item&&item[0]<t&&item[1]>t?item[end?1:0]:t
}
export function finish(m,o,reply,input){
    const words=wordsFor(m,o)
    const cuts=[]
    const ordered=list=>list.filter(s=>Number.isFinite(s.start)&&Number.isFinite(s.end)).sort((a,b)=>a.start-b.start)
    for(const {start,end} of ordered(reply.keep).slice(0,100)){
        const a=clamp(align(words,start,false),0,m.duration),b=clamp(align(words,end,true),0,m.duration)
        if(b-a<.09)continue
        if(cuts.length&&cuts.at(-1)[1]>=a-.018)cuts.at(-1)[1]=Math.max(cuts.at(-1)[1],b)
        else cuts.push([a,b])
    }
    const ok=cuts.length&&lengthOf(cuts)>Math.min(.5,m.duration*.75)&&lengthOf(cuts)<=input.maximumSeconds+.35
    const next={...o,cuts:ok?cuts:o.cuts}
    const kept=t=>next.cuts.some(([a,b])=>t>=a&&t<b)
    const zooms=[]
    for(const s of ordered(reply.zoom).slice(0,100)){
        const a=Math.max(s.start,zooms.at(-1)?.[1]||0),b=Math.min(m.duration,s.end)
        if(b-a>.3&&kept((a+b)*.5))zooms.push([a,b,clamp(s.x,0,1),clamp(s.y,0,1),clamp(s.scale,1.1,2.5),'manual'])
    }
    if(zooms.length)next.zooms=zooms
    const chapters=reply.chapters.slice(0,60).filter(s=>kept(s.start)&&s.title.trim()).sort((a,b)=>a.start-b.start).map(s=>({start:s.start,title:clean(s.title,110)}))
    if(chapters.length)next.chapters=chapters
    const scenes=[]
    const transcript=(input.transcript||[]).map(p=>p[2]).join(' ').toLowerCase()
    for(const s of ordered(reply.scenes)){
        if(scenes.length>=(o.short?6:80))break
        const a=Math.max(s.start,scenes.at(-1)?.end||0),b=Math.min(m.duration,s.end)
        if(b-a<.35||!kept(a))continue
        const text=clean(s.text,180)
        if(s.kind==='quote'&&(!text||!transcript.includes(text.toLowerCase())))continue
        if(s.kind==='stat'&&(!/\d/.test(text)||!transcript.includes(text.toLowerCase())))continue
        if(s.kind==='title'&&(!text||input.style!=='journal'||scenes.some(x=>x.kind==='title')))continue
        const asset=s.kind==='source'?input.sources[s.examples[0]-1]?.id:undefined
        if(s.kind==='source'&&!asset)continue
        const examples=s.examples.filter(t=>Number.isFinite(t)&&t>=0&&t<m.duration).slice(0,5)
        if(s.kind==='cards'&&examples.length<2)continue
        scenes.push({kind:s.kind,start:a,end:b,x:clamp(s.x,0,1),y:clamp(s.y,0,1),text,examples,asset})
    }
    if(scenes.length)next.scenes=scenes
    return {edit:validate(m,journalChapters(next)),comment:(ok?'':'Kept local timing because the plan was outside the edit limits. ')+clean(reply.comment,550)}
}
export async function plan(dir,m,o,data,job){
    const bucket=Math.max(1,Math.ceil(m.duration/240))
    const peaks=(items,num,i)=>+Math.max(0,...items.slice(i*num*bucket,(i+1)*num*bucket)).toFixed(3)
    const input={duration:m.duration,maximumSeconds:o.short?templateById(o.short.id).max:m.duration,
        profile:clean(data.profile,30),style:o.style==='journal'?'journal':'natural',template:o.short?.id,
        request:clean(data.request,5200),creator:creatorData(data.creator),marks:m.marks.slice(0,140),clicks:m.clicks.slice(0,140).map(p=>p.slice(0,3)),
        localDraft:{keep:o.cuts,zoom:o.zooms.slice(0,100)},intervalSeconds:bucket,activity:Array.from({length:Math.ceil(m.duration/bucket)},(_,i)=>[i*bucket,peaks(m.motion,2,i),peaks(m.audio,4,i)]),
        transcript:data.speech===true?transcriptFor(m,o):undefined,images:data.frames===true?'12 chronological samples in reading order at intervals of duration / 12.':'No source images supplied.',
        sources:data.sources===true?(o.sources||[]).map(({id,label,note},i)=>({id,number:i+1,label,note})):[]}
    const reply=await invoke('director',input,{model:data.model||'codex',effort:data.effort,job,images:data.frames===true?async cwd=>[await contactSheet(dir,m,cwd)]:null})
    return finish(m,o,reply,input)
}
