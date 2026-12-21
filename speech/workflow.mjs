import fs from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {exportsDir,read,save,renderSpeechBase} from '../media.mjs'
import {dimensions} from '../web/engine.mjs'
import {subtitles} from '../web/transcript.mjs'
import {approvedEdit,buildPlan,cuesFor,loadPlan,sheet,uuid} from './plan.mjs'
import {begin,cancelled,cutSource,envelope,measureMaster,mediaRun,mixSpeech,probe,transcribeCheck} from './processing.mjs'
import {retimeWords,round,silenceStats} from './voice.mjs'
import {packageProject,checkProject,renderProject,write} from './hyperframes.mjs'
import {audit,fastStart,excerptPlan,speechReport,verify,writeUp} from './qa.mjs'

function signature(o){
    const sorted=JSON.stringify(o,(_,obj)=>obj&&typeof obj==='object'&&!Array.isArray(obj)?
        Object.fromEntries(Object.keys(obj).sort().map(k=>[k,obj[k]])):obj)
    return createHash('sha256').update(sorted).digest('hex')
}
function recording(work,name,words,duration){
    write(work,name+'.json',words)
    write(work,name+'.srt',subtitles({words},{cuts:[[0,duration]],ratio:'source'}))
    write(work,name+'.txt',words.map(w=>w[2]).join(' ')+'\n')
}
const where=id=>path.join(exportsDir,'Speech-'+id)
function bundle(dir,m,o,id){
    if(!uuid(id))throw Error('Preview the edit first.')
    const work=where(id),value=read(dir,'speech-ready-'+id)
    if(!value||value.project!==m.id||value.signature!==signature(o))throw Error('This edit has changed. Create a new preview first.')
    const source=path.join(work,'out','preview.mp4')
    if(!fs.existsSync(source)||value.bytes!==fs.statSync(source).size||value.modified!==fs.statSync(source).mtimeMs)throw Error('The preview file changed. Create it again before saving.')
    return {work,source,qa:read(work,'quality')}
}
function publish(dir,m,o,data){
    if(data.confirmed!==true)throw Error('Watch and approve the preview before saving the master.')
    const {work,source,qa}=bundle(dir,m,o,data.preview)
    const target=path.join(work,'out','master.mp4'),plan=loadPlan(dir,o.speech.id)
    if(fs.existsSync(target))throw Error('The master is already saved. Create a new preview to save a different version.')
    const spec=read(path.join(work,'project'),'composition')
    fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL)
    write(work,'EDIT.md',writeUp(plan,qa,spec.clips,true))
    return {file:target,preview:data.preview}
}
function expectedSize(m,o){
    if(o.ratio==='source')return [m.w,m.h]
    return dimensions(m,o,Math.min(m.w,m.h,2160))
}
async function makeBase(dir,tmp,project,m,o,info,job){
    const target=path.join(project,'cut.mp4')
    const plain=!o.effects?.length&&!o.layers?.length&&!o.scenes?.length&&!o.short&&!o.pad&&!o.radius&&!o.zooms.length&&!o.title&&(!o.show||!m.track.length)&&o.ratio==='source'&&!o.captions
    if(plain){
        await mediaRun(tmp,['-i','cut.mkv','-i','master.wav','-map','0:v','-map','1:a','-c:v','copy','-c:a','aac','-b:a','256k','-movflags','+faststart',target],job)
    }else await renderSpeechBase(dir,m,o,path.join(tmp,'cut.mkv'),path.join(tmp,'master.wav'),target,info,job)
}
async function preview(dir,m,o,job){
    const plan=loadPlan(dir,o.speech?.id)
    if(!plan.approved)throw Error('Approve the takes and panel text first.')
    const id=randomUUID(),work=where(id),out=path.join(work,'out'),project=path.join(work,'project')
    const tmp=path.join(work,'.temp'),[w,h]=expectedSize(m,o),{rate,options}=plan
    const expected=retimeWords(plan.words,o.cuts)
    if(!expected.length)throw Error('This edit has no spoken words left. Review the selected takes.')
    for(const p of [out,tmp,project])fs.mkdirSync(p,{recursive:true})
    try{
        const edl={...sheet(plan),cuts:o.cuts,rate}
        write(work,'edl_spans.json',edl)
        recording(work,'original',plan.words,m.duration)
        begin(job,'Cutting the selected takes',o.cuts.length+' clips · 15 ms audio fades.',.025)
        const {duration,frames}=await cutSource(dir,tmp,o.cuts,rate,job)
        const info={rate,w,h,frames}
        const silence=silenceStats(await envelope(tmp,'cut.mkv',job))
        write(tmp,'check-spans.json',excerptPlan(plan,o.cuts,duration))
        begin(job,'Checking the new speech','Listening to the full cut and to each take separately.',.10)
        const tested=await transcribeCheck(tmp,'cut.mkv',options.lang,job,.10,.30)
        if(!tested.words.length)throw Error('Voice verification failed. Check the selected takes or speech language.')
        recording(work,'cut',tested.words,duration)
        begin(job,'Mixing audio','Measuring the voice and music in two passes.',.31)
        const mix=await mixSpeech(dir,tmp,m,o,duration,job,options)
        const {clips,cues}=cuesFor(plan,o.cuts,tested.words)
        const spec={w,h,fps:rate.label,duration:round(duration),lang:options.lang,accent:options.accent,clips}
        begin(job,'Building the composition','Matching words to the new audio and rendering your layers.',.37)
        await makeBase(dir,tmp,project,m,o,info,job)
        const resolved=packageProject(project,spec,cues,tested.words)
        fs.copyFileSync(path.join(project,'cues.json'),path.join(work,'cues.json'))
        const check=audit(await checkProject(work,job))
        cancelled(job)
        const render=await renderProject(work,tmp,spec,job)
        begin(job,'Checking video and audio','Verifying frame count, sync and true peak.',.81)
        const file=path.join(out,'preview.mp4')
        await mediaRun(tmp,['-i',render,'-i','master.wav','-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','256k','-ar','48000','-shortest','-movflags','+faststart',file],job)
        const video=await probe(tmp,file),audio=await measureMaster(tmp,file,job)
        if(!video.frames||!video.audio||Math.abs(video.duration-duration)>.1)throw Error('Output verification failed. Check the last clip and try again.')
        begin(job,'Listening to the final mix','Comparing the preview to the approved transcript.',.85)
        write(tmp,'check-spans.json',{duration:video.duration,excerpts:[]})
        const final=await transcribeCheck(tmp,file,options.lang,job,.85,.98)
        recording(work,'final',final.words,duration)
        const transcript=speechReport(expected,tested,final)
        const qa={video,rate,duration:round(duration),frames,size:[w,h],audio,silence,check,transcript,mix,fastStart:fastStart(file)}
        qa.issues=verify(qa,options)
        write(work,'quality.json',qa)
        write(work,'EDIT.md',writeUp(plan,qa,resolved))
        const stat=fs.statSync(file)
        save(dir,'speech-ready-'+id,{project:m.id,signature:signature(o),bytes:stat.size,modified:stat.mtimeMs})
        save(dir,'speech-preview',{id})
        begin(job,'Preview ready','Watch the cut before saving a master.',1)
        return {id,qa,folder:work}
    }finally{
        // Only discard intermediate files created by this invocation.
        for(const f of ['cut.mkv','check-spans.json','bed.wav','voice.wav','fx.wav','mixed.wav','mixed-fx.wav','music.wav','master.wav','render.mp4','cuts.ffgraph']){
            try{fs.unlinkSync(path.join(tmp,f))}catch{}
        }
        try{fs.rmdirSync(tmp)}catch{}
    }
}
export async function speechEdit(dir,m,o,data,job={}){
    switch(data.action){
        case 'prepare':return buildPlan(dir,m,o,data.settings||{},job)
        case 'review':return loadPlan(dir,(!data.recent&&o.speech?.id)||read(dir,'speech-last')?.id)
        case 'approve':return approvedEdit(dir,m,o,data,job)
        case 'preview':return preview(dir,m,o,job)
        case 'resume':{
            const id=read(dir,'speech-preview')?.id
            const {work,qa}=bundle(dir,m,o,id)
            return {id,qa,folder:work,published:fs.existsSync(path.join(work,'out','master.mp4'))}
        }
        case 'publish':return publish(dir,m,o,data)
        default:throw Error('Choose a speech edit action.')
    }
}
