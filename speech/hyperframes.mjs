import fs from 'node:fs'
import path from 'node:path'
import {root} from '../media.mjs'
import {command,begin} from './processing.mjs'
import {buildComposition} from './package.mjs'
const modules=path.join(root,'.runtime','hyperframes','node_modules')
const cli=path.join(modules,'hyperframes','bin','hyperframes.mjs')
const fonts=path.join(root,'node_modules','@fontsource-variable','inter')
function localEnv(){
    const browser=[process.env.HYPERFRAMES_BROWSER_PATH,...['ProgramFiles(x86)','ProgramFiles','LocalAppData'].flatMap(k=>
        ['Microsoft\\Edge\\Application\\msedge.exe','Google\\Chrome\\Application\\chrome.exe'].map(t=>path.join(process.env[k]||'',t)))].find(p=>p&&fs.existsSync(p))
    if(!browser||!fs.existsSync(cli))throw Error('HyperFrames needs a local Edge or Chrome browser and the Vega speech runtime.')
    return {...process.env,HYPERFRAMES_BROWSER_PATH:browser,PUPPETEER_EXECUTABLE_PATH:browser,
        DO_NOT_TRACK:'1',HYPERFRAMES_TELEMETRY_DISABLED:'1',HF_TELEMETRY_DISABLED:'1',NO_COLOR:'1'}
}
export const write=(dir,file,data)=>fs.writeFileSync(path.join(dir,file),typeof data==='string'?data:JSON.stringify(data,null,2)+'\n')
export function packageProject(project,spec,cues,words){
    fs.mkdirSync(project,{recursive:true})
    const copy=(src,dst)=>fs.copyFileSync(src,path.join(project,dst))
    copy(path.join(root,'speech','package.mjs'),'build.mjs')
    copy(path.join(modules,'gsap','dist','gsap.min.js'),'gsap.min.js')
    if(fs.existsSync(path.join(modules,'gsap','LICENSE.md')))copy(path.join(modules,'gsap','LICENSE.md'),'GSAP-LICENSE.md')
    for(const name of ['latin','cyrillic'])copy(path.join(fonts,'files','inter-'+name+'-wght-normal.woff2'),'inter-'+name+'.woff2')
    if(fs.existsSync(path.join(fonts,'LICENSE')))copy(path.join(fonts,'LICENSE'),'Inter-LICENSE.txt')
    const clips=Object.fromEntries(Object.entries(cues).map(([id,q])=>[id,{from:id,to:id,pre:q.pre,post:q.post}]))
    write(project,'composition.json',spec)
    write(project,'cues.json',{cues,clips})
    write(project,'transcript.json',words)
    return buildComposition(project)
}
export async function hf(dir,args,job,options={}){
    return command(dir,process.execPath,[cli,...args],job,{env:localEnv(),...options})
}
export async function checkProject(work,job){
    begin(job,'Checking the composition','Inspecting the layout and timing with HyperFrames.',.50)
    const result=await hf(work,['check','project','--snapshots','--json','--budget=90s'],job,{acceptExit:true,timeout:160000})
    write(work,'check.log',result.output+'\n'+result.diagnostics)
    let report=null
    try{report=JSON.parse(result.output)}catch{}
    if(report)write(work,'check.json',report)
    return {ok:result.ok,report,summary:result.output.slice(-400)}
}
export async function renderProject(work,tmp,spec,job){
    begin(job,'Rendering the preview','HyperFrames · '+spec.w+' × '+spec.h+' · '+spec.fps+' fps',.57)
    const target=path.join(tmp,'render.mp4')
    const phases={compile:'Building scenes',extract_video:'Extracting frames',process_audio:'Checking audio',capture:'Rendering frames',encode:'Encoding frames',assemble:'Combining tracks'}
    let buffer=''
    const status=data=>{
        const lines=(buffer+data).split(/\r?\n/);buffer=lines.pop().slice(-500)
        for(const line of lines){
            if(!line.startsWith('@hf-progress '))continue
            let event
            try{event=JSON.parse(line.slice(13))}catch{continue}
            if(Number.isFinite(event.pct))job.progress=Math.max(job.progress,.57+Math.min(100,event.pct)*.0023)
            if(phases[event.code])job.detail=phases[event.code]+(event.total?' · '+event.done+' of '+event.total:'…')
        }
    }
    const render=await hf(work,['render','project','--output',target,'--fps',String(spec.fps),'--quality','high','--workers','1','--no-browser-gpu'],job,{acceptExit:true,status})
    write(work,'render.log',render.output+'\n'+render.diagnostics)
    if(!render.ok||!fs.existsSync(target))throw Error('HyperFrames could not render this edit. '+(render.diagnostics||render.output).slice(-440))
    return target
}
