import {createInterface} from 'node:readline'
import path from 'node:path'
import fs from 'node:fs'
import {read,save,root,start} from './media.mjs'

const knownLang=new Set(['auto','en','ru','uk','es','de','fr','pt'])
const pending=new Map()
export function availableAnalysis(){
    return {speech:fs.existsSync(path.join(root,'.runtime/speech/model.bin')),faces:fs.existsSync(path.join(root,'.runtime/yunet.onnx'))}
}
export function analyze(dir,m,{speech=false,faces=false,lang='auto',force=false},state={}){
    if(!knownLang.has(lang))throw Error('Unknown transcription language')
    if(pending.has(dir))throw Error('Analysis is already running on this video')
    const result=processSource(dir,m,{speech,faces,lang,force},state).finally(()=>pending.delete(dir))
    pending.set(dir,result)
    return result
}
async function processSource(dir,m,{speech,faces,lang,force},state){
    const tasks=[...(speech&&m.sound?['speech']:[]),...(faces?['faces']:[])]
    const answer={}
    for(const [i,task] of tasks.entries()){
        if(state.cancelled)throw Error('Analysis cancelled. Your source is safe.')
        const old=read(dir,task)
        if(!force&&old&&(task!=='speech'||old.request===lang||lang==='auto')){
            Object.assign(answer,old)
            continue
        }
        if(!availableAnalysis()[task])throw Error('Local analysis model missing. Check Vega’s .runtime folder.')
        state.title=task==='speech'?'Transcribing on this PC':'Finding the subject'
        state.progress=i/tasks.length
        state.detail=task==='speech'?'Loading the speech model…':'Looking for faces…'
        const proc=start(process.env.VEGA_PYTHON||'python',['-I',path.join(root,'tools','analyze.py'),task,'source.mp4',m.duration,lang],dir)
        state.cancel=()=>{state.cancelled=true;proc.kill()}
        proc.stdin.end()
        const words=[],points=[]
        let language
        try{
            for await(const line of createInterface({input:proc.stdout})){
                if(!line.startsWith('{'))continue
                const data=JSON.parse(line)
                if(data.words)words.push(...data.words)
                if(data.point)points.push(data.point)
                if(data.language)language=data.language
                if(Number.isFinite(data.progress))state.progress=(i+data.progress)/tasks.length
            }
            await proc.done
        }catch(err){
            if(state.cancelled)throw Error('Analysis cancelled. Your source is safe.')
            throw Error('Local '+task+' analysis failed. '+err.message.slice(-320))
        }finally{delete state.cancel}
        const result=task==='speech'?{words,language,request:lang}:{faces:points}
        save(dir,task,result)
        Object.assign(answer,result)
    }
    return answer
}
