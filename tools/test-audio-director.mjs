import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {testPage,testProject} from './test-page.mjs'
import {chat} from '../assistant.mjs'
import {defaults,lengthOf} from '../web/engine.mjs'
import {syncVoice,cues} from '../web/transcript.mjs'
import {soundPlan,newAudio,withAudio} from '../web/mixer.mjs'
import {findAsset,catalogue} from '../web/assets.mjs'
import {audioBlocks} from '../audio.mjs'
import {render,run} from '../media.mjs'
process.env.VEGA_NATIVE_TEST='1'
function setup(dir){
    const f=testProject(dir,'tools/check/sound-test/library/demo','Audio lab')
    const fx=catalogue.find(c=>c.type==='sound'&&c.duration>1&&c.duration<3)
    const edit=withAudio({...defaults(f.m),sounds:[{id:fx.id,volume:60,start:1}]},
        [{...newAudio(findAsset('groove'),0,14),length:7,loop:true}])
    fs.writeFileSync(path.join(f.folder,'edit.json'),JSON.stringify(edit))
    return {...f,fx}
}
await testPage('audio-director',48783,async({page:p,click,ready,fixture:{m,folder,fx},close,snap,dir})=>{
    const read=()=>JSON.parse(fs.readFileSync(path.join(folder,'edit.json')))
    await p.route('**/connection',r=>r.fulfill({json:{signedIn:false}}))
    await p.route('**/chat',r=>r.request().postDataJSON().localAudio?r.continue():r.abort())
    await click('.projectBody');await ready()
    const fxButton='.audioPiece[data-kind=sound]'
    await click(fxButton)
    await snap('audio-trim')
    for(const [edge,dx] of [['end',-30],['start',20]]){
        const handle=p.locator(fxButton+' [data-edge='+edge+']')
        await handle.scrollIntoViewIfNeeded()
        const rect=await handle.boundingBox(),x=rect.x+rect.width/2,y=rect.y+15
        await p.mouse.move(x,y);await p.mouse.down()
        await p.mouse.move(x+dx,y,{steps:6});await p.mouse.up()
        await p.waitForTimeout(350)
    }
    const sound=read().sounds[0]
    assert.ok(sound.length<fx.duration-.1&&sound.offset>.04,JSON.stringify(sound))
    const plan=soundPlan(m,{...read(),audioClips:[]})
    const trimmed=plan.cues[0]
    assert.equal(trimmed.offset,sound.offset)
    const raw=[...audioBlocks(plan,7,folder)]
    assert.ok(raw.length)
    await click('#openChat')
    await p.setInputFiles('#chatFiles',path.resolve('tools/check/spoken-test/voice3.wav'))
    await p.fill('#chatInput','add this voice line and pop out captions like in shorts')
    assert.match(await p.innerText('#chatCost'),/0 requests/)
    await click('#sendChat')
    await p.waitForSelector('#chatUndo')
    await close()
    const spoken=read()
    assert.equal(spoken.captionStyle,'popup')
    assert.equal(spoken.audioClips.length,2)
    assert.equal(spoken.audioClips[0].volume,14)
    assert.ok(cues(m,spoken).length>=3)
    const moved=syncVoice({...spoken,audioClips:spoken.audioClips.map((c,i)=>i?{...c,at:2}:c)})
    assert.ok(Math.abs(cues(m,moved)[0].start-cues(m,spoken)[0].start-2)<.01)
    await click('#workText')
    await p.waitForSelector('#autoVoice')
    await snap('auto-voice')
    await close()
    await click('.audioPiece[data-kind=music][data-audio="0"]')
    await click('#clipBeat')
    await p.waitForSelector('#dialog',{state:'hidden'})
    await p.waitForTimeout(500)
    const sync=read()
    assert.ok(sync.cuts.length>1&&sync.zooms.length>0)
    assert.equal(sync.audioClips[0].bpm,90)
    assert.deepEqual(cues(m,sync).map(c=>c.text),cues(m,spoken).map(c=>c.text))
    assert.ok(Math.abs(lengthOf(sync.cuts)-7)<.01)
    assert.deepEqual(sync.sounds,spoken.sounds)
    await snap('beat-timeline')
    await chat(folder,m,spoken,{message:'Where is the beat?'},{},async(_,e)=>{
        assert.equal(e.rhythm.bpm,90)
        assert.ok(e.rhythm.beats.length>4)
        return {reply:'90 BPM',operations:[]}
    })
    const dest=path.resolve(dir,'Exports','mix.mp4')
    await render(folder,sync,dest,720,30)
    const probe=await run('ffprobe',['-v','error','-show_entries','stream=codec_name:format=duration','-of','json',dest])
    assert.ok(probe.includes('aac')&&Math.abs(JSON.parse(probe).format.duration-7)<.08)
    console.log('Verified trimmed effect, speech, moving captions, 90 BPM, timing, MP4 and beat evidence.',sync.cuts.length,cues(m,sync).length)
},{setup,timeout:30000})
