import assert from 'node:assert/strict'
import fs from 'node:fs'
import {testProject,testPage} from './test-page.mjs'
import {correction} from '../web/review.mjs'
const f={start:1,end:2,action:'focus',x:.7,y:.6,scale:1.52,observation:'Test data · 77% → 67%',hypothesis:'The control may be hard to see.',change:'Try a subtle zoom to the control and compare the next cut.'}
const o={cuts:[[0,1],[3,10]],zooms:[],scenes:[]}
const m={sound:true,duration:10,words:[],marks:[],clicks:[],motion:[],audio:Array(40).fill(0)}
assert.ok(!correction(m,o,f,false).edit)
assert.deepEqual(correction(m,o,f,true).edit.zooms[0],[3,4,.7,.6,1.52,'manual'])
const trim={...f,action:'trim'}
assert.deepEqual(correction(m,o,trim,true).edit.cuts,[[0,1],[4,10]])
assert.ok(!correction({...m,words:[[3.5,4,'Speech']]},o,trim,true).edit)
assert.ok(!correction({...m,marks:[3.5]},o,trim,true).edit)
assert.ok(!correction(m,o,{...trim,start:.8},true).edit)
const csv=seconds=>({name:'Test.csv',mimeType:'text/csv',buffer:Buffer.from('Video time (seconds),Audience retention (%)\n0,100\n1,77\n2,67\n4,66\n5,65\n'+seconds+',62')})
await testPage('review',48659,async({page:p,click,snap,fixture,ready,close,hidden})=>{
    const analyze=async seconds=>{
        await click('#channel');await p.setInputFiles('#csv',csv(seconds));await click('#askReview')
    }
    await analyze(7);await p.waitForSelector('#runReview')
    assert.equal(await p.locator('#sameEdit').count(),0)
    await click(".extras summary");await p.waitForSelector('.modelPrefs small:has-text("Default effort")')
    await click('[data-pick=model]');await click('[data-key="gpt-6.3-astra"]')
    await click('[data-pick=effort]');await click('[data-key="low"]')
    await p.fill('#analysisSubject','Тестовый график. Какие моменты нужно проверить?')
    await click('#runReview');await p.waitForSelector('#finishReview',{timeout:130000})
    await snap('retention-notes')
    console.log(await p.locator('.reviewSummary').textContent())
    assert.equal(await p.locator('[id^=inspect]').count(),0)
    await click('#finishReview');await click('.projectBody');await ready()
    await analyze(32)
    assert.equal(await p.isDisabled('#sameEdit'),true)
    await close()
    await click('#channel');await click('#chartReview')
    await p.setInputFiles('#pickChart','tools/check/curve.png')
    await p.waitForSelector('#chartThumb:visible')
    assert.equal(await p.locator('#chartLength').isVisible(),false)
    await snap('chart-review');await close()
    await analyze(7);await p.check('#sameEdit')
    await click('.extras summary');await p.check('#reviewFrames')
    let body
    await p.route('**/review',async route=>{
        body=JSON.parse(route.request().postData());await route.fulfill({json:{job:'controlled-test'}})
    })
    await p.route('**/status',async route=>{
        if(JSON.parse(route.request().postData()).job==='controlled-test')await route.fulfill({json:{done:true,value:{summary:'Test suggestion',matched:true,findings:[f]}}})
        else await route.continue()
    })
    await click('#runReview');await click('#inspect0')
    assert.ok(body.matched&&body.frames&&!body.speech&&!body.creator)
    await click('#originalView');await click('#newView')
    await snap('focus-change')
    await click('#applyFinding');await hidden();await p.waitForTimeout(550)
    const read=()=>JSON.parse(fs.readFileSync(fixture.folder+'/edit.json'))
    assert.equal(read().zooms[0][4],1.52);assert.ok(fs.readdirSync(fixture.folder).some(f=>f.startsWith('v-')))
    await click('#undo');await p.waitForTimeout(350);assert.equal(read().zooms.length,0)
    console.log('Live Astra on example CSV, controlled focus suggestion, snapshot & undo passed')
},{setup:dir=>testProject(dir,'tools/check/sound-test/library/demo','Cut check')})

