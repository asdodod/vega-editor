import {testPage,testProject} from './test-page.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {metadata,validate,run,render} from '../media.mjs'
import {defaults,edit,lengthOf} from '../web/engine.mjs'
import {templates} from '../web/shorts.mjs'
process.env.VEGA_NATIVE_TEST='1'
const sample=metadata('tools/check/sound-test/library/demo')
for(const p of templates){
    for(const duration of [.05,.1,.2,.31,.45,.7,1,3,5,7,10,12,15.1,16,25.5,135,623]){
        for(const marks of [[],[0],[duration/2],[duration-.1],[duration*.2,duration*.51,duration*.73]]){
            const m={...sample,duration,marks:marks.filter(n=>n>=0),motion:Array.from({length:Math.ceil(duration*2)},(_,i)=>Math.abs(Math.sin(i))),audio:[],clicks:[]}
            const o=validate(m,edit(m,'short',p.id))
            assert.ok(lengthOf(o.cuts)<=p.max+.001,p.id)
            assert.equal(o.ratio,'portrait')
        }
    }
}
console.log('Timing boundaries checked for all styles.')
const setup=dir=>{
    const fixture=testProject(dir,'tools/check/sound-test/library/demo','Shorts preview')
    Object.assign(fixture.m,{marks:[3.9],clicks:[[1,.42,.55],[3,.23,.24],[5.4,.67,.61]]})
    fs.writeFileSync(fixture.folder+'/meta.json',JSON.stringify(fixture.m))
    fs.writeFileSync(fixture.folder+'/edit.json',JSON.stringify({...defaults(fixture.m),cuts:[[0,1.5],[2.1,4.4],[5,6]]}))
    return fixture
}
await testPage('short-studio',48691,async({page:p,click,fixture,ready,hidden,snap,dir})=>{
    const file=fixture.folder+'/edit.json',read=()=>JSON.parse(fs.readFileSync(file))
    const original=read(),d=lengthOf(original.cuts),posts=[]
    p.on('request',req=>{if(req.method()==='POST')posts.push(new URL(req.url()).pathname)})
    await click('.projectBody');await ready();await click('#tab-shorts')
    await p.waitForSelector('#presets')
    await snap('new-shorts')
    assert.equal(await p.locator('[data-preset]').count(),templates.length)
    await click('[data-filter=Gaming]');assert.equal(await p.locator('[data-preset]:visible').count(),templates.filter(t=>t.group==='Gaming').length)
    await click('[data-preset=stream]')
    await p.waitForSelector('#cutStatus[hidden]',{state:'attached'})
    assert.ok(await p.locator('#cutStrip').evaluate(c=>c.getContext('2d').getImageData(20,20,1,1).data[3]===255))
    await click('#cutPlay');await p.waitForFunction(()=>document.querySelector('#cutScrub').valueAsNumber>.3);await click('#cutPlay')
    await p.fill('[data-label="0"]','What happens at full speed?')
    await snap('new-short-preview')
    await click('#nextStyle')
    assert.equal(await p.inputValue('#trialStyle'),'clutch')
    await click('#prevStyle')
    assert.equal(await p.inputValue('[data-label="0"]'),'What happens at full speed?')
    await click('#keepTiming')
    assert.ok(Math.abs(+(await p.getAttribute('#cutScrub','max'))-d)<.01)
    await click('[data-slice="1"]')
    assert.ok(Math.abs(+(await p.inputValue('#cutScrub'))-1.5)<.01)
    await click('#cancelCut');await hidden()
    assert.deepEqual(read(),original)
    assert.ok(!posts.some(x=>['/save','/snapshot','/analyze','/chat','/codex'].includes(x)))
    await click('[data-filter=All]')
    const out=[]
    for(const [i,template] of templates.entries()){
        await click('[data-preset='+template.id+']')
        await p.waitForSelector('#cutStatus[hidden]',{state:'attached'})
        assert.equal(await p.locator('[data-label]').count(),template.labels.length)
        await p.fill('[data-label="0"]','One more try')
        await p.locator('#focus').focus();await p.keyboard.press('End')
        if(i===2)await click('#keepTiming')
        if(i===3){await p.setViewportSize({width:920,height:580});await snap('short-studio-small')}
        if(i===4){await p.setViewportSize({width:1440,height:900});await p.emulateMedia({colorScheme:'light'})}
        if(i===6)await snap('short-studio-guide')
        await Promise.all([p.waitForResponse(r=>r.url().endsWith('/save')),click('#commitCut')]);await hidden()
        await p.waitForTimeout(220)
        const opt=read();assert.equal(opt.short.id,template.id)
        assert.equal(opt.short.labels[0],'One more try');assert.equal(opt.short.focus,100)
        if(i===2)assert.deepEqual(opt.cuts,original.cuts)
        assert.ok(lengthOf(opt.cuts)<=template.max+.001)
        validate(fixture.m,opt)
        out.push(opt)
        await click('#undo:visible, #undoTrack:visible');await p.waitForTimeout(200)
        assert.deepEqual(read().cuts,original.cuts)
    }
    await click('#simpleShort');await click('#commitCut');await hidden();await p.waitForTimeout(300)
    assert.ok(!read().short);assert.deepEqual(read().cuts,original.cuts)
    assert.ok(!posts.some(x=>['/analyze','/codex','/chat','/export'].includes(x)))
    assert.ok(fs.readdirSync(fixture.folder).filter(f=>f.startsWith('v-')).length>=templates.length)
    console.log('Preview, '+templates.length+' styles, switching, crop, captions, undo, snapshots and no-template mode passed')
    if(process.env.VEGA_QUICK)return
    for(const opt of out){
        const dst=path.resolve(dir,'Exports',opt.short.id+'.mp4')
        await render(fixture.folder,opt,dst,720,30,()=>{},{})
        const meta=JSON.parse(await run('ffprobe',['-v','error','-show_streams','-of','json',dst]))
        const video=meta.streams.find(s=>s.codec_type==='video')
        assert.equal(video.width,720);assert.equal(video.height,1280)
        if(fixture.m.sound)assert.ok(meta.streams.some(s=>s.codec_type==='audio'&&s.codec_name==='aac'))
        assert.ok(Math.abs(+video.duration-lengthOf(opt.cuts))<.05)
        console.log(opt.short.id,video.width,video.height,video.duration)
    }
},{setup,before:async p=>{await p.emulateMedia({colorScheme:'dark'})},timeout:12000})
