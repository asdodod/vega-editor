import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {randomUUID} from 'node:crypto'
import {defaults} from '../web/engine.mjs'
import {ff,save,metadata,validate} from '../media.mjs'
import {observeVideo} from '../vision.mjs'
import {chat,execute} from '../assistant.mjs'
import {focusPlan} from '../focus.mjs'
import {geometry,cameraAt} from '../web/motion.mjs'
import {sourceBox,createEffect,webcamRecipe} from '../web/effects.mjs'
import {evidenceSheets} from '../critic.mjs'

const folder=fs.mkdtempSync(path.resolve('tools/check/synthetic-watch-'))
const w=1280,h=720,duration=8
const c=createCanvas(w,h),g=c.getContext('2d')
function star(x,y,r){
    g.beginPath()
    for(let i=0;i<10;i++){
        const a=i*Math.PI/5-Math.PI/2,k=i%2?.44:1
        g[i?'lineTo':'moveTo'](x+Math.cos(a)*k*r,y+Math.sin(a)*k*r)
    }
    g.closePath();g.fillStyle='#ffba34';g.fill()
}
function draw(t){
    g.fillStyle=t<4?'#192547':'#153635';g.fillRect(0,0,w,h)
    g.fillStyle='#071828'
    g.beginPath();g.roundRect(65,52,1060,70,18);g.fill()
    g.font='24px Arial';g.fillStyle='#ffffff'
    if(t<4){
        g.fillText('When is sunrise?'.slice(0,Math.ceil(t*5)),110,94)
        g.beginPath();g.arc(386,382,76,0,Math.PI*2);g.fillStyle='#6fd0ff';g.fill()
    }else{
        g.fillText('When is sunrise?',110,94)
        g.font='bold 28px Arial';g.fillText('Обзор от ИИ',164,283)
        g.font='26px Arial';g.fillText('The sun rises in the east.',164,332)
        g.fillText('Check the local forecast.',164,373)
        star(962,376,90)
    }
}
for(let i=0;i<32;i++){draw(i/4);fs.writeFileSync(path.join(folder,'s'+i+'.png'),c.toBuffer('image/png'))}
await ff(['-framerate',4,'-i','s%d.png','-vf','fps=30','-pix_fmt','yuv420p','-c:v','libx264','-threads','3','-crf','14','source.mp4'],folder)
for(let i=0;i<32;i++)fs.unlinkSync(path.join(folder,'s'+i+'.png'))
fs.writeFileSync(path.join(folder,'thumb.jpg'),c.toBuffer('image/jpeg',88))
save(folder,'meta',{id:randomUUID(),w,h,duration,fps:30,sound:false,recorded:true,track:[],motion:[],clicks:[[.2,.186,.128,1,1,'text',1]],marks:[],audio:[]})
const m=metadata(folder),o=defaults(m)
const info=(await observeVideo(folder,m,o,1.3)).info
console.log(folder,{frames:info.frames,analyzed:info.analyzed,main:info.regions.filter(v=>v.kind!=='text')})
assert.equal(info.analyzed,240)
assert.ok(info.regions.some(v=>v.kind==='answer'))
assert.ok(info.regions.some(v=>v.kind==='typing'))
const ask='highlight the text i was typing and zoom into it, then show the answer from AI'
const plan=focusPlan({reply:'Removed the zoom.',operations:[{action:'clear_zooms'},{action:'remove_effect'}]},ask,info,1.3)
const res=execute(m,o,plan,false,[],[],info.regions)
assert.equal(res.edit.zooms.length,2)
assert.equal(res.edit.effects.length,2)
assert.equal(res.jumps.length,2)
assert.ok(res.jumps[0].at<4&&res.jumps[1].at>4)
for(const [i,j] of res.jumps.entries()){
    const e=res.edit.effects[i],box=geometry(w,h,m,res.edit,j.at)
    const p=sourceBox(e,box,w,h)
    assert.ok(cameraAt(m,res.edit,j.at).z>1.2)
    assert.ok(Math.abs((p.x+p.w/2)*w-(box.xx+e.x*box.ww))<.01)
    assert.ok(Math.abs((p.y+p.h/2)*h-(box.yy+e.y*box.hh))<.01)
}
const overlap=execute(m,o,{operations:[{action:'zoom',start:1,end:4,x:.2,y:.2,value:1.7},{action:'zoom',start:3,end:6,x:.4,y:.4,value:2}]})
assert.equal(overlap.edit.zooms.length,2)
assert.equal(overlap.edit.zooms[0][1],overlap.edit.zooms[1][0])
const noVision=await chat(folder,m,o,{message:'Leave this unchanged',frames:false,web:false,effort:'persistent'}, {},async(kind,input,opts)=>{
    assert.equal(opts.images,undefined)
    assert.equal(input.video,undefined)
    assert.equal(input.web.enabled,false);assert.equal(opts.web,false)
    assert.equal(opts.effort,'persistent')
    return {reply:'No edit.',operations:[]}
})
assert.equal(noVision.edit,null)
// Reproduce the mixed request without calling any service. The wording of a
// reply must never be interpreted as a request to zoom in on screen text.
const intended={reply:'A blue circle on the left, then an orange star on the right. https://example.com/',
    operations:[{action:'zoom',x:.751,y:.522,start:4.4,end:7.5,value:2},{action:'web_music',text:'lofi',value:14}]}
