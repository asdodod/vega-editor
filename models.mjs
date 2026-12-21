import {createInterface} from 'node:readline'
import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import {start,run} from './media.mjs'

export async function cliPath(){
    if(process.env.VEGA_CODEX)return process.env.VEGA_CODEX
    const location=await run('powershell.exe',['-NoProfile','-NonInteractive','-Command','(Get-AppxPackage -Name OpenAI.Codex).InstallLocation']).catch(()=>'')
    const exe=path.join(location.trim(),'app','resources','codex.exe')
    return location.trim()&&fs.existsSync(exe)?exe:'codex.exe'
}
export function publicModels(items){
    const models=[]
    for(const m of items){
        if(m.hidden||!m.model||!/^[a-z0-9][a-z0-9._:/-]{0,99}$/i.test(m.model)||models.some(x=>x.id===m.model))continue
        const efforts=(m.supportedReasoningEfforts||[]).filter(s=>/^[a-z0-9][a-z0-9_-]{0,40}$/i.test(s.reasoningEffort)).map(s=>({id:s.reasoningEffort,detail:String(s.description||'').slice(0,180)}))
        models.push({id:m.model,name:String(m.displayName||m.model).slice(0,90),recommended:!!m.isDefault,images:!m.inputModalities||m.inputModalities.includes('image'),efforts,standard:m.defaultReasoningEffort||''})
    }
    if(!models.length)throw Error('Codex did not advertise any visible models.')
    return models
}
async function discover(){
    const exe=await cliPath()
    // A stdio-only, catalog-only connection. No thread is opened or read.
    const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'vega-list-'))
    const proc=start(exe,['app-server','--stdio'],cwd)
    const reading=createInterface({input:proc.stdout})
    try{
        return await new Promise((resolve,reject)=>{
            let id=1,done=false
            const fail=()=>{if(!done)reject(Error('Could not load the Codex model list. Check sign-in and retry.'))}
            const timer=setTimeout(fail,18000)
            timer.unref()
            const send=data=>proc.stdin.write(JSON.stringify(data)+'\n')
            const page=cursor=>send({method:'model/list',id:++id,params:{limit:50,includeHidden:false,...(cursor?{cursor}:{})}})
            const found=[]
            reading.on('line',line=>{
                let msg
                try{msg=JSON.parse(line)}catch{return}
                if(msg.id!==id||msg.method||done)return
                if(msg.error||!msg.result)return fail()
                if(id===1){
                    send({method:'initialized',params:{}})
                    page(null)
                    return
                }
                if(!Array.isArray(msg.result.data))return fail()
                found.push(...msg.result.data)
                if(msg.result.nextCursor&&id<12)return page(msg.result.nextCursor)
                clearTimeout(timer);done=true
                try{resolve(publicModels(found))}catch(err){reject(err)}
            })
            proc.done.then(fail,fail).finally(()=>clearTimeout(timer))
            send({method:'initialize',id,params:{clientInfo:{name:'vega_editor',title:'Vega',version:'1.0.0'},capabilities:{experimentalApi:false}}})
        })
    }finally{
        reading.close()
        proc.stdin.end()
        const timer=setTimeout(()=>proc.kill(),1200)
        await proc.done.catch(()=>{})
        clearTimeout(timer)
        fs.rmSync(cwd,{force:true,recursive:true,maxRetries:2})
    }
}
let current,stamp=0,pending
export async function models(force=false){
    if(!force&&current&&Date.now()-stamp<300000)return current
    if(!pending)pending=discover().then(result=>{current=result;stamp=Date.now();return result}).finally(()=>pending=null)
    return pending
}
export async function selection({model,effort,images}){
    const id=model==='astra'?'gpt-6.3-astra':['codex','default',undefined,''].includes(model)?'':model
    if(!id&&(!effort||effort==='default'))return {name:'Codex',args:[]}
    const list=await models()
    const chosen=list.find(m=>id?m.id===id:m.recommended)
    if(!chosen)throw Error('This model is no longer in your Codex list. Refresh models and choose another.')
    if(images&&!chosen.images)throw Error(chosen.name+' does not support images. Select an image-capable model or turn off frames.')
    const args=id?['--model',id]:[]
    if(effort&&effort!=='default'){
        if(!chosen.efforts.some(e=>e.id===effort))throw Error(chosen.name+' does not support the selected effort. Choose an available level.')
        args.push('-c','model_reasoning_effort='+JSON.stringify(effort))
    }
    return {name:chosen.name,args}
}

export async function connection(force=false){
    try{
        const p=start(await cliPath(),['login','status'])
        p.stdout.resume();p.stdin.end()
        const timer=setTimeout(()=>p.kill(),7000)
        try{await p.done}finally{clearTimeout(timer)}
    }catch{return {signedIn:false,models:0,astra:false}}
    const all=await models(force)
    return {signedIn:true,models:all.length,astra:all.some(m=>m.id==='gpt-6.3-astra')}
}
