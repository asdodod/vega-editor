import {testPage,testProject} from './test-page.mjs'
import {createCanvas} from '@napi-rs/canvas'
import {read,render,validate} from '../media.mjs'
import {resizedBox} from '../web/transform.mjs'
import {photoBox} from '../web/scenes.mjs'
import path from 'node:path'
import assert from 'node:assert/strict'
const source=createCanvas(540,540),g=source.getContext('2d')
g.fillStyle='#9658fc';g.beginPath();g.arc(270,270,242,0,Math.PI*2);g.fill()
g.fillStyle='#ffffff';g.font='bold 105px Arial';g.textAlign='center';g.fillText('Vega',270,308)
const orig={x:.15,y:.2,w:.4,h:.5,baseW:.8,baseH:1}
for(const corner of ['nw','ne','sw','se']){
    const dx=corner.endsWith('w')?.1:-.1,dy=corner.startsWith('n')?.1:-.1
    const box=resizedBox(orig,corner,dx,dy,1440,810)
    assert.ok(box.w<orig.w&&box.h<orig.h&&Math.abs(box.w/box.h-.8)<.0001)
    const x=dx>0?'w':null,y=dy>0?'h':null
    assert.ok(Math.abs(orig.x+(orig[x]||0)-box.x-(box[x]||0))<.0001)
    assert.ok(Math.abs(orig.y+(orig[y]||0)-box.y-(box[y]||0))<.0001)
}
await testPage('photo-corners',49868,async({page:p,click,ready,hidden,snap,fixture:{m,folder}})=>{
    await click('.projectBody');await ready()
    const edit=()=>read(folder,'edit')
    const wait=async f=>{for(let i=0;i<100;i++){if(f(edit()?.scenes?.[0]))return;await p.waitForTimeout(50)}throw Error(JSON.stringify(edit()?.scenes))}
    for(const extension of ['png','jpeg']){
        const img={name:'test.'+extension,mimeType:'image/'+extension,buffer:source.toBuffer('image/'+extension)}
        await p.setInputFiles('#photoPick',img)
        await hidden();await p.waitForSelector('#transformBox')
        const r=()=>p.locator('#transformBox').boundingBox()
        const drag=async(x,y,dx,dy)=>{
            await p.mouse.move(x,y);await p.mouse.down()
            await p.mouse.move(x+dx,y+dy,{steps:7});await p.mouse.up()
            await p.waitForTimeout(290)
        }
        assert.equal(await p.locator('#transformBox button:visible').count(),4)
        const a=await r()
        const dot=await p.locator('#transformBox [data-corner=se]').boundingBox()
        await drag(dot.x+7,dot.y+7,-a.width*.51,-a.height*.51)
        await wait(s=>s?.photoScale<.51&&s.photoScale>.47)
        const small=await r()
        assert.ok(Math.abs(small.width/small.height-1)<.005)
        assert.ok(Math.abs(small.x-a.x)<1&&Math.abs(small.y-a.y)<1)
        await drag(small.x+small.width/2,small.y+small.height/2,115,60)
        const b=await r()
        assert.ok(Math.abs((b.x-small.x)-115)<3&&Math.abs((b.y-small.y)-60)<3)
        const chosen=edit().scenes[0]
        assert.equal(chosen.presentation,'overlay')
        await snap('corners-'+extension)
        await p.keyboard.press('Control+z');await wait(s=>s&&s.x<chosen.x-.05)
        await p.keyboard.press('Control+y');await wait(s=>s?.x===chosen.x)
        await p.reload();await click('.projectBody');await ready()
        await click('[data-piece=scenes]');await p.waitForSelector('#transformBox')
        const reopened=await r()
        assert.ok(Math.abs(reopened.width-b.width)<2)
        const o=validate(m,edit()),box=photoBox(1280,720,source,o.scenes[0])
        assert.ok(Math.abs(box.w-720*chosen.photoScale)<.001)
        if(extension==='png'){
            await render(folder,{...o,cuts:[[chosen.start,chosen.start+.65]]},path.join(folder,'photo-test.mp4'),720,30)
            await click('#deletePiece');await wait(s=>!s);await p.keyboard.press('Home')
        }
    }
},{setup:dir=>testProject(dir)})
