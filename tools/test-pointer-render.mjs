import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {parseEvents,joinTakes} from '../record.mjs'
import {render,run,ff} from '../media.mjs'
import {screenDemo} from '../web/engine.mjs'
import {pointerAt,cameraAt} from '../web/motion.mjs'
// Pass the test fixture directory printed by test-pointer.mjs (not a user project).
const source=path.resolve(process.argv[2]||'tools/check/pointer-uCGoMK')
const base=fs.mkdtempSync(path.resolve('tools/check/pointer-proof-'))
const dir=path.join(base,'take-0')
fs.mkdirSync(dir)
for(const f of ['video.mkv','events.txt'])fs.copyFileSync(path.join(source,f),path.join(dir,f))
const probe=async file=>+await run('ffprobe',['-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',file],base)
const d=await probe(path.join(dir,'video.mkv'))
const part={...parseEvents(fs.readFileSync(path.join(dir,'events.txt'),'utf8'),d,{w:640,h:360}),dir,d,w:640,h:360}
const meta=await joinTakes(base,[part],{mic:false,system:false})
assert.equal(meta.recorded,true)
assert.equal(meta.cursorEmbedded,false)
assert.equal(meta.pointerSamples,part.samples.polls)
assert.ok(meta.pointerSamples>100)
assert.ok(meta.track.length>20)
assert.ok(meta.clicks.length>=1)
const first=meta.clicks[0][0],last=meta.clicks.at(-1)[0]
const cuts=[[Math.max(0,first-.3),Math.min(meta.duration,last+1.15)]]
const options=screenDemo(meta,{cuts})
assert.ok(options.show&&options.zooms.length)
assert.equal(screenDemo({...meta,cursorEmbedded:true}).show,false)
for(const p of meta.clicks){
    const cursor=pointerAt(meta,p[0],options.smooth,options)
    assert.ok(cursor.visible&&Math.hypot(cursor.x-p[1],cursor.y-p[2])<.001)
    assert.ok(cameraAt(meta,options,p[0]).z>1.1)
}
const file=process.argv[3]?path.resolve(process.argv[3]):path.join(base,'proof.mp4')
assert.ok(!fs.existsSync(file),'Will not overwrite existing output')
console.log({base,points:meta.track.length,visible:meta.track.filter(p=>p[4]).length,clicks:meta.clicks.length,zooms:options.zooms.length})
await render(base,options,file,720,30)
const duration=await probe(file)
assert.ok(Math.abs(duration-(cuts[0][1]-cuts[0][0]))<.07)
await ff(['-ss',String(first-cuts[0][0]+.12),'-i',file,'-frames:v','1','-vf','scale=800:-2','pointer-result.png'],base)
console.log({file,duration})
