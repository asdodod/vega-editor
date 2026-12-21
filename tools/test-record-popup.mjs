import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {testPage} from './test-page.mjs'
import {cues} from '../web/transcript.mjs'

// Replay only the recording boundary. Use the actual offline speech recognizer,
// persist, leave the editor and reopen just as a user would.
function setup(dir){
    const src='tools/check/spoken-test'
    const id=randomUUID(),folder=path.resolve(dir,'library',id)
    fs.mkdirSync(folder,{recursive:true})
    for(const f of ['source.mp4','thumb.jpg','cards.jpg'])
        fs.copyFileSync(path.join(src,f),path.join(folder,f))
    const m={...JSON.parse(fs.readFileSync(path.join(src,'meta.json'))),id,name:'Record → Pop-up',recorded:true}
    fs.writeFileSync(path.join(folder,'meta.json'),JSON.stringify(m))
    return {m,folder}
}
await testPage('record-popup',48679,async({page:p,fixture:{folder,m},click,hidden,ready,close})=>{
    let request,requests=0,transcriptions=0
    await p.route('**/sources',r=>r.fulfill({json:{displays:[{i:0,primary:true,w:960,h:540}]}}))
    await p.route('**/record',r=>{
        request=r.request().postDataJSON()
        return r.fulfill({json:{job:'popup-replay'}})
    })
    await p.route('**/status',r=>r.request().postDataJSON().job==='popup-replay'
        ?r.fulfill({json:{value:m,done:true}}):r.continue())
    await p.route(/\/(codex|chat)$/,r=>{requests++;return r.abort()})
    p.on('request',r=>{if(r.url().endsWith('/analyze')&&r.postDataJSON().speech)transcriptions++})
    await click('#startVideo')
    await p.selectOption('#after','popup')
    const saved=p.waitForResponse(r=>r.url().endsWith('/save')&&r.request().postData().includes('"captionStyle":"popup"'))
    await click('#go');await ready()
    await saved
    await hidden()
    assert.equal(request.after,'popup')
    assert.equal(transcriptions,1)
    const read=file=>JSON.parse(fs.readFileSync(path.join(folder,file)))
    const edit=read('edit.json'),speech=read('speech.json')
    assert.equal(edit.captionStyle,'popup')
    assert.ok(edit.captions)
    assert.equal(edit.ratio,'source')
    assert.deepEqual(edit.cuts,[[0,m.duration]])
    const lines=cues({...m,...speech},edit)
    assert.ok(lines.length>5)
    assert.ok(lines.every((line,i)=>line.words.length===1&&(!i||lines[i-1].end<=line.start)))
    await click('#projects');await p.waitForSelector('.projectBody')
    await click('.projectBody');await ready()
    await click('#workText')
    await p.waitForSelector('#popCaption[aria-pressed=true]')
    assert.equal(await p.locator('.phrase').count(),lines.length)
    assert.equal(requests,0)
    await close()
    console.log('Full source,',lines.length,'timed captions, reopened with zero Codex calls.')
},{setup,timeout:90000,before:p=>p.addInitScript(()=>localStorage.vega=JSON.stringify({auto:true,export:false,profile:'journal',ai:true,language:'ru'}))})
