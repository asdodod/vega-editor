import fs from 'node:fs'
import assert from 'node:assert/strict'
import {metadata} from '../media.mjs'
import {evidenceSheets,critique} from '../critic.mjs'
import {defaults,reviewFrames,edit} from '../web/engine.mjs'
import {loadImage,createCanvas} from '@napi-rs/canvas'
const dir='tools/check/sound-test/library/demo',m=metadata(dir),o={...defaults(m),cuts:[[.3,2],[3.5,5.9]],title:'Vega Test'}
for(const fps of [30,60])for(const d of [.04,1,8,33.5,75,286,1950,3624])for(const depth of ['balanced','detailed']){
    const keys=reviewFrames(m,{...o,cuts:[[0,d]]},depth,fps)
    assert.equal(keys[0],0)
    assert.equal(keys.at(-1),Math.round(d*fps)-1)
    assert.ok(keys.length<=(depth==='balanced'?60:300))
    assert.ok(keys.every((v,i)=>i===0||v>keys[i-1]))
}
const f=reviewFrames(m,o,'balanced',30)
const s=await evidenceSheets(dir,m,o,f,30,{})
fs.writeFileSync('tools/check/review-sample.jpg',s[0].jpeg)
console.log(s[0].times)
assert.equal(s.flatMap(p=>p.times).length,f.length)
const img=await loadImage(s[0].jpeg),g=createCanvas(img.width,img.height).getContext('2d')
g.drawImage(img,0,0)
const data=(x,y)=>g.getImageData(x,y,330,210).data
assert.notDeepEqual(data(12,12),data(482,12))
assert.ok(data(12,12).some(x=>x>215&&x<254))
const short=edit(m,'short','story')
const small=await evidenceSheets(dir,m,short,reviewFrames(m,short,'balanced',60),60,{})
fs.writeFileSync('tools/check/review-vertical.jpg',small[0].jpeg)
await assert.rejects(critique(dir,m,o,{frames:false}),/Confirm/)
console.log('Sampling a real rendered cut, portrait, head and tail coverage passed')
