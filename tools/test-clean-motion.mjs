import {testPage,testProject} from './test-page.mjs'
import {defaults,edit,screenDemo} from '../web/engine.mjs'
import {blurEnabled,cleanScreen,withMotionBlur} from '../web/motion.mjs'
import {quickEdit} from '../web/chat.mjs'
import {execute} from '../assistant.mjs'
import {templates} from '../web/shorts.mjs'
import {render,run,validate} from '../media.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
process.env.VEGA_NATIVE_TEST='1'
const source='tools/check/sound-test/library/demo'
const setup=dir=>{
    const f=testProject(dir,source,'Clean motion')
    const m=f.m
    Object.assign(m,{recorded:true,clicks:[[.8,.26,.4],[4.1,.73,.7]],
        track:Array.from({length:211},(_,i)=>[i/30,.5+.31*Math.sin(i*.37),.46+.32*Math.cos(i*.37),0,1,'arrow',0])})
    fs.writeFileSync(path.join(f.folder,'meta.json'),JSON.stringify(m))
    const initial=screenDemo(m,{...defaults(m),title:'TEST',zooms:[[.11,2.1,.21,.35,2,'manual']]})
    assert.equal(initial.zooms.length,2)
    Object.assign(initial,{blur:89,zoomBlur:68,panBlur:39})
    const clean=cleanScreen(initial,m)
    assert.equal(clean.zooms.length,1);assert.equal(clean.zooms[0][5],'manual')
    assert.ok(clean.show&&!clean.tilt&&!clean.rings&&!clean.smooth&&!clean.pad&&!clean.radius)
    assert.equal(clean.title,'TEST')
    assert.equal(blurEnabled(clean),false)
    assert.equal(validate(m,clean).clickStyle,'none')
    const back=withMotionBlur(clean,true)
    assert.deepEqual([back.blur,back.zoomBlur,back.panBlur],[89,68,39])
    assert.equal(quickEdit('отключи motion blur'),'blurOff')
    assert.equal(quickEdit('отключи режим скрин студио'),'clean')
    assert.equal(quickEdit('Turn off Screen Studio'),'clean')
    assert.equal(quickEdit('disable motion blur and zoom in'), '')
    const applied=execute(m,initial,{operations:[{action:'clean_screen'}]})
    assert.equal(applied.edit.motionBlur,false)
    assert.deepEqual(applied.edit.zooms,clean.zooms)
    for(const p of [...templates,{id:''}]){
        const next=validate(m,edit(m,'short',p.id))
        assert.equal(next.screenStyle,'clean',p.id)
        assert.ok(!blurEnabled(next)&&!next.zooms.some(z=>z[5]==='auto'))
    }
    fs.writeFileSync(path.join(f.folder,'edit.json'),JSON.stringify(initial))
    return {...f,initial}
}
await testPage('clean-motion',48754,async({page:p,fixture:{m,folder,initial},click,snap,ready,hidden,close})=>{
    const file=path.join(folder,'edit.json')
    const read=()=>JSON.parse(fs.readFileSync(file,'utf8'))
    const check=async cond=>{
        for(let i=0;i<80;i++){
            if(cond(read()))return
            await p.waitForTimeout(50)
        }
        throw Error('Edit not saved: '+cond)
    }
    let count=0
    for(const route of ['chat','codex'])await p.route('**/'+route,r=>{count++;return r.abort()})
    await click('.projectBody');await ready()
    assert.ok(await p.isChecked('#motionBlur'))
    await click('#motionBlur')
    await check(o=>o.motionBlur===false)
    await click('#tab-cursor')
    assert.equal(await p.locator('[data-range="zoomBlur"]').count(),0)
    await click('#motionBlur')
    await check(o=>o.motionBlur)
    assert.equal(await p.inputValue('[data-range="zoomBlur"]'),'68')
    await click('#cleanScreen')
    await check(o=>o.zooms.length===1&&o.screenStyle==='clean'&&o.show)
    await snap('clean-camera')
    await click('#undo')
    await check(o=>o.zooms.length===2&&o.motionBlur)
    await click('#openChat')
    await p.fill('#chatInput','отключи motion blur')
    assert.match(await p.innerText('#chatCost'),/0 requests/)
    await click('#sendChat')
    await p.waitForSelector('#chatUndo')
    await check(o=>!o.motionBlur)
    await close()
    await click('#tab-shorts');await click('[data-preset=story]')
    await p.waitForSelector('#cutStatus[hidden]',{state:'attached'})
    assert.equal(await p.isChecked('#shortMotionBlur'),false)
    await click('#keepTiming')
    await click('#shortStudio')
    assert.equal(await p.isChecked('#shortMotionBlur'),true)
    await click('#shortClean')
    assert.equal(await p.isChecked('#shortMotionBlur'),false)
    await snap('clean-short')
    await click('#commitCut');await hidden()
    await check(o=>o.short?.id==='story'&&o.screenStyle==='clean'&&!o.motionBlur)
    assert.deepEqual(read().zooms,initial.zooms.filter(z=>z[5]==='manual'))
    await p.reload();await click('.projectBody');await ready()
    assert.equal(await p.isChecked('#motionBlur'),false)
    await click('#tab-shorts');await click('#simpleShort')
    assert.equal(await p.isChecked('#shortMotionBlur'),false)
    await click('#shortMotionBlur');await click('#cancelCut');await hidden()
    assert.equal(read().motionBlur,false)
    assert.equal(count,0)
    // Identical decoded frames for the master switch and three levels at zero.
    // A control render with motion blur must actually differ from those frames.
    const opts={...initial,cuts:[[.1,.75]]}
    const hashes=[]
    for(const [id,variant] of [['normal',opts],['sharp',withMotionBlur(opts,false)],['zero',{...opts,blur:0,zoomBlur:0,panBlur:0}]]){
        const out=path.join(folder,id+'.mp4')
        await render(folder,variant,out,720,30)
        hashes.push(await run('ffmpeg',['-v','error','-i',out,'-an','-f','hash','-hash','sha256','pipe:1']))
    }
    assert.notEqual(hashes[0],hashes[1]);assert.equal(hashes[1],hashes[2])
    console.log('Motion switch, local chat, all Shorts, edit retention, undo, reload and pixel-exact MP4 comparison passed.')
},{setup,timeout:20000,before:p=>p.emulateMedia({colorScheme:'dark'})})
