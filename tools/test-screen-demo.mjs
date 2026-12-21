import {testPage,testProject} from './test-page.mjs'
import {screenDemo} from '../web/engine.mjs'
import {geometry,pointerAt} from '../web/motion.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const source=process.argv[2]||'tools/check/pointer-proof-8At4bL'
const native=process.env.VEGA_NATIVE_TEST==='1'
let payload,codex=0
await testPage('screen-demo-'+(native?'rust':'js'),native?49857:49858,async({page:p,fixture:{m,folder},click,snap,ready,hidden})=>{
    const read=()=>JSON.parse(fs.readFileSync(path.join(folder,'edit.json')))
    const wait=async pred=>{
        for(let i=0;i<120;i++){
            try{if(pred(read()))return}catch{}
            await p.waitForTimeout(40)
        }
        throw Error('Edit was not saved. '+await p.locator('#notice').textContent())
    }
    // Replay a capture from the test window. Avoid starting a real desktop or audio capture.
    await p.route('**/sources',r=>r.fulfill({json:{displays:[{i:0,primary:true,w:1920,h:1080}]}}))
    await p.route('**/codex',r=>{codex++;return r.abort()})
    await p.route('**/record',r=>{payload=r.request().postDataJSON();return r.fulfill({json:{job:'screen-replay'}})})
    await p.route('**/status',r=>r.fulfill({json:{value:m,done:true}}))
    await click('#startVideo')
    await p.waitForSelector('#after')
    assert.equal(await p.inputValue('#after'),'screen')
    assert.equal(await p.inputValue('#pointerCapture'),'editable')
    await p.selectOption('#after','speech')
    assert.equal(await p.locator('#autoRender').count(),0)
    await p.selectOption('#after','short')
    await p.selectOption('#recordTemplate','popup')
    await snap('screen-after-popup')
    await p.selectOption('#after','popup')
    assert.equal(await p.locator('#autoRender').count(),1)
    await p.selectOption('#pointerCapture','system')
    await p.selectOption('#after','raw')
    assert.equal(await p.inputValue('#pointerCapture'),'system')
    await p.selectOption('#pointerCapture','editable')
    await p.selectOption('#after','screen')
    await p.setViewportSize({width:1060,height:700})
    await snap('pointer-record')
    await click('#go')
    await p.waitForSelector('#rebuild',{timeout:10000})
    await ready();await hidden()
    assert.equal(payload.embedded,false)
    assert.equal(payload.after,'screen')
    assert.equal(codex,0)
    await wait(o=>o.show&&o.zooms.length===3)
    const o=read()
    assert.equal(o.title,'')
    assert.ok(!o.scenes?.length)
    assert.equal(o.cuts[0][1],m.duration)
    assert.equal(await p.locator('#zooms button').count(),3)
    assert.ok(await p.locator('#show').isChecked())
    await p.setViewportSize({width:1440,height:900})
    const t=m.clicks[0][0]+.85
    const bar=await p.locator('#ruler').boundingBox()
    await p.mouse.click(bar.x+bar.width*t/m.duration,bar.y+9)
    await p.waitForFunction(t=>Math.abs(document.querySelector('#video').currentTime-t)<.07&&!document.querySelector('#video').seeking,t)
    await snap('pointer-screen')
    // Compare the same paused frame with and without the editable cursor in the actual preview.
    await p.evaluate(()=>{
        const c=document.getElementById('canvas')
        window.__pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data
    })
    await click('#show');await wait(o=>!o.show)
    await p.waitForTimeout(120)
    const box=await p.evaluate(()=>{
        const c=document.getElementById('canvas')
        const frame=c.getContext('2d').getImageData(0,0,c.width,c.height).data
        let count=0,x0=c.width,x1=0,y0=c.height,y1=0
        for(let i=0;i<frame.length;i+=4){
            if(Math.abs(frame[i]-window.__pixels[i])<14)continue
            const x=i/4%c.width,y=Math.floor(i/4/c.width)
            x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);count++
        }
        return {count,x0,y0,x1,y1,w:c.width,h:c.height,time:document.getElementById('video').currentTime}
    })
    console.log('Preview changed pixels',box)
    assert.ok(box.count>70&&box.x1-box.x0<100&&box.y1-box.y0<100)
    const g=geometry(box.w,box.h,m,o,box.time),cur=pointerAt(m,box.time,o.smooth,o)
    assert.ok(Math.abs(box.x0-(g.xx+g.ww*cur.x))<10&&Math.abs(box.y0-(g.yy+g.hh*cur.y))<10)
    await click('#undo');await wait(o=>o.show)
    await click('#tab-auto');await click('#screenDemo');await p.waitForSelector('#show')
    await p.reload();await click('.projectBody');await ready()
    await click('#tab-cursor')
    assert.ok(await p.locator('#show').isChecked())
    assert.equal(await p.locator('#zooms button').count(),3)
    assert.equal(codex,0)
    assert.equal(screenDemo({...m,cursorEmbedded:true}).show,false)
    assert.equal(screenDemo({...m,track:[[0,.1,.2,0,1]],pointerSamples:0,clicks:[]}).show,false)
},{setup:dir=>testProject(dir,source,'Pointer test'),
    before:p=>p.addInitScript(()=>localStorage.vega=JSON.stringify({auto:true,profile:'journal',ai:true}))})
