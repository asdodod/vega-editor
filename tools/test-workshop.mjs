import fs from 'node:fs'
import assert from 'node:assert/strict'
import {testProject,testPage} from './test-page.mjs'
import {correctLine,trimTime} from '../web/editing.mjs'
import {cues,parseSubs} from '../web/transcript.mjs'
const srt='1\n00:00:00,250 --> 00:00:02,500\nНачнём с короткой записи.\n\n2\n00:00:03,500 --> 00:00:05,900\nА теперь отредактируем звук.\n'
const m={words:parseSubs(srt,7)},o={cuts:[[0,7]]},first=cues(m,o)[0]
for(const edit of ['Добавим начало.','Начнём сегодня с короткой записи.','Сейчас Начнём с короткой записи.','Начнём с записи.']){
    assert.equal(cues(m,correctLine(m,o,first,edit))[0].text,edit)
}
assert.deepEqual(trimTime({cuts:[[0,2],[5,11]]},1.5,4).cuts,[[0,1.5],[7,11]])
const setup=dir=>{
    const p=testProject(dir,'tools/check/sound-test/library/demo','Audio test')
    fs.writeFileSync(p.folder+'/meta.json',JSON.stringify({...p.m,sound:true}))
    return p
}
await testPage('workshop',48657,async({page:p,dir,fixture,click,snap,close,ready,hidden})=>{
    const read=()=>JSON.parse(fs.readFileSync(fixture.folder+'/edit.json'))
    const loaded=()=>p.waitForSelector('#workFrame')
    await click('.projectBody');await ready()
    await click('#workText');await loaded()
    await p.setInputFiles('#subFile',{name:'Test.srt',mimeType:'text/plain',buffer:Buffer.from(srt)})
    await p.fill('#fix0','Начнём с тестовой записи.');await p.press('#fix0','Enter')
    await p.click('.customSubs summary');await p.selectOption('#capStyle','pulse')
    await snap('work-captions')
    await click('[data-work=chapters]');await p.fill('#chapterName','Sound check');await click('#addChapter')
    await click('#saveChapters');await p.waitForSelector('#workFolder')
    await click('[data-work=text]');await click('#saveSubs');await p.waitForSelector('#workFolder')
    const subs=fs.readdirSync(dir+'/Exports').find(f=>f.endsWith('.srt'))
    assert.ok(fs.readFileSync(dir+'/Exports/'+subs,'utf8').includes('тестовой'))
    await click('[data-work=sources]');await p.setInputFiles('#sourceFile','tools/check/projects-empty.png')
    await p.fill('#sourceLabel','Vega');await p.fill('#sourceNote','Projects window')
    await click('#showSource')
    await p.waitForFunction(()=>document.getElementById('sceneImage').naturalWidth>0)
    const img=await p.locator('#sceneImage').boundingBox()
    await p.mouse.move(img.x+img.width*.30,img.y+img.height*.42)
    await p.mouse.down();await p.mouse.move(img.x+img.width*.70,img.y+img.height*.51,{steps:8});await p.mouse.up()
    await snap('work-source')
    await click('#commitScene');await click('[data-work=versions]');await click('#saveVersion')
    await p.waitForSelector('#loadVersion0')
    await click('[data-work=scenes]');await click('#addScene')
    await p.fill('#sceneText','Keep the moment');await p.fill('#sceneStart','5')
    await click('#commitScene');await snap('work-scenes')
    assert.ok(read().scenes.some(s=>s.kind==='source'&&s.mark.length===4));assert.ok(read().scenes.some(s=>s.kind==='title'))
    await click('[data-work=versions]');await click('#loadVersion0');await p.waitForSelector('#loadVersion1')
    await close()
    await click('#stock');await click('[data-kind=music]');await click('[data-asset=scoop]');await hidden()
    await click('#newSound');await click('[data-asset=bubble]');await hidden()
    await click('#play');await p.waitForTimeout(700)
    assert.ok(await p.locator('video').evaluate(v=>!v.paused));await click('#play')
    await snap('work-sound')
    await p.reload();await click('.projectBody');await ready()
    const stored=read()
    assert.equal(stored.music,'scoop');assert.equal(stored.sounds.length,1)
    assert.equal(stored.scenes.length,1);assert.equal(stored.sources[0].note,'Projects window')
    assert.equal(stored.chapters.length,1)
    await click('#workScenes');await click('[data-item="0"]')
    await p.waitForSelector('#sceneMark:visible')
    await p.setViewportSize({width:1000,height:690});await snap('work-small')
    await close()
    await click('#workText');await click('#trimLine1');await p.waitForTimeout(350);assert.equal(read().cuts.length,2)
    await close()
    await click('#undoTrack');await p.waitForTimeout(260);assert.equal(read().cuts.length,1)
},{setup})

