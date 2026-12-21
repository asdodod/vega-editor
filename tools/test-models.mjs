import {models,selection} from '../models.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const data=await models()
fs.writeFileSync('tools/check/available.json',JSON.stringify(data,null,2))
for(const m of data)console.log(m.recommended?'*':' ',m.name,m.id,m.images,m.efforts.map(e=>e.id).join(','))
assert.ok(data.length)
for(const m of data)for(const e of m.efforts)assert.deepEqual((await selection({model:m.id,effort:e.id})).args,['--model',m.id,'-c','model_reasoning_effort='+JSON.stringify(e.id)])
await assert.rejects(selection({model:'not-real'}))
await assert.rejects(selection({model:data[0].id,effort:'not-real'}))
