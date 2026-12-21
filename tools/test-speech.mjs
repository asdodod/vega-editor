import assert from 'node:assert/strict'
import {metadata} from '../media.mjs'
import {speechMask,silenceStats,takeCandidates,speechCuts,wordAnchor,retimeWords} from '../speech/voice.mjs'
import {cutSource,envelope,frameRate,mixSpeech,measureMaster} from '../speech/processing.mjs'
import {defaults} from '../web/engine.mjs'
import {newAudio,withAudio} from '../web/mixer.mjs'
import {findAsset} from '../web/assets.mjs'
import fs from 'node:fs'
import path from 'node:path'
const loud=n=>Array(n).fill(-14),silent=n=>Array(n).fill(-67)
assert.equal(speechMask([...silent(4),...loud(4),...silent(5)]).reduce((s,v)=>s+v),0)
assert.equal(speechMask([...silent(4),...loud(5),...silent(5)]).reduce((s,v)=>s+v),11)
const masked=speechMask([...loud(40),...silent(15),...loud(2),...silent(25),...loud(35)])
assert.ok(masked[55]&&masked[49]&&!masked[64])
const test=speechMask([...loud(50),...silent(22),...loud(40)])
const trial=[{in:0,out:1.12,keep:true}]
const fast=speechCuts(trial,test,1.12,100)
assert.ok(fast.length===2&&Math.abs(fast[1][0]-fast[0][1]-.11)<.011)
assert.equal(speechCuts(trial,test,1.12,100,{density:'natural'}).length,1)
assert.equal(wordAnchor([[.1,.2,'«ЭТИ!»'],[.5,.6,'эти.']],'Эти',2,.03),.53)
const dir=path.resolve('tools/check/spoken-test')
const m=metadata(dir)
const env=await envelope(dir,'source.mp4'),mask=speechMask(env),job={}
const plan=takeCandidates(m.words,mask,m.duration)
console.log(plan.groups.map(r=>[r.id,r.in,r.out,r.keep,r.text]))
assert.equal(plan.groups.length,4)
assert.deepEqual(plan.groups.map(g=>g.keep),[false,false,true,true])
const rate=frameRate(m.fps),cuts=speechCuts(plan.groups,mask,m.duration,rate.value)
console.log({cuts,words:retimeWords(m.words,cuts).map(w=>w[2])})
const tmp=fs.mkdtempSync(path.resolve('tools/check/speech-audio-'))
const {duration}=await cutSource(dir,tmp,cuts,rate,job)
const o=withAudio({...defaults(m),cuts},[{...newAudio(findAsset('scoop'),0,75),loop:true,length:duration}])
const mixed=await mixSpeech(dir,tmp,m,o,duration,job,{gap:15})
const check=await measureMaster(tmp,'master.wav',job)
const silence=silenceStats(await envelope(tmp,'cut.mkv'))
console.log({tmp,mixed,check,silence})
assert.ok(mixed.duck)
assert.ok(Math.abs(check.loudness+14)<.6&&check.peak<=-1)
assert.ok(silence.longestMs<300)
