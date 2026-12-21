import {start,run,root,ff} from '../media.mjs'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {record,joinTakes} from '../record.mjs'
const window=start(path.join(root,'tools/check/WindowFixture.exe'),[])
const dir=path.join(root,'tools/check/CaptureTest')
fs.mkdirSync(dir,{recursive:true})
let controller
async function until(fn){
    for(let n=0;n<125;n++){if(fn())return;await wait(80)}
    throw Error('Capture test timed out')
}
try{
const id=String((await once(window.stdout,'data'))[0]).trim()
if(!/^\d+$/.test(id))throw Error("Fixture is not open")
const data={source:'window',hwnd:id,pid:window.pid,fps:60,mic:false,system:false,hardware:process.argv.includes('--gpu')}
const state={}
controller=await record(dir,data,state)
controller.done.catch(console.error)
await wait(1700)
controller.pause()
await until(()=>state.paused)
assert.ok(!state.started)
await wait(720)
controller.resume()
await until(()=>state.started)
await wait(1400)
controller.stop()
const meta=await controller.done
console.log('Recorded',meta.w,meta.h,meta.duration,meta.fps,meta.sound)
assert.equal(meta.fps,60);assert.equal(meta.w,640);assert.equal(meta.h,360)
assert.equal(meta.sound,false)
assert.ok(meta.duration>3&&meta.duration<3.6)
assert.ok(meta.motion.filter(x=>x>.002).length>=3)
await ff(['-i','source.mp4','-vf','fps=1,scale=320:180,tile=3x1','-frames:v','1','test.png'],dir)
}finally{controller?.stop();window.stdin.end('quit\n');await window.done}
const parts=[]
for(let i=0;i<2;i++){
    const sub=path.join(dir,'take-'+i)
    fs.mkdirSync(sub,{recursive:true})
    await ff(['-i','../source.mp4','-t','1','-c:v','copy','video.mkv'],sub)
    for(const stem of ['mic','system'])await ff(['-f','lavfi','-i','sine=frequency='+(stem==='mic'?330:618)+':duration=1','-ac','2','-ar','48000','-c:a','pcm_f32le',stem+'.wav'],sub)
    parts.push({dir:sub,track:[[0,.5,.5,1,1,'hand',1]],marks:[.5],d:1})
}
const joined=await joinTakes(dir,parts,{mic:true,system:true})
assert.deepEqual(joined.marks,[.5,1.5])
assert.ok(joined.sound)
assert.ok(Math.abs(joined.duration-2)<.14)
console.log('Pause/resume, mux, two synthetic audio streams and marker offset passed')
