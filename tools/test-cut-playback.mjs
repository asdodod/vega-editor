import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {testPage,testProject} from './test-page.mjs'
import {defaults} from '../web/engine.mjs'

const input=process.argv.slice(2).find(s=>!s.startsWith('--'))
const src=input||'tools/check/fixture/library/demo'
const baseline=process.argv.includes('--baseline')
function setup(dir){
    const {folder,m}=testProject(dir,src,'Cuts')
    const editFile=path.join(src,'edit.json')
    const o=input&&fs.existsSync(editFile)?JSON.parse(fs.readFileSync(editFile)):defaults(m)
    if(o.cuts.length<3){
        const d=m.duration/10
        o.cuts=[[0,d],[d,2*d],[3*d,4*d],[6*d,7*d]]
        Object.assign(o,{pad:0,radius:0,show:false,music:'dawn'})
    }
    fs.writeFileSync(path.join(folder,'edit.json'),JSON.stringify(o))
    return o.cuts
}
await testPage('cut-playback',48684,async({page,click,ready,fixture:cuts})=>{
    await click('[aria-label="Open Cuts"]')
    await ready()
    await page.waitForFunction(()=>!document.querySelector('#video').seeking)
    const report=await page.evaluate(async ({cuts,fast})=>{
        const video=()=>document.querySelector('#video')
        const frame=()=>new Promise(requestAnimationFrame)
        const play=document.querySelector('#play')
        const seeks=[],stalls=[],jumps=[]
        const start=performance.now()
        let last=video().currentTime,prev=video(),stamp=start,part=0
        for(const type of ['seeking','waiting'])document.addEventListener(type,e=>{
            if(e.target===video())(type==='seeking'?seeks:stalls).push(+e.target.currentTime.toFixed(3))
        },true)
        if(fast){
            document.querySelector('#speed').click()
            document.querySelector('#mute').click()
        }
        play.click()
        while(performance.now()-start<30000){
            await frame()
            const v=video(),t=v.currentTime,now=performance.now()
            if(!v.seeking&&v.readyState>=2&&t!==last){
                if(part+1<cuts.length&&t>=cuts[part+1][0]-.001){
                    const jump={at:cuts[++part][0],gap:Math.round(now-stamp),swapped:prev!==v}
                    jumps.push(jump)
                    const onFrame=(_,info)=>{
                        if(info.mediaTime<=jump.at+.002)v.requestVideoFrameCallback(onFrame)
                        else jump.moving=Math.round(performance.now()-now)
                    }
                    v.requestVideoFrameCallback(onFrame)
                }
                last=t;stamp=now;prev=v
                if(part===cuts.length-1&&t>cuts[part][0]+.35)break
            }
        }
        const playing=!video().paused
        const n=seeks.length
        document.querySelector('#split').click()
        const splitAt=video().currentTime
        await new Promise(r=>setTimeout(r,250))
        const live=!video().paused&&video().currentTime>splitAt+.05
        if(!video().paused)play.click()
        const splitSeeks=seeks.length-n
        return {jumps,seeks,stalls,playing,splitSeeks,live,rate:video().playbackRate,muted:video().muted,clips:document.querySelectorAll('#clips .clip').length}
    },{cuts,fast:!input})
    console.log(JSON.stringify(report))
    assert.equal(report.jumps.length,cuts.length-1)
    assert.ok(report.playing)
    assert.equal(report.clips,cuts.length+1)
    if(!baseline){
        assert.equal(report.seeks.length,0)
        assert.equal(report.stalls.length,0)
        assert.ok(report.jumps.every(j=>j.gap<180&&j.moving<180))
        assert.ok(report.live)
        assert.equal(report.muted,!input)
        assert.equal(report.rate,input?1:1.25)
        assert.deepEqual(report.jumps.map(j=>j.swapped),cuts.slice(1).map(([a],i)=>a!==cuts[i][1]))
        await click('#undo')
        assert.equal(await page.locator('#clips .clip').count(),cuts.length)
        await click('#addZoom')
        await page.waitForSelector('#focusPicker:not([hidden])')
        await page.waitForFunction(()=>document.querySelector('#focusSource').width>300)
        await click('#cancelFocus')
        await page.route('**/connection',r=>r.fulfill({json:{signedIn:false}}))
        const boundary=cuts.findIndex(([a],i)=>i>0&&a!==cuts[i-1][1])
        const at=cuts.slice(0,boundary).reduce((d,[a,b])=>d+b-a,0)
        for(const chat of [true,false]){
            if(chat)await click('#openChat')
            else{await click('#tab-shorts');await click('#simpleShort')}
            const check=await page.evaluate(async ({chat,at})=>{
                const scrub=document.getElementById(chat?'chatAt':'cutScrub')
                const play=document.getElementById(chat?'chatPlay':'cutPlay')
                const canvas=document.getElementById(chat?'chatFrame':'cutScreen')
                scrub.value=Math.max(0,at-1.3)
                scrub.dispatchEvent(new Event('input'))
                await new Promise(r=>setTimeout(r,650))
                const ctx=canvas.getContext('2d'),draw=ctx.drawImage,seen=new Set()
                ctx.drawImage=function(source,...args){
                    if(source instanceof HTMLVideoElement)seen.add(source)
                    return draw.call(this,source,...args)
                }
                play.click()
                const start=performance.now()
                while(scrub.valueAsNumber<at+.26&&performance.now()-start<4000)await new Promise(requestAnimationFrame)
                play.click()
                delete ctx.drawImage
                return {decoders:seen.size,position:scrub.valueAsNumber}
            },{chat,at})
            console.log(chat?'Astra':'Shorts',check)
            assert.equal(check.decoders,2)
            assert.ok(check.position>at)
            await click(chat?'dialog #close':'#cancelCut')
            await page.waitForSelector('#dialog',{state:'hidden'})
        }
    }
},{setup})
