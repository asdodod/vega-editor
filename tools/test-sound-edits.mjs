import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {testProject,testPage} from './test-page.mjs'
import {defaults} from '../web/engine.mjs'
import {newAudio,withAudio,soundPlan} from '../web/mixer.mjs'
import {findAsset} from '../web/assets.mjs'
import {effectInventory,soundCommand,applySoundCommand} from '../web/sound-edits.mjs'
import {chat,execute} from '../assistant.mjs'
import {render,run,validate} from '../media.mjs'
process.env.VEGA_NATIVE_TEST='1'
const direct='Delete the five teal clips and keep the blue music track.'
const setup=async dir=>{
    const f=testProject(dir,'tools/check/sound-test/library/demo','Sound edit')
    const {m,folder}=f
    m.clicks=[[.34,.26,.35]]
    fs.writeFileSync(path.join(folder,'meta.json'),JSON.stringify(m))
    const music={...newAudio(findAsset('groove'),0,21),length:6,duck:true,fadeOut:.7}
    const edit=withAudio({...defaults(m),cuts:[[0,2],[3,7]],volume:86,soundFx:true,
        layers:[{kind:'text',start:0,end:1,text:'Hi',x:.5,y:.4,color:'#ffffff',size:12}],
        sounds:['swish','rush','swipe','swipe','thump','snap'].map((id,i)=>({id,start:[.4,1.43,3.4,4.8,6.1,2.25][i],volume:35}))},[music])
    validate(m,edit)
    fs.writeFileSync(path.join(folder,'edit.json'),JSON.stringify(edit))
    const acts=text=>applySoundCommand(edit,soundCommand(text),text)
    assert.equal(effectInventory(edit)[4].start,5.1)
    assert.equal(effectInventory(edit)[5].start,null)
    for(const q of [direct,'удали 5 бирюзовых клипов и сохрани музыку','убери звуковые эффекты, музыку оставь']){
        const r=acts(q)
        assert.deepEqual(r.edit.sounds,[edit.sounds[5]])
        assert.equal(r.edit.soundFx,true)
        assert.deepEqual(r.edit.audioClips,edit.audioClips)
        assert.deepEqual(r.edit.layers,edit.layers)
        assert.equal(r.edit.volume,edit.volume)
        assert.equal(r.changes.length,5)
    }
    assert.equal(acts('remove four teal clips').edit,null)
    assert.equal(acts('remove quick swipe').edit,null)
    assert.deepEqual(acts('удали Cinematic impact').edit.sounds,edit.sounds.filter(c=>c.id!=='thump'))
    assert.deepEqual(acts('удали звук на 3,8 с').edit.sounds,edit.sounds.filter(c=>c.start!==4.8))
    assert.equal(acts('убери все Quick swipe').edit.sounds.length,4)
    assert.equal(acts('удали все звуки кроме музыки').edit.soundFx,false)
    assert.equal(acts('отключи звуки кликов').edit.sounds.length,6)
    for(const q of ['do not delete the sound effects','почему ты не можешь удалить звуковые эффекты?','keep all sound effects','удали все эффекты кроме щелчка','удали музыку','удали звук на 0:87','убери все звуковые эффекты кроме Cinematic impact']){
        assert.equal(soundCommand(q),null,q)
    }
    const offline=await chat(folder,m,edit,{message:direct,frames:true,vision:'timeline',speech:true},{},async()=>assert.fail('must be local'))
    assert.deepEqual(offline.edit,acts(direct).edit)
    const model=await chat(folder,m,edit,{message:'Remove both Quick swipe sound effects, keep music, and move Cinematic impact to 4.6 seconds at volume 17.',frames:false,web:false},{},async(kind,e)=>{
        assert.deepEqual(e.soundEffects.map(x=>x.name),['Soft pass','Deep whoosh','Quick swipe','Quick swipe','Cinematic impact'])
        assert.ok(e.clickSounds.enabled&&e.audioTracks.length===1)
        assert.equal(e.soundEffects[4].start,5.1)
        return {reply:'Changed the cues.',operations:[
            {action:'remove_sound',value:3},{action:'remove_sound',value:4},{action:'sound_volume',value:5,text:'17'},
            {action:'move_sound',value:5,start:4.6},{action:'music',text:'off'},{action:'clear_layers'},{action:'volume',value:0}]}
    })
    assert.deepEqual(model.edit.sounds.map(c=>c.id),['swish','rush','thump','snap'])
    assert.equal(model.edit.sounds[2].volume,17)
    assert.equal(model.edit.sounds[2].start,5.6)
    assert.deepEqual(model.edit.audioClips,edit.audioClips)
    assert.deepEqual(model.edit.layers,edit.layers)
    assert.equal(model.edit.volume,edit.volume)
    const remove=execute(m,edit,{operations:[{action:'clear_sounds'},{action:'click_sound',value:0}]})
    assert.deepEqual(remove.edit,acts('Remove all sound effects').edit)
    assert.equal(soundPlan(m,remove.edit).cues.length,0)
    assert.equal(soundPlan(m,remove.edit).tracks.length,1)
    const invalid=execute(m,edit,{operations:[{action:'remove_sound',value:6},{action:'remove_sound',value:0},{action:'sound_volume',value:1,text:''}]})
    assert.equal(invalid.edit,null)
    assert.equal(invalid.skipped.length,3)
    return {...f,edit}
}
await testPage('clear-sounds',48755,async({page:p,fixture:{folder,m,edit},click,ready,snap,close})=>{
    const read=()=>JSON.parse(fs.readFileSync(path.join(folder,'edit.json'),'utf8'))
    let requests=0
    for(const name of ['chat','codex','analyze'])await p.route('**/'+name,r=>{requests++;return r.abort()})
    await click('.projectBody');await ready()
    const clips=p.locator('button[data-kind="sound"]')
    const audio=p.locator('button[data-kind="music"]')
    const wait=async n=>{
        await p.waitForFunction(n=>document.querySelectorAll('button[data-kind="sound"]').length===n,n)
        for(let i=0;i<80;i++){
            if(read().sounds.length===n+1)break
            await p.waitForTimeout(50)
        }
        assert.equal(await clips.count(),n)
        assert.equal(await audio.count(),1)
        assert.equal(read().sounds.length,n+1)
        assert.deepEqual(read().audioClips,edit.audioClips)
    }
    await wait(5)
    await click('#tab-sound')
    await p.locator('#clearSounds').scrollIntoViewIfNeeded()
    await snap('clear-sounds-panel')
    await click('#clearSounds');await wait(0)
    assert.equal(read().soundFx,true)
    await click('#undo');await wait(5)
    await click('#openChat')
    await p.fill('#chatInput',direct)
    assert.match(await p.innerText('#chatCost'),/0 requests/)
    await click('#sendChat')
    await p.waitForSelector('#chatUndo');await wait(0)
    assert.match(await p.innerText('#conversation'),/Removed 5 sound effects/)
    await snap('clear-sounds-chat')
    await click('#chatUndo');await wait(5)
    await p.fill('#chatInput','Удали все звуковые эффекты, музыку оставь')
    await click('#sendChat');await wait(0)
    await close()
    assert.equal(requests,0)
    await p.reload();await click('.projectBody');await ready();await wait(0)
    const saved=read()
    assert.equal(saved.soundFx,false)
    const checks=[]
    for(const [tag,opt] of [['before',edit],['edited',saved],['music-only',{...edit,soundFx:false,sounds:[]}]]){
        const file=path.join(folder,tag+'.mp4')
        await render(folder,{...opt,layers:[],cuts:[[0,1.95]]},file,720,30)
        checks.push(await run('ffmpeg',['-v','error','-i',file,'-map','0:a:0','-vn','-f','hash','-hash','sha256','pipe:1']))
    }
    assert.equal(checks[1],checks[2])
    assert.notEqual(checks[0],checks[1])
    console.log('Verified 5 visible clips, hidden cue, synthesized clicks, saved music, local chat, undo, original indices and identical music-only audio after export.')
},{setup,timeout:18000,before:p=>p.emulateMedia({colorScheme:'dark'})})
