import {testPage,testProject} from './test-page.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {defaults} from '../web/engine.mjs'
process.env.VEGA_NATIVE_TEST='1'
const small={width:1460,height:926},big={width:1920,height:1032}
await testPage('resize',48676,async({page:p,click,ready,snap})=>{
    const resize=async(expand,selector='#maxWindow',motion=true)=>{
        await p.evaluate(()=>{window.commands=[];window.moves=[]})
        if(selector==='header')await p.locator('.logo').dblclick()
        else await click(selector)
        assert.deepEqual(await p.evaluate(()=>window.commands.filter(x=>['maximize','drag'].includes(x))),['maximize'])
        await p.setViewportSize(expand?big:small)
        await p.evaluate(max=>document.documentElement.classList.toggle('maximized',max),expand)
        await p.waitForTimeout(100)
        const progress=await p.evaluate(()=>({moves:window.moves,title:document.querySelector('#maxWindow').title}))
        assert.equal(progress.title,expand?'Restore down':'Maximize')
        const selected=progress.moves.find(v=>['shelf','canvas','video'].includes(v.element))
        if(motion){assert.ok(selected);assert.ok(selected.steps>12&&selected.ms>=220)}
        else assert.deepEqual(progress.moves,[])
        await p.waitForTimeout(430)
        const state=await p.evaluate(()=>{
            const r=s=>document.querySelector(s).getBoundingClientRect()
            const home=document.body.classList.contains('atHome')
            const media=home?null:r('#canvas')
            return {visible:r('#traffic').right<=innerWidth&&r('#traffic').x>=r(home?'.profileTools':'#export').right,
                bottom:r(home?'#home':'main').bottom,screen:innerHeight,media:media?media.width/media.height:null,
                state:document.documentElement.classList.contains('maximized'),
                extra:document.documentElement.scrollWidth-innerWidth,transitionLeft:document.getAnimations().filter(v=>v.effect?.target?.id==='canvas').length}
        })
        assert.ok(state.visible);assert.equal(state.state,expand)
        assert.ok(Math.abs(state.bottom-state.screen)<=1)
        assert.ok(state.extra<=0)
        if(state.media)assert.ok(Math.abs(state.media-9/16)<.003)
        assert.equal(state.transitionLeft,0)
        console.log(expand?'max':'restore',state.bottom,selected)
    }
    await p.waitForSelector('.projectBody')
    await p.waitForTimeout(560)
    await resize(true)
    await resize(false,'header')
    await click('.projectBody');await ready()
    await p.waitForTimeout(580)
    await resize(true);await snap('maximize-dark',30)
    await resize(false)
    await p.emulateMedia({reducedMotion:'reduce',colorScheme:'light'})
    await resize(true,'#maxWindow',false);await resize(false,'header',false)
},{size:small,setup:dir=>{
    const fixture=testProject(dir,'tools/check/sound-test/library/demo','Vertical test')
    fs.writeFileSync(fixture.folder+'/edit.json',JSON.stringify({...defaults(fixture.m),fit:'cover',ratio:'portrait'}))
},before:async p=>{
    await p.emulateMedia({colorScheme:'dark',reducedMotion:'no-preference'})
    await p.addInitScript(()=>{
        window.__VEGA_RUST__=true;window.commands=[];window.moves=[]
        window.ipc={postMessage:m=>window.commands.push(m)}
        const real=Element.prototype.animate
        Element.prototype.animate=function(k,o){
            if(k[0]?.transform?.includes('translate3d')&&this.matches('#canvas,#video,#controls,aside,#timeline,.shelf'))
                window.moves.push({element:this.id||this.className,steps:k.length,ms:Math.round(o.duration)})
            return real.call(this,k,o)
        }
    })
}})

