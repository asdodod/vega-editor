import {testPage,testProject} from './test-page.mjs'
import {zoomInterval,focusCrop} from '../web/screen-edit.mjs'
import {defaults} from '../web/engine.mjs'
import {geometry,cameraAt} from '../web/motion.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'

for(const ratio of ['source','wide','square','portrait'])for(const fit of ['contain','cover']){
    const m={w:1920,h:1080,duration:9,track:[],clicks:[]}
    const o={...defaults(m),pad:9,ratio,fit,zooms:[[2,4,.35,.52,2,'auto']]}
    assert.equal(zoomInterval(m,o,3).index,0)
    assert.equal(zoomInterval(m,o,1).range[1],2)
    assert.equal(zoomInterval(m,o,4.3).range[0],4)
    for(let i=0;i<11;i++){
        const x=i/10,y=1-x,c=focusCrop(m,o,1,x,y,1.75)
        assert.ok(c.left>=0&&c.top>=0&&c.width>0&&c.height>0&&c.left+c.width<=1.00001&&c.top+c.height<=1.00001)
        assert.ok(x>=c.left-.0001&&x<=c.left+c.width+.0001&&y>=c.top-.0001&&y<=c.top+c.height+.0001)
    }
}
const native=process.env.VEGA_NATIVE_TEST==='1'
await testPage('zoom-point-'+(native?'rust':'js'),native?49863:49864,async({page:p,fixture:{m,folder},click,snap,ready})=>{
    const wait=async pred=>{
        for(let i=0;i<120;i++){
            try{
                const o=JSON.parse(fs.readFileSync(path.join(folder,'edit.json')))
                if(pred(o))return o
            }catch{}
            await p.waitForTimeout(40)
        }
        throw Error('Wrong zoom state. '+(await p.locator('#notice').textContent()))
    }
    await click('.projectBody');await ready()
    await click('#restore');await wait(o=>!o.zooms.length)
    await click('#addZoom')
    await p.waitForSelector('#focusFrame')
    await p.keyboard.press('Escape')
    await p.waitForSelector('#focusPicker',{state:'hidden'})
    assert.equal(await p.locator('[data-zoom]').count(),0)
    await p.keyboard.press('z')
    const frame=await p.locator('#focusFrame').boundingBox()
    await p.mouse.move(frame.x+frame.width*.82,frame.y+frame.height*.27)
    await p.mouse.wheel(0,-110)
    await p.waitForFunction(()=>document.querySelector('#focusScale').textContent==='1.7×')
    await snap('zoom-point')
    await p.mouse.down()
    await p.mouse.move(frame.x+frame.width*.755,frame.y+frame.height*.24,{steps:6})
    await p.mouse.up()
    const saved=await wait(o=>o.zooms.length===1)
    const z=saved.zooms[0]
    assert.equal(z[4],1.7)
    assert.ok(Math.abs(z[2]-.755)<.003&&Math.abs(z[3]-.24)<.003)
    await p.waitForSelector('#focusPin')
    await snap('zoom-target')
    const dot=await p.locator('#focusPin').boundingBox()
    const image=await p.locator('#canvas').boundingBox()
    const t=await p.locator('video').evaluate(v=>v.currentTime)
    assert.ok(cameraAt(m,saved,t).z>1.69)
    const projection=geometry(image.width,image.height,m,saved,t)
    assert.ok(Math.abs((dot.x+dot.width/2-image.x)-(projection.xx+projection.ww*z[2]))<2)
    await p.mouse.move(dot.x+10,dot.y+10)
    await p.mouse.down();await p.mouse.move(dot.x-65,dot.y+60,{steps:9});await p.mouse.up()
    await wait(o=>o.zooms[0][2]<z[2]-.02&&o.zooms[0][3]>z[3]+.02)
    await p.keyboard.press('Control+z');await wait(o=>o.zooms[0][2]===z[2])
    await p.keyboard.press('Control+z');await wait(o=>!o.zooms.length)
    await p.keyboard.press('Control+Shift+z');await wait(o=>o.zooms.length===1)
    await click('[data-zoom="0"]');await click('#setFocus')
    await p.setViewportSize({width:1080,height:700})
    await p.waitForTimeout(400)
    const small=await p.locator('#focusFrame').boundingBox()
    await p.mouse.click(small.x+small.width*.2,small.y+small.height*.88)
    await wait(o=>o.zooms.length===1&&Math.abs(o.zooms[0][2]-.2)<.004)
    await p.waitForSelector('#focusPin')
    await click('#play');assert.ok(await p.locator('#focusPin').isHidden())
    await click('#play')
    await p.reload();await click('.projectBody');await ready()
    assert.equal(await p.locator('[data-zoom]').count(),1)
    await click('[data-zoom="0"]');await p.waitForSelector('#focusPin')
    await click('#deleteZoom');await wait(o=>!o.zooms.length)
    await p.locator('#canvas').click({modifiers:['Shift']})
    await wait(o=>o.zooms.length===1&&o.zooms[0][5]==='manual')
},{setup:dir=>testProject(dir)})
