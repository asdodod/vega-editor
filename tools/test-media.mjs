import {prepare,render,project} from '../media.mjs'
import {edit,locate,lengthOf} from '../web/engine.mjs'
import assert from 'node:assert/strict'
const dir=project('demo')
const m=await prepare(dir,'Forma Studio')
const o=edit(m,'lesson')
console.log(m.w,m.h,m.duration,m.audio.length,m.motion.length,o)
assert.equal(m.clicks.length,3)
assert.equal(locate([[0,2],[4,6]],2.5),4.5)
assert.equal(lengthOf([[0,2],[4,6]]),4)
await render(dir,{...o,cuts:[[1,3],[7,8.5]]},'test.mp4',720,30)
await render(dir,{...edit(m,'short'),cuts:[[0,1],[5,6]]},'short.mp4',720,60)
