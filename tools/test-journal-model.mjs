import {plan} from '../codex.mjs'
import {idea} from '../intelligence.mjs'
import {project,metadata,validate} from '../media.mjs'
import {edit} from '../web/engine.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const dir=project('demo'),m=metadata(dir)
const result=await plan(dir,m,{...edit(m,'lesson'),style:'journal'},{profile:'long',frames:true,model:'astra',request:'Edit a short design report about the real UI demonstration. If visible, introduce the change first and make a brief restrained post-hook sting about the subject.'},{})
validate(m,result.edit)
console.log(result.comment,result.edit.scenes)
fs.writeFileSync('tools/check/director.json',JSON.stringify(result,null,2))
const story=await idea({style:'journal',subject:'How would you show whether newcomers can follow clicks in a screen recording? A test we can film using our own UI.',format:'long',duration:290,language:'Russian'}, {})
assert.ok(story.concepts.length>=2)
console.log(story.concepts.map(s=>s.title))
fs.writeFileSync('tools/check/journal-ideas.json',JSON.stringify(story,null,2))
