import {testPage,testProject} from './test-page.mjs'
import assert from 'node:assert/strict'
process.env.VEGA_NATIVE_TEST='1'
await testPage('composer',48687,async({page:p,click,ready,close})=>{
    await click('.projectBody');await ready();await click('#openChat')
    await p.waitForTimeout(600)
    const input=p.locator('#chatInput')
    const grip=p.locator('#chatGrip')
    assert.equal(await grip.count(),1)
    const box=await grip.boundingBox()
    const x=box.x+box.width-6,y=box.y+box.height-6
    await p.mouse.move(x,y);await p.mouse.down()
    await p.mouse.move(x,y-130,{steps:14});await p.mouse.up()
    await p.mouse.move(x,y)
    const measurement=async()=>input.evaluate(i=>({height:i.clientHeight,line:parseFloat(getComputedStyle(i).lineHeight),scroll:i.scrollHeight}))
    const first=await measurement()
    console.log('After dragging up',first)
    assert.ok(first.height>=2*first.line)
    const raised=await grip.boundingBox()
    await p.mouse.move(raised.x+raised.width/2,raised.y+8)
    await p.mouse.down();await p.mouse.move(x,y+150,{steps:18});await p.mouse.up()
    await input.fill('Astra')
    const small=await measurement()
    console.log('After dragging down',small)
    assert.ok(small.height>=2*small.line && small.scroll<=small.height+1 && small.height<first.height)
    await input.fill('one\ntwo\nthree\nfour\nfive')
    const long=await measurement()
    assert.ok(long.height>small.height&&long.scroll<=long.height+1)
    await close()
},{before:async p=>{
    await p.emulateMedia({colorScheme:'dark'})
    await p.route('**/connection',r=>r.fulfill({json:{signedIn:true,astra:true}}))
},setup:dir=>testProject(dir,'tools/check/sound-test/library/demo')})
