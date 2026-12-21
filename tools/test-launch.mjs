import assert from 'node:assert/strict'
import {testPage} from './test-page.mjs'
process.env.VEGA_NATIVE_TEST='1'

let release
async function delay(page){
    const gate=new Promise(r=>{release=r})
    await page.route('**/list',async route=>{await gate;await route.continue()},{times:1})
}
await testPage('launch',48697,async({page:p,snap})=>{
    const cover=p.locator('#launch')
    async function check(mode,background){
        await cover.waitFor({state:'visible'})
        await p.waitForFunction(()=>document.querySelector('#launch img')?.naturalWidth>0)
        const layout=await cover.evaluate(el=>{
            const r=el.getBoundingClientRect(),logo=el.querySelector('img').getBoundingClientRect()
            return {background:getComputedStyle(el).backgroundColor,full:r.width===innerWidth&&r.height===innerHeight,
                centered:Math.abs(logo.left+logo.width/2-innerWidth/2)<2,
                motion:getComputedStyle(el.querySelector('img')).animationName}
        })
        assert.ok(layout.full&&layout.centered,JSON.stringify(layout))
        assert.equal(layout.background,background)
        assert.equal(await p.isVisible('#launchRetry'),false)
        await snap('launch-'+mode,80)
        release()
        await cover.waitFor({state:'detached',timeout:2500})
        await p.waitForSelector('#loadVideo')
        return layout
    }
    await check('light','rgb(255, 255, 255)')
    await p.evaluate(()=>localStorage.vega=JSON.stringify({theme:'dark'}))
    await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'})
    await delay(p);await p.reload()
    assert.equal((await check('dark','rgb(23, 23, 25)')).motion,'none')
    await p.route('**/list',r=>r.abort(),{times:1})
    await p.reload();await p.waitForSelector('dialog[open] #ok')
    await cover.waitFor({state:'detached'})
    await p.reload();await p.waitForSelector('#loadVideo')
    await cover.waitFor({state:'detached'})
},{before:async p=>{await p.emulateMedia({colorScheme:'light'});await delay(p)}})
