import {review,idea} from '../intelligence.mjs'
import {read,project} from '../media.mjs'
import {defaults} from '../web/engine.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const m=read(project('demo'),'meta')
const test={matched:true,language:'ru',points:[[0,1],[.02,.98],[.08,.78],[.13,.65],[.22,.63],[.5,.58],[.75,.55],[1,.51]],frames:true,request:'Evaluate the invented test graph and the product demo. Look for a useful focus move.'}
const result=await review(project('demo'),m,defaults(m),test,{})
assert.ok(result.summary.length)
console.log(result.summary,result.findings.map(r=>r.action))
fs.writeFileSync('tools/check/astra-review.json',JSON.stringify(result,null,2))
if(process.argv.includes('--story')){
const data={subject:'How a screen recording becomes a clear tutorial with three mouse clicks. Show a real before and after.',format:'short',language:'Russian',duration:28,creator:{audience:'начинающие авторы',needs:'понять наглядно, зачем нужно приближение'}}
const ideas=await idea(data,{})
assert.ok(ideas.concepts.length>=2)
fs.writeFileSync('tools/check/astra-ideas.json',JSON.stringify(ideas,null,2))
console.log(ideas.concepts.map(c=>c.title))
const script=await idea({...data,kind:'script',concept:ideas.concepts[0]}, {})
assert.ok(script.beats.length>=3)
fs.writeFileSync('tools/check/astra-script.json',JSON.stringify(script,null,2))
console.log(script.title,script.beats.length)
}