const mixed='Name the two large colored shapes. Add one 2x zoom from 4.4 to 7.5 seconds centered on the second shape. Also add some chill lofi music from the internet. Keep the reply under 78 words.'
for(const request of [mixed,'Add a zoom here. Keep the reply under 78 words.','Сделай зум сюда и ответь кратко.']){
    assert.deepEqual(focusPlan(intended,request,info,1.5),intended)
}
const sample=await chat(folder,m,o,{message:mixed,frames:true,vision:'timeline',web:true,position:1.5,effort:'medium'}, {},async(kind,e,opts)=>{
    assert.equal(kind,'chat')
    assert.equal(e.web.musicRequested,true)
    assert.ok(e.video.frames>=12&&e.video.details)
    assert.equal(e.sampleTimes.length,e.video.frames)
    assert.ok(e.sampleTimes.includes(1.5))
    assert.ok(e.sampleTimes.at(-1)>7.9)
    const shots=await opts.images(folder)
    assert.equal(shots.length,e.video.pageCount+2)
    const still=await loadImage(shots.at(-2))
    g.drawImage(still,0,0,w,h)
    const [red,green,blue]=g.getImageData(386,382,1,1).data
    assert.ok(blue>220&&green>155&&red<150,'playhead image must contain the blue circle')
    for(const f of shots)fs.unlinkSync(f)
    return structuredClone(intended)
},async (dir,{style})=>{
    assert.equal(style,'lofi')
    return {id:randomUUID(),name:'Audio fixture',duration:12,peaks:[123],sourceInfo:{provider:'Test',license:'CC0'}}
})
assert.deepEqual(sample.edit.zooms[0].slice(0,5),[4.4,7.5,.751,.522,2])
assert.ok(sample.reply.startsWith(intended.reply))
assert.equal(sample.edit.audioClips.length,1)
assert.equal(sample.jumps[0].name,'Zoom')
// Check the preview image pixels with a real, advancing webcam layer. The
// same scene must work in an empty photo project with no source video.
const ref={id:randomUUID(),name:'Demo',w,h,duration}
const webcam={...o,videos:[ref]}
webcam.effects=[createEffect(webcam,webcamRecipe(1,{x:.5,y:.5,size:50}),0,8)]
const webcamDir=path.join(folder,'overlay-test')
fs.mkdirSync(webcamDir)
fs.copyFileSync(path.join(folder,'source.mp4'),path.join(webcamDir,'overlay-'+ref.id+'.mp4'))
const pixels=[]
const sheets=await evidenceSheets(webcamDir,{...m,blank:true},webcam,[30,151],30,{},({assets})=>{
    const video=[...assets.videos.values()][0]
    const rgb=video.getContext('2d').getImageData(18,18,1,1).data
    pixels.push([rgb[1],rgb[2]])
})
assert.ok(pixels[0][1]>pixels[0][0]+20&&pixels[1][1]>pixels[0][0]+10)
assert.ok(sheets[0].jpeg.length>1000)
const cancel={}
await assert.rejects(evidenceSheets(webcamDir,{...m,blank:true},webcam,[0,30],30,cancel,()=>cancel.cancel()),/cancelled/)
save(folder,'edit',validate(m,res.edit))
fs.writeFileSync('tools/check/synthetic-path.txt',folder)
console.log('Vision checks passed without a model request')
