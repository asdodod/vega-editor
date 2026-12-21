import {createCanvas} from '@napi-rs/canvas'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {automaticZooms,pointerAt,cameraAt,geometry,useCanvasFactory} from '../web/motion.mjs'
import {edit,draw} from '../web/engine.mjs'
import {validate,render,read,project} from '../media.mjs'
useCanvasFactory(createCanvas)
const track=[[0,.5,.5,0,1],[.05,.45,.5,0,1],[.55,.05,.01,0,1],[.8,.02,.02,1,1],[.9,.02,.02,0,1],[1.5,.54,.5,0,1],[1.87,.975,.95,1,1],[1.99,.97,.94,0,1],[2.37,.89,.96,1,1],[2.49,.89,.96,0,1],[4.4,.9,.96,0,0],[7.5,.6,.2,1,1],[8,.6,.2,0,1]]
const m={id:'unit',track,clicks:track.filter(p=>p[3]),motion:[],audio:[],marks:[],w:1920,h:1080,duration:10}
const o=edit(m,'lesson')
assert.equal(o.zooms.length,2)
assert.deepEqual(automaticZooms({...m,clicks:[]}),[])
for(let [t,x,y] of m.clicks){
    let p=pointerAt(m,t,80,o)
    assert.ok(Math.hypot(x-p.x,y-p.y)<.001)
    const b=geometry(1920,1080,m,o,t)
    assert.ok(x*b.ww+b.xx>=b.X&&x*b.ww+b.xx<=b.X+b.W)
    assert.ok(y*b.hh+b.yy>=b.Y&&y*b.hh+b.yy<=b.Y+b.H)
    assert.ok(b.z>1.5)
}
assert.equal(cameraAt(m,{...o,zooms:[[3,5,.7,.35,2,'auto']]},4).z,1)
assert.equal(cameraAt(m,{...o,zooms:[[3,5,.7,.35,2,'manual',true]]},4).z,1)
assert.equal(pointerAt(m,3.98,78,{idle:.7}).visible,false)
assert.equal(pointerAt(m,4.7,78,{}).visible,false)
let maxStep=0,prev
for(let frame=0;frame<=600;frame++){
    const b=geometry(1920,1080,m,o,frame/60)
    assert.ok(b.xx<=b.X+.00001&&b.yy<=b.Y+.00001&&b.xx+b.ww>=b.X+b.W-.0001&&b.yy+b.hh>=b.Y+b.H-.0001)
    if(prev)maxStep=Math.max(maxStep,Math.hypot(b.xx-prev.xx,b.yy-prev.yy))
    prev=b
}
console.log({maxStep})
assert.ok(maxStep<170)
const c=createCanvas(1280,720),src=createCanvas(1920,1080),g=src.getContext('2d')
g.fillStyle='#ecedef';g.fillRect(0,0,1920,1080)
for(let y=0;y<1080;y+=120)for(let x=0;x<1920;x+=120){g.fillStyle='#d4d5df';g.fillRect(x,y,118,118)}
for(const t of [0,.16,.55,.8,1.48,1.61,1.87,2.32,4.7]){
    draw(c.getContext('2d'),src,m,o,t)
    fs.writeFileSync('tools/check/pointer-'+t+'.png',c.toBuffer('image/png'))
}
assert.throws(()=>validate(m,{...o,zoomSpeed:-100}))
if(process.argv.includes('--render')){
    const dir=project('demo'),demo=read(dir,'meta')
    await render(dir,{...edit(demo,'lesson'),cuts:[[.95,3.1],[7.25,8.9]]},process.cwd()+'/tools/check/motion.mp4',720,60)
}
console.log('Motion tests passed')
