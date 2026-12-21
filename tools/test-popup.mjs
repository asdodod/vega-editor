import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {testProject,testPage} from './test-page.mjs'
import {defaults,edit} from '../web/engine.mjs'
import {cueAt,cues,subtitles,captionPreset} from '../web/transcript.mjs'
import {correctLine} from '../web/editing.mjs'
import {metadata,render,run} from '../media.mjs'
import {quickEdit} from '../web/chat.mjs'
assert.equal(quickEdit('добавь Pop-up субтитры'),'popup')
assert.equal(quickEdit('Сделай как в Screen Studio'),'screen')
assert.equal(quickEdit('Remove popup captions'),'')
assert.equal(quickEdit('Add Pop-up captions and a song'),'')
const fixturePath='tools/check/spoken-test'
const m=metadata(fixturePath)
const o={...edit(m,'short','popup'),cuts:[[6.5,8.6],[10.4,13.31]],captionWords:9}
assert.equal(o.captionStyle,'popup')
const lines=cues(m,o)
assert.equal(lines.length,9)
for(const [i,c] of lines.entries()){
    assert.equal(c.words.length,1)
    assert.equal(cueAt(m,o,(c.start+c.end)/2).text,c.text)
    if(i)assert.ok(lines[i-1].end<=c.start)
}
assert.equal(cueAt(m,o,2.16),null)
assert.equal(cueAt(m,o,lines[1].start).text,'выберем')
assert.equal(subtitles(m,o).split('-->').length,10)
const fix=correctLine(m,o,lines[0],'Очень хорошо')
const fix2=correctLine(m,fix,cues(m,fix)[1],'быстро')
assert.deepEqual(cues(m,fix2).slice(0,2).map(l=>l.text),['Очень','быстро'])
assert.ok(cues(m,captionPreset(o,'clean')).length<9)
const setup=dir=>{
    const x=testProject(dir,fixturePath,'Pop-up test')
    fs.writeFileSync(x.folder+'/edit.json',JSON.stringify({...defaults(x.m),cuts:o.cuts,captionWords:7,captionColor:'#ffff00',captionStyle:'pulse'}))
    return x
}
await testPage('popup',48676,async({page:p,dir,fixture,click,snap,close,ready,hidden})=>{
    const read=()=>JSON.parse(fs.readFileSync(fixture.folder+'/edit.json'))
    await click('.projectBody');await ready()
    let calls=0
    p.on('request',r=>{if(['/codex','/chat'].includes(new URL(r.url()).pathname))calls++})
    await click('#openChat')
    await p.fill('#chatInput','добавь Pop-up субтитры')
    assert.ok((await p.innerText('#chatCost')).includes('0 requests'))
    await click('#sendChat');await p.waitForSelector('#chatUndo')
    assert.ok((await p.innerText('#dialog')).includes('One word appears'))
    assert.equal(calls,0)
    await click('#chatUndo');await close()
    await click('#workText');await click('#popCaption')
    await p.waitForSelector('#popCaption[aria-pressed=true]')
    assert.equal(await p.locator('.phrase').count(),9)
    await click('#line1')
    await snap('popup-captions')
    await close()
    await click('#tab-shorts');await click('[data-preset=popup]');await p.waitForSelector('#cutStatus[hidden]',{state:'attached'})
    assert.ok(await p.isChecked('#sampleCaptions'))
    await click('#keepTiming')
    await p.fill('#cutScrub','1.4')
    await snap('popup-preview')
    await Promise.all([p.waitForResponse(r=>r.url().endsWith('/save')),click('#commitCut')]);await hidden()
    assert.equal(read().short.id,'popup');assert.equal(read().captionStyle,'popup')
    assert.deepEqual(read().cuts,o.cuts)
    await p.keyboard.press('Alt+ArrowLeft');await p.waitForSelector('.projectBody')
    await click('.projectBody');await ready()
    await click('#workText')
    assert.equal(await p.locator('.phrase').count(),9)
    assert.equal(await p.locator('#popCaption').getAttribute('aria-pressed'),'true')
    const out=path.resolve(dir,'Exports','popup.mp4')
    await render(fixture.folder,read(),out,720,30)
    await run('ffmpeg',['-loglevel','error','-y','-ss',1.4,'-i',out,'-frames:v',1,'-vf','scale=351:624','tools/check/popup-frame.png'])
    console.log('9 distinct words. Saved, reopened, exported',out)
},{setup,before:async p=>p.emulateMedia({colorScheme:'dark'})})
