import {testPage,testProject} from './test-page.mjs'
import {ff,run,render,validate} from '../media.mjs'
import {defaults} from '../web/engine.mjs'
import {editDuration,soundPlan,withAudio} from '../web/mixer.mjs'
import {trimAudio,splitTracks} from '../web/audio-tracks.mjs'
import {audioBlocks} from '../audio.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
const native=process.env.VEGA_NATIVE_TEST==='1'
await testPage(native?'tracks-native':'tracks-node',native?49851:49852,async({page:p,fixture:{folder,m},snap,click,hidden,ready,close})=>{
    const read=()=>JSON.parse(fs.readFileSync(path.join(folder,'edit.json')))
    const wait=async pred=>{for(let i=0;i<100;i++){try{if(pred(read()))return}catch{}await p.waitForTimeout(65)}throw Error('Edit was not saved. '+(await p.locator('#notice').textContent()))}
    await click('.projectBody');await ready()
    await p.keyboard.press('Shift+/');await p.waitForSelector('#keyFind')
    await p.fill('#keyFind','split');assert.equal(await p.locator('#keyList .line').count(),2);await close()
    await p.keyboard.press('Shift+ArrowRight')
    await p.keyboard.press('Control+b');await wait(o=>o.cuts.length===2)
    await p.keyboard.press('Control+z');await wait(o=>o.cuts.length===1)
    await p.keyboard.press('Control+Shift+z');await wait(o=>o.cuts.length===2)
    await p.keyboard.press('Home')
    const file=path.join(folder,'My Track.mp3')
    await p.setInputFiles('#audioPick',file)
    await p.waitForSelector('.audioPiece.chosen',{timeout:20000})
    await hidden();await wait(o=>o.audioClips?.length===1)
    const first=read(),c=first.audioClips[0]
    assert.ok(Math.abs(c.duration-8)<.01)
    assert.ok(c.peaks.length>=700&&Math.max(...c.peaks)>230)
    assert.equal(c.name,'My Track.mp3')
    assert.ok(Math.abs(editDuration(first)-8)<.01)
    assert.ok(fs.existsSync(path.join(folder,'music-'+c.id+'.wav')))
    const target=await p.locator('#videoSpan').boundingBox(),all=await p.locator('#tracks').boundingBox()
    assert.ok(Math.abs(target.width/all.width-.75)<.003)
    await snap('tracks-imported')
    await p.keyboard.press('End')
    assert.ok((await p.locator('#now').innerText()).includes('00:08'))
    await p.keyboard.press('ArrowLeft');await p.keyboard.press('Home')
    await p.keyboard.press('Shift+ArrowRight');await p.keyboard.press('Control+b');await wait(o=>o.audioClips.length===2)
    assert.equal(read().audioClips[1].offset,5)
    await p.keyboard.press('Backspace');await wait(o=>o.audioClips.length===1)
    assert.equal(read().cuts.length,2)
    await p.keyboard.press('Control+z');await wait(o=>o.audioClips.length===2)
    await p.keyboard.press('Control+z');await wait(o=>o.audioClips.length===1)
    await click('.audioPiece');await click('#fitTrack');await wait(o=>o.audioClips[0].length===6)
    await p.keyboard.press('Control+d');await wait(o=>o.audioClips.length===2)
    await p.keyboard.press('Delete');await wait(o=>o.audioClips.length===1)
    await click('.audioPiece');await click('#trackFull');await wait(o=>o.audioClips[0].length>7.99)
    await p.keyboard.press('Home');await p.keyboard.press('Shift+ArrowRight')
    await p.keyboard.press('Space');await p.waitForTimeout(1600)
    const elapsed=await p.locator('#now').innerText()
    assert.ok(parseFloat(elapsed.split(':')[1])>6,'Playback stopped at '+elapsed)
    await p.keyboard.press('Space');await p.keyboard.press('Home')
    await click('#newMusic');await click('[data-asset=scoop]');await hidden()
    await wait(o=>o.music==='scoop'&&o.audioClips.length===2)
    await snap('tracks-stacked')
    await p.keyboard.press('v');await wait(o=>o.audioClips[1].muted)
    await p.keyboard.press('Control+z');await wait(o=>!o.audioClips[1].muted)
    await p.reload();await click('.projectBody');await ready()
    await p.waitForSelector('.audioPiece');assert.equal(await p.locator('.audioPiece').count(),2)
    const ranges=await p.evaluate(()=>[document.querySelector('#timeline .tools').scrollWidth,document.querySelector('#timeline .tools').clientWidth])
    assert.ok(ranges[0]<=ranges[1]+1,'Toolbar clipped '+ranges)
    await p.setViewportSize({width:1080,height:700});await snap('tracks-compact')
    const part=trimAudio(c,'start',1)
    assert.ok(Math.abs(part.offset-1)<.001&&Math.abs(part.length-7)<.001)
    const cut=splitTracks(first,2)
    assert.equal(cut.audioClips[1].offset,2)
    const wrong=withAudio(first,[{...c,id:'../test'}]);assert.throws(()=>validate(m,wrong))
    assert.deepEqual(Buffer.concat([...audioBlocks(soundPlan(m,first),8,folder)]),Buffer.concat([...audioBlocks(soundPlan(m,cut),8,folder)]))
    const spec={...first,pad:0,radius:0,volume:0,show:false,zooms:[]}
    const out=path.join(folder,'long-audio.mp4')
    await render(folder,spec,out,720,30)
    const probe=JSON.parse(await run('ffprobe',['-v','error','-show_entries','stream=codec_type,duration,nb_frames','-of','json',out],folder))
    assert.equal(probe.streams.length,2)
    for(const s of probe.streams)assert.ok(Math.abs(+s.duration-8)<.04,JSON.stringify(s))
    const levels=await run('ffmpeg',['-v','error','-ss','7','-i',out,'-vn','-af','astats=metadata=1,ametadata=print:key=lavfi.astats.Overall.Peak_level:file=-','-f','null','-'],folder)
    assert.match(levels,/Peak_level=-?\d/)
    const black=await run('ffmpeg',['-v','error','-ss','7','-i',out,'-vf','signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-','-frames:v','1','-f','null','-'],folder)
    assert.match(black,/YAVG=16/)
    console.log('Track persisted. Tail video black and audio present at 7s. Output',probe.streams)
},{setup:async dir=>{
    const fixture=testProject(dir),{folder,m}=fixture
    const o=defaults(m);o.cuts=[[0,6]]
    fs.writeFileSync(path.join(folder,'edit.json'),JSON.stringify(o))
    await ff(['-f','lavfi','-i','sine=frequency=515:duration=8:sample_rate=44100','-c:a','libmp3lame','My Track.mp3'],folder)
    return fixture
}})
