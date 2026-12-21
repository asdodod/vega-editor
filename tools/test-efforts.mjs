import {invoke} from '../intelligence.mjs'
import {models} from '../models.mjs'
import assert from 'node:assert/strict'
const model='gpt-6.3-astra'
const job={}
for(const effort of ['persistent','max']){
    assert.ok((await models()).find(m=>m.id===model)?.efforts.some(e=>e.id===effort))
    const timeout=setTimeout(()=>job.cancel?.(),240000)
    try{
        console.log('Testing',effort)
        const result=await invoke('director',{profile:'lesson',duration:6,maximumSeconds:6,clicks:[[1.25,.35,.59]],request:'This is a synthetic six-second silent test. Keep the complete clip. No commentary beyond a single sentence. The task completes on returning one valid plan.',localDraft:{keep:[[0,6]],zoom:[]}}, {model,effort,job})
        assert.ok(result.keep.length)
        console.log(job.detail,result.comment)
    }catch(err){process.exitCode=1;console.error(err.message)}
    finally{clearTimeout(timeout)}
}
