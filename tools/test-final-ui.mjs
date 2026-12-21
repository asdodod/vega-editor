import {testPage,testProject} from './test-page.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {critique} from '../critic.mjs'
import {defaults} from '../web/engine.mjs'
process.env.VEGA_NATIVE_TEST='1'
await testPage('final-ui',48673,async({page:p,click,ready,snap,close,hidden,fixture})=>{
    await p.emulateMedia({colorScheme:'dark'})
    await p.route('**/sources',r=>r.fulfill({json:{displays:[{i:0,primary:true,name:'Test display',w:1920,h:1080}]}}))
    await click('#startVideo');await p.waitForSelector('#recfps')
    await snap('record-dark')
    await click('#recfps')
    await snap('record-options',400)
    await p.keyboard.press('Escape')
    if(await p.locator('dialog').isVisible())await close()
    await click('.moreProject');await snap('menu-delete',400);await click('#deleteOne')
    await click('#keepProject');await hidden()
    assert.ok(fs.existsSync(fixture.folder))
    await click('.projectBody');await ready()
    await p.route('**/models',r=>r.fulfill({json:{models:[{id:'gpt-6.3-astra',name:'GPT-6.3 Astra',images:true,recommended:true,efforts:[{id:'low',name:'Low'}]}]}}))
    await snap('final-dock')
    await click('#assess')
    await snap('assess-video')
    let input
    const localReport=await critique(fixture.folder,fixture.m,defaults(fixture.m),{frames:true},{},async(kind,evidence,params)=>{
        assert.equal(kind,'critic');assert.ok(evidence.frames.length>=8);assert.ok(params.images)
        return {scores:{hook:7,pace:7,clarity:8,legibility:7,ending:6},summary:'Test report',strength:'Fixture',priority:'Fixture',findings:[{start:1,end:2,action:'review',observation:'Fixture',hypothesis:'Fixture',change:'Fixture',x:.5,y:.5,scale:1}]}
    })
    await p.route('**/critique',r=>{input=JSON.parse(r.request().postData());return r.fulfill({json:{job:'fixture'}})})
    await p.route('**/status',r=>r.fulfill({json:{done:true,value:localReport}}))
    await click('#runWatch');await p.waitForSelector('#finishReview')
    assert.equal(input.model,'gpt-6.3-astra')
    assert.ok(input.frames&&!input.speech&&!input.creator)
    await click('#inspect0');await click('#allNotes');await click('#finishReview');await hidden()
    await click('#projects');await click('.moreProject');await click('#deleteOne')
    await snap('delete-confirm',400)
    await click('#deleteProject');await p.waitForSelector('#newSlate')
    assert.ok(!fs.existsSync(fixture.folder))
    assert.ok(fs.existsSync('tools/check/sound-test/library/demo/source.mp4'))
    console.log('Recycle Bin, dark recording options and local video review passed without model calls')
},{setup:dir=>testProject(dir,'tools/check/sound-test/library/demo','Test recording')})

