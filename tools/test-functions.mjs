import {testProject} from './test-page.mjs'
import {createCanvas} from '@napi-rs/canvas'
import {chat,execute} from '../assistant.mjs'
import {drawEffects,createEffect,effectRecipe,validateEffects,videoPath,stripVideoPaths} from '../web/effects.mjs'
import {decodeOverlay,localVideoPath} from '../overlay-import.mjs'
import {ff,render,run,validate} from '../media.mjs'
import {defaults} from '../web/engine.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
const root=fs.mkdtempSync(path.resolve('tools/check/functions-'))
const {folder,m}=testProject(root)
const key=randomUUID(),temp='overlay-'+key+'.upload'
await ff(['-f','lavfi','-i','color=red:size=256x144:d=1.4:rate=30','-f','lavfi','-i','color=green:size=256x144:d=1.6:rate=30',
    '-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-c:v','libx264','-f','mp4',temp],folder)
const video=await decodeOverlay(folder,{key,name:'Synthetic test clip.mp4'})
assert.equal(video.duration,3)
const o={...defaults(m),cuts:[[0,1],[1.6,2.9]],pad:0,radius:0,show:false}
const message=String.raw`"C:\Example\Videos\Test clip.mp4" Add this video as a webcam with a circular outline`
assert.ok(videoPath(message).endsWith('Test clip.mp4'))
assert.ok(!stripVideoPaths(message).includes('Example'))
assert.throws(()=>localVideoPath('../file.mp4'))
assert.throws(()=>localVideoPath('https://example.com/test.mp4'))
const direct=await chat(folder,m,o,{message,overlay:video},{},async()=>{throw Error('Should be local')})
assert.equal(direct.edit.effects[0].nodes[0].asset,key)
assert.equal(direct.edit.effects[0].nodes[0].shape,'circle')
const test={name:'Orbit',x:.3,y:.28,size:20,nodes:[
    {kind:'shape',shape:'star',fill:'#58c7df',repeat:3,keys:[{t:0,angle:0},{t:1,angle:360}]},
    {kind:'text',text:'A',h:.42,w:.4,fill:'#ffffff'},
    {kind:'path',points:[[0,0],[1,0],[1,1]],outline:'#ffdeac',stroke:3}
]}
const reply=await chat(folder,m,direct.edit,{message:'Build an animated star effect',history:[{role:'user',text:message}]},{},async(k,input)=>{
    assert.ok(!JSON.stringify(input).includes('Example'))
    assert.equal(input.effects.length,1)
    return {reply:'OK',operations:[{action:'effect',start:0,end:2.3,text:JSON.stringify(test)}]}
})
const e=reply.edit.effects.at(-1)
assert.equal(reply.created[0].name,'Orbit')
assert.deepEqual(createEffect(reply.edit,effectRecipe(e,reply.edit),e.start,e.end),e)
assert.throws(()=>createEffect(o,{nodes:[{kind:'script',text:'return 1'}]},0,1))
assert.throws(()=>validateEffects(m,{effects:[{...e,nodes:[{kind:'video',asset:'../file'}]}]}))
assert.equal(execute(m,o,{operations:[{action:'effect',text:'{"nodes":[{"kind":"script"}]}'}]}).edit,null)
const png=createCanvas(1280,720)
drawEffects(png.getContext('2d'),null,reply.edit,.4,{})
fs.writeFileSync(path.join(folder,'star.png'),png.toBuffer('image/png'))
const result=path.join(folder,'proof.mp4')
await render(folder,validate(m,reply.edit),result,720,30)
const color=async t=>{
    const frame=await run('ffmpeg',['-loglevel','error','-ss',t,'-i',result,'-frames:v','1','-vf','crop=40:40:1030:550,signalstats,metadata=print:file=-','-f','null','-'],folder)
    return +frame.match(/VAVG=([0-9.]+)/)?.[1]
}
assert.ok(await color(.5)>190,'Red camera before cut')
assert.ok(await color(1.3)<130,'Green camera after cut')
await ff(['-ss',.42,'-i',result,'-frames:v',1,'-vf','scale=800:-2',path.resolve('tools/check/webcam-proof.jpg')],folder)
console.log('Verified an attached video across cuts, local webcam, generated effect, serialization and MP4',result)
