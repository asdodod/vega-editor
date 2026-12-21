import {testPage} from './test-page.mjs'
import fs from 'node:fs'
await testPage('speed',48660,async({page:p})=>{
    await p.waitForSelector('#moreAssets')
    await p.waitForTimeout(900)
    const results=await p.evaluate(async()=>{
        const frame=()=>new Promise(requestAnimationFrame)
        const transitions=[]
        const base=await frame()
        const stamps=[base]
        let run=true
        const tick=t=>{stamps.push(t);if(run)requestAnimationFrame(tick)}
        requestAnimationFrame(tick)
        const hit=async selector=>{
            const el=document.querySelector(selector)
            const start=performance.now()
            el.click()
            const spent=performance.now()-start
            await frame();await frame()
            transitions.push([selector,Math.round(spent),Math.round(performance.now()-start)])
            await new Promise(r=>setTimeout(r,500))
        }
        await hit('#moreAssets')
        const sc=document.querySelector('#home')
        for(let i=0;i<48;i++){sc.scrollTop=(sc.scrollHeight-sc.clientHeight)*(1-Math.cos(i*Math.PI/24))/2;await frame()}
        for(const kind of ['music','motion','sound','background','all'])await hit('[data-kind="'+kind+'"]')
        run=false
        const duration=stamps.at(-1)-base,gaps=stamps.slice(1).map((t,i)=>t-stamps[i]).sort((a,b)=>b-a)
        return {transitions,FPS:Math.round(1000*gaps.length/duration),p95:Math.round(gaps[Math.floor(gaps.length*.05)]),over50:gaps.filter(t=>t>51).length,worst:Math.round(gaps[0])}
    })
    console.log(results)
    fs.writeFileSync('tools/check/speed-'+(process.argv[2]||'before')+'.json',JSON.stringify(results))
})
