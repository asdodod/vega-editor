import {testPage} from './test-page.mjs'
import assert from 'node:assert/strict'
process.env.VEGA_NATIVE_TEST='1'
await testPage('meter',48674,async({page:p})=>{
    await p.emulateMedia({colorScheme:'dark'})
    let fraction=0
    await p.route('**/upload?*',r=>r.fulfill({json:{job:'measure'}}))
    await p.route('**/status',r=>r.fulfill({json:{title:'Analyzing motion and audio',progress:fraction,cancellable:true,detail:'01:06 of 04:24 · Finding scene changes'}}))
    await p.setInputFiles('#pick',{name:'example.mp4',mimeType:'video/mp4',buffer:Buffer.from('UI only')})
    await p.waitForSelector('.taskMeter.pending')
    for(const percent of [25,70,100]){
        fraction=percent/100
        await p.waitForSelector('#taskMeter[aria-valuenow="'+percent+'"]')
        await p.locator('#taskMeter').evaluate(async el=>{
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
            await Promise.allSettled(el.firstElementChild.getAnimations().map(a=>a.finished))
        })
        const result=await p.locator('#taskMeter').evaluate(el=>{
            const a=el.getBoundingClientRect(),b=el.firstElementChild.getBoundingClientRect()
            return {left:b.left-a.left,percent:b.width/a.width*100}
        })
        console.log(percent,result);assert.equal(result.left,0);assert.ok(Math.abs(result.percent-percent)<.1)
        if(percent===25)await p.locator('#dialog').screenshot({path:'tools/check/meter-dark.png'})
    }
})

