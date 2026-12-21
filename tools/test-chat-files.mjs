import fs from 'node:fs'
import assert from 'node:assert/strict'
import {chat} from '../assistant.mjs'
import {testPage,testProject} from './test-page.mjs'
process.env.VEGA_NATIVE_TEST='1'
await testPage('chat-files',48781,async({page:p,click,ready,fixture:{folder,m},snap})=>{
    let calls=0,result
    await p.route('**/connection',r=>r.fulfill({json:{ok:false,detail:'Test'}}))
    await p.route('**/chat',async r=>{
        calls++
        const data=r.request().postDataJSON()
        result=await chat(folder,m,data.edit,{...data,frames:false},{},async(_,context)=>{
            assert.equal(context.attachedAudio[0].name,'Song.wav')
            assert.ok(context.attachedAudio[0].levels.some(v=>v>0))
            assert.equal(context.attachedFiles[0].text,'Cut at 3')
            assert.equal(context.attachedFiles[1].text,undefined)
            return {reply:'Used the attached track.',operations:[{action:'music',text:'attachment:1',start:1,end:3,value:14}]}
        })
        await r.fulfill({json:{job:'files-test'}})
    })
    await p.route('**/status',async r=>r.request().postDataJSON().job==='files-test'?
        r.fulfill({json:{done:true,value:result}}):r.continue())
    await click('.projectBody');await ready();await click('#openChat')
    assert.equal(await p.locator('.composer input[type=file]').count(),1)
    assert.equal(await p.locator('#chatFiles').getAttribute('accept'),null)
    const song={name:'Song.wav',mimeType:'audio/wav',buffer:fs.readFileSync('web/sound/groove.wav')}
    const choose=p.waitForEvent('filechooser')
    await click('#attachFiles')
    await (await choose).setFiles(song)
    await p.waitForSelector('#insertAudio')
    assert.match(await p.innerText('#chatCost'),/0 requests/)
    await click('#sendChat');await p.waitForSelector('#chatUndo')
    assert.equal(calls,0)
    assert.match(await p.innerText('#conversation'),/Song.wav/)
    await click('#chatUndo');await p.waitForSelector('#chatUndo',{state:'detached'})
    await p.setInputFiles('#chatFiles',[song,{name:'timestamps.srt',mimeType:'text/plain',buffer:Buffer.from('Cut at 3')},
        {name:'unknown.bin',mimeType:'application/octet-stream',buffer:Buffer.from([0,128,255])}])
    await p.waitForSelector('#fileTray div:nth-child(3)')
    await p.fill('#chatInput','Use this track at 14% from 1 s to 3 s')
    await p.setViewportSize({width:1000,height:690})
    await snap('files-compact')
    await click('#sendChat')
    await p.waitForSelector('#chatUndo')
    assert.equal(calls,1)
    const track=result.edit.audioClips.at(-1)
    assert.deepEqual([track.name,track.at,track.length,track.volume],['Song.wav',1,2,14])
    assert.ok(track.peaks.some(v=>v>0))
},{setup:dir=>testProject(dir,'tools/check/sound-test/library/demo','Audio attachments')})
