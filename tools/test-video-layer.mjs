import {testPage,testProject} from './test-page.mjs'
import {read,ff} from '../media.mjs'
import assert from 'node:assert/strict'
import path from 'node:path'
const native=process.env.VEGA_NATIVE_TEST==='1'
await testPage('video-layer-'+(native?'native':'js'),native?49870:49871,async({page:p,click,snap,ready,close,fixture:{folder,m}})=>{
    const edit=()=>read(folder,'edit')
    const wait=async pred=>{
        for(let i=0;i<120;i++){if(pred(edit()))return;await p.waitForTimeout(50)}
        throw Error('Effect not saved '+(await p.locator('#notice').innerText()))
    }
    await p.route('**/connection',r=>r.fulfill({json:{ok:false,detail:'Local test'}}))
    const file=path.join(folder,'sample.mp4')
    await ff(['-f','lavfi','-i','testsrc2=s=320x180:d=6:r=30','-c:v','libx264','-an','sample.mp4'],folder)
    await click('.projectBody');await ready();await click('#openChat')
    await p.setInputFiles('#chatVideoFile',file)
    await p.waitForSelector('#useAsWebcam')
    await snap('webcam-chat')
    await click('#useAsWebcam')
    await p.waitForSelector('#chatUndo')
    await wait(o=>o?.effects?.length===1)
    assert.equal(edit().videos.length,1)
    await snap('webcam-chat-done')
    await close()
    await click('[data-piece=effects]')
    await p.waitForSelector('#transformBox')
    await snap('webcam-edit')
    const dot=await p.locator('#transformBox [data-corner=nw]').boundingBox()
    await p.mouse.move(dot.x+7,dot.y+7);await p.mouse.down()
    await p.mouse.move(dot.x-37,dot.y-37,{steps:9});await p.mouse.up()
    await wait(o=>o.effects[0].size>29)
    await p.selectOption('#fxMask','rect')
    await p.fill('#fxName','Inset V2');await click('#saveFx');await click('#savePiece')
    await wait(o=>o.effects[0].nodes[0].shape==='rect')
    await click('#leavePiece')
    await click('.applyFx');await wait(o=>o.effects.length===2)
    await click('#deletePiece');await wait(o=>o.effects.length===1)
    await click('#projects');await click('.projectBody');await ready()
    await p.waitForSelector('[data-piece=effects]')
    await p.waitForTimeout(600)
    const reply=await p.evaluate(async id=>{
        const res=await fetch('/project',{method:'POST',headers:{'X-Vega':'1'},body:JSON.stringify({action:'duplicate',id})})
        return res.json()
    },m.id)
    assert.ok(!reply.error,reply.error)
    await click('#tab-media')
    await p.setInputFiles('#overlayPick',file)
    await p.waitForSelector('#fxMask')
    await wait(o=>o.effects.length===2&&o.videos.length===2)
    await p.setViewportSize({width:1024,height:670})
    await snap('video-small')
    const bar=await p.locator('header').evaluate(el=>[el.scrollWidth,el.clientWidth])
    assert.ok(bar[0]<=bar[1]+1,'Header overflow '+bar)
},{setup:dir=>testProject(dir)})
