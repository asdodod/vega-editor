import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {testProject} from './test-page.mjs'
const root=fs.mkdtempSync(path.resolve('tools/check/speech-flow-'))
process.env.VEGA_DATA=root
const {speechEdit}=await import('../speech/workflow.mjs')
const {defaults}=await import('../web/engine.mjs')
const {metadata,read}=await import('../media.mjs')
const {folder}=testProject(root,'tools/check/spoken-test','Two takes')
const m=metadata(folder)
let o=defaults(m)
const job={}
Object.defineProperty(job,'title',{set(t){console.log(t)}})
const send=(action,data={})=>speechEdit(folder,m,o,{action,...data},job)
const plan=await send('prepare',{settings:{lang:'ru'}})
console.log(root,plan.groups.map(g=>[g.id,g.text,g.keep,g.graphic]))
assert.equal(plan.groups.filter(g=>g.keep).length,2)
await assert.rejects(send('preview'),/Analyze takes|Approve/)
const rows=plan.groups.map(({id,keep,graphic,anchor,headline,detail})=>({id,keep,graphic,anchor,headline,detail}))
const data={plan:plan.id,rows}
await assert.rejects(send('approve',data),/Approve/)
await assert.rejects(send('approve',{...data,rows:[],confirmed:true}),/review/i)
assert.equal(fs.readdirSync(root+'/Exports').length,0)
const result=await send('approve',{...data,confirmed:true})
o=result.edit
console.log(result.duration,o.speech.graphics)
assert.ok(!fs.existsSync(folder+'/edit.json'))
const {id,qa,folder:bundle}=await send('preview')
console.log(bundle,qa.check,qa.silence,qa.audio,qa.transcript,qa.issues)
const master=bundle+'/out/master.mp4'
assert.equal(fs.existsSync(master),false)
assert.ok(qa.fastStart&&qa.transcript.cutMatches&&qa.transcript.masterMatches)
assert.ok(qa.audio.peak<=-1&&Math.abs(qa.audio.loudness+14)<=.5)
assert.equal(qa.video.frames,qa.frames)
assert.ok(qa.transcript.excerpts.every(e=>e.end-e.start<=5.001))
assert.ok(qa.silence.longestMs<=150)
assert.ok(fs.existsSync(bundle+'/project/build.mjs')&&fs.existsSync(bundle+'/project/index.html'))
assert.equal((await send('resume')).id,id)
await assert.rejects(send('publish',{preview:id}),/approve/)
o.title='Changed'
await assert.rejects(send('publish',{preview:id,confirmed:true}),/changed/)
o.title=''
assert.equal((await send('publish',{preview:id,confirmed:true})).file,path.normalize(master))
assert.deepEqual(fs.readFileSync(master),fs.readFileSync(bundle+'/out/preview.mp4'))
await assert.rejects(send('publish',{preview:id,confirmed:true}),/already saved/)
assert.equal(read(bundle,'quality').video.frames,qa.frames)
console.log('Speech workflow passed.')
