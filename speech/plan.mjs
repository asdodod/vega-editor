import path from 'node:path'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {analyze,availableAnalysis} from '../analysis.mjs'
import {subjectAt} from '../web/scenes.mjs'
import {read,save,validate} from '../media.mjs'
import {clockAt,clamp,lengthOf,locate} from '../web/engine.mjs'
import {wordsFor,wordText,popDefaults} from '../web/transcript.mjs'
import {audioItems,withAudio} from '../web/mixer.mjs'
import {invoke} from '../intelligence.mjs'
import {begin,probe,frameRate,envelope,dropTime} from './processing.mjs'
import {normalized,retimeWords,speechCuts,speechMask,takeCandidates,round,wordAnchor} from './voice.mjs'
const tidy=(s,n)=>typeof s==='string'?s.trim().slice(0,n):''
export const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s)
export function settings(raw={}){
    return {
        lang:['ru','en','uk','es','de','fr','pt','auto'].includes(raw.lang)?raw.lang:'ru',
        density:raw.density==='natural'?'natural':'tight',
        captions:['off','all','spot','popup'].includes(raw.captions)?raw.captions:'spot',
        fillers:raw.fillers==='remove'?'remove':'keep',
        accent:/^#[0-9a-f]{6}$/i.test(raw.accent)?raw.accent:'#c8623c',
        gap:[13,15,17].includes(raw.gap)?raw.gap:15,
        sync:raw.sync!==false,assist:raw.assist===true,
        notes:tidy(raw.notes,1800)
    }
}
function cleanGraphics(g,data){
    const all=tokens(g.text)
    const anchor=all.find(w=>normalized(w)===normalized(data.anchor))||all[0]||''
    return {graphic:['panel','impact','caption'].includes(data.graphic)?data.graphic:'none',
        anchor,headline:tidy(data.headline,94),detail:tidy(data.detail,135)}
}
const tokens=s=>String(s||'').trim().split(/\s+/).filter(Boolean)
function suggest(groups,options){
    const selected=groups.filter(g=>g.keep&&g.text)
    const caption=options.captions==='spot'&&(selected.find(g=>/субтитр|captions|subtitle/i.test(g.text))||selected.at(-1))
    let count=0,lastEnd=-10
    for(const g of groups){
        const words=tokens(g.text)
        const hook=words.find(w=>/субтитр|captions|subtitle/i.test(w))||words.find(w=>normalized(w).length>=6)||words[0]||''
        const brief=words.slice(0,8).join(' ').replace(/[.,;!]$/u,'')
        let graphic='none'
        if(g===caption)graphic='caption'
        else if(g.keep&&g.text&&g.out-g.in>=1.2&&g.in-lastEnd>5){
            graphic=count&&g.out-g.in>=2.4&&count%3===1&&count<6?'impact':'panel'
            lastEnd=g.out;count++
        }
        Object.assign(g,cleanGraphics(g,{graphic,anchor:hook,headline:brief}))
    }
}
export async function buildPlan(dir,m,o,raw,job,call=invoke){
    if(!m.sound||m.blank)throw Error('Choose a recording with a voice track for Speech edit.')
    const options=settings(raw),id=randomUUID()
    const info=await probe(dir,'source.mp4'),rate=frameRate(info.fps||m.fps)
    begin(job,'Reading speech','Measuring loudness every 10 ms on this PC.',.02)
    const env=await envelope(dir,'source.mp4',job)
    const mask=speechMask(env)
    if(!mask.includes(1))throw Error('No sustained speech above −30 dBFS. Check the microphone or choose a louder recording.')
    save(dir,'speech-rms',env)
    if(!o.importedWords?.length){
        begin(job,'Transcribing the original','Using Vega’s local speech model.',.1)
        Object.assign(m,await analyze(dir,m,{speech:true,lang:options.lang},job))
    }
    const words=wordsFor(m,o).map(([a,b],i)=>[a,b,wordText(m,o,i)]).filter(w=>w[2])
    if(!words.length)throw Error('No speech recognized. Choose the spoken language or import a transcript first.')
    begin(job,'Comparing takes','Checking long pauses, restarts and duplicate phrases.',.83)
    const {groups,longGaps}=takeCandidates(words,mask,m.duration,options)
    suggest(groups,options)
    if(!m.faces&&availableAnalysis().faces&&groups.some(g=>g.graphic==='panel')){
        try{Object.assign(m,await analyze(dir,m,{faces:true},job))}
        catch(e){if(job.cancelled)throw e}
    }
    for(const g of groups)g.side=(subjectAt(m,(g.in+g.out)/2)?.x??.5)<.5?'right':'left'
    let assist='Local rules'
    if(options.assist){
        begin(job,'Reviewing takes with Astra','Using the transcript and take timings only.',.88)
        const decisions=await call('takes',{settings:options,groups:groups.map(({id,text,keep,note,warning,in:a,out:b})=>({id,text,keep,note,warning,in:a,out:b}))},
            {model:'gpt-6.3-astra',effort:raw.effort||'default',job})
        const list=new Map((decisions.decisions||[]).map(d=>[d.id,d]))
        for(const g of groups){
            const choice=list.get(g.id)
            if(!choice||typeof choice.keep!=='boolean')continue
            g.keep=choice.keep;g.note=tidy(choice.reason,220)||g.note
            Object.assign(g,cleanGraphics(g,choice))
            if(!g.keep&&choice.alternative){
                const winner=groups.find(x=>x.id===choice.alternative)
                if(winner)winner.rejected.push(g.id+' · '+g.note)
            }
        }
        assist='Astra · '+groups.filter(g=>list.has(g.id)).length+' of '+groups.length+' phrases'
    }
    if(!groups.some(g=>g.keep))groups.forEach(g=>{g.keep=!!g.text;g.warning='Compare these takes manually.'})
    if(options.captions==='off')for(const g of groups)if(g.graphic==='caption')g.graphic='none'
    const plan={id,source:m.id,duration:m.duration,options,rate,assist,groups,words,longGaps}
    save(dir,'speech-plan-'+id,plan)
    save(dir,'speech-last',{id})
    return plan
}
export function loadPlan(dir,id){
    if(!uuid(id))throw Error('Choose Analyze takes first.')
    const plan=read(dir,'speech-plan-'+id)
    if(!plan||plan.id!==id)throw Error('Reanalyze the original to create a take list for this project.')
    return plan
}
export function reviewPlan(plan,rows){
    if(!Array.isArray(rows)||rows.length!==plan.groups.length)throw Error('Please review every take before cutting.')
    const map=new Map(rows.map(r=>[r.id,r]))
    const groups=plan.groups.map(g=>{
        const row=map.get(g.id)
        if(!row||typeof row.keep!=='boolean')throw Error('Check the take list.')
        const choice=cleanGraphics(g,row)
        if(choice.graphic!=='none'&&row.keep&&!choice.headline)throw Error('Enter a headline or choose No graphic for '+g.id+'.')
        return {...g,keep:row.keep,side:['left','right'].includes(row.side)?row.side:g.side,note:row.keep===g.keep?g.note:'Changed during review · '+g.note,...choice}
    })
    if(!groups.some(g=>g.keep))throw Error('Select at least one take.')
    return {...plan,groups}
}
export function sheet(plan){
    const {groups}=plan
    const spans=groups.filter(g=>g.keep).map(g=>({id:g.id,in:g.in,out:g.out,text:g.text,note:g.note,rejected:g.rejected.filter(entry=>!groups.find(q=>entry.startsWith(q.id+' ')&&q.keep))}))
    const rejected=groups.filter(g=>!g.keep).map(g=>({id:g.id,in:g.in,out:g.out,text:g.text,reason:g.note}))
    return {source:'source.mp4',spans,rejected,settings:plan.options,longGaps:plan.longGaps}
}
export function cuesFor(plan,cuts,words){
    const clips=[],cues={},duration=lengthOf(cuts)
    for(const g of plan.groups){
        if(!g.keep||g.graphic==='none'||!g.headline||g.graphic==='caption'&&plan.options.captions!=='spot')continue
        let l=round(clockAt(cuts,g.in)),r=round(clockAt(cuts,g.out))
        if(r-l<.18)continue
        const anchor=normalized(g.anchor)
        const matched=words.filter(w=>normalized(w[2])===anchor)
        let best=matched.find(w=>w[0]>=l-.1&&w[0]<r+.12)
        if(!best)best=words.find(w=>w[0]>=l-.04&&w[0]<r)
        const word=best?.[2]||g.anchor
        const n=best?words.slice(0,words.indexOf(best)+1).filter(w=>normalized(w[2])===normalized(word)).length:1
        const time=best?wordAnchor(words,word,n):l
        const last=g.graphic==='caption'&&duration-r<.18
        const start=round(Math.max(l,last?Math.min(r-2.15,time-.10):Math.min(r-.24,time-(g.graphic==='caption'?.10:.28))))
        const end=round(last?duration:Math.min(duration,r,start+(g.graphic==='caption'?3.8:4.2)))
        if(end<=start+.09)continue
        cues[g.id]={word,n,time,fromTranscript:!!best,pre:round(time-start),post:round(end-time)}
        clips.push({id:g.id,start,end,kind:g.graphic,headline:g.headline,detail:g.detail,anchor:word,side:g.side||'left'})
    }
    return {cues,clips}
}
export async function approvedEdit(dir,m,o,data,job){
    if(data.confirmed!==true)throw Error('Approve the selected takes before continuing.')
    const plan=reviewPlan(loadPlan(dir,data.plan),data.rows)
    const env=read(dir,'speech-rms')
    if(!Array.isArray(env))throw Error('Run speech analysis once more.')
    const cuts=speechCuts(plan.groups,speechMask(env),m.duration,plan.rate.value,plan.options,plan.words)
    if(cuts.length>1600)throw Error('Use Natural pacing for this recording or edit it in shorter parts.')
    const words=retimeWords(plan.words,cuts),art=cuesFor(plan,cuts,words)
    const d=lengthOf(cuts),newId=randomUUID()
    const settings=plan.options
    const graphics=art.clips.map(v=>({...v,at:locate(cuts,v.start),until:locate(cuts,Math.max(v.start,v.end-.0001))}))
    const next={...o,cuts,editMode:'talk',speech:{id:newId,settings,graphics},captions:settings.captions==='all',captionStyle:'karaoke',captionColor:settings.accent,captionY:80}
    if(settings.captions==='popup')Object.assign(next,popDefaults)
    const clips=audioItems(o).filter(c=>c.at<d-.01).map(c=>({...c,length:Math.min(d-c.at,c.length),duck:true}))
    if(clips.length){
        const clip=clips[0]
        if(settings.sync&&!clip.muted){
            const music=path.join(dir,'music-'+clip.id+'.wav')
            const file=uuid(clip.id)&&fs.existsSync(music)?music:path.resolve('web','sound',clip.id+'.wav')
            const profile=await envelope(dir,file,job)
            const beat=dropTime(profile),end=plan.groups.filter(g=>g.keep).at(-1)
            if(beat>.2){
                const impact=clamp(clockAt(cuts,end.in),0,d),offset=beat-impact
                clip.at=round(Math.max(0,-offset));clip.offset=round(Math.max(0,offset))
                clip.length=Math.max(.01,Math.min(d-clip.at,clip.loop?d:clip.duration-clip.offset))
                next.speech.musicSync={beat,impact:round(impact),offset:clip.offset,at:clip.at}
            }
        }
        for(const clip of clips){
            clip.fadeIn=Math.min(clip.length/2,clip.fadeIn||.1);clip.fadeOut=Math.min(clip.length/2,clip.fadeOut||.2)
        }
        Object.assign(next,withAudio(next,clips))
    }else if(o.audioClips)next.audioClips=[]
    validate(m,next)
    const approved={...plan,id:newId,approved:true}
    save(dir,'speech-plan-'+newId,approved)
    save(dir,'speech-last',{id:newId})
    return {edit:next,duration:round(d),count:cuts.length,kept:plan.groups.filter(g=>g.keep).length,words:plan.words}
}
