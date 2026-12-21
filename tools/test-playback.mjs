import {testPage,testProject} from './test-page.mjs'
import {edit,defaults} from '../web/engine.mjs'
import {automaticZooms} from '../web/motion.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import path from 'node:path'

const media=fs.readdirSync('tools/check').filter(n=>n.startsWith('ingest-')&&n.endsWith('-rust')).map(dir=>path.join('tools/check',dir,'library')).filter(f=>fs.existsSync(f)).flatMap(f=>fs.readdirSync(f).map(dir=>path.join(f,dir))).find(dir=>fs.existsSync(path.join(dir,'meta.json'))&&JSON.parse(fs.readFileSync(path.join(dir,'meta.json'))).fps===60)
assert.ok(media,'Run test-ingest first.')
function setup(dir){
    for(const scenario of ['Original','Screen','Shorts']){
        const {m,folder}=testProject(dir,media,scenario)
        if(scenario==='Screen'){
            m.track=Array.from({length:22*60},(_,i)=>[i/60,.45+.35*Math.sin(i*.036),.5+.38*Math.cos(i*.043),i%152===50?1:0,1,'arrow',0])
            m.clicks=m.track.filter(p=>p[3])
        }
        fs.writeFileSync(path.join(folder,'meta.json'),JSON.stringify(m))
        const o=scenario==='Original'?defaults(m):scenario==='Screen'?{...defaults(m),zooms:automaticZooms(m),pad:11}:edit(m,'short','story')
        fs.writeFileSync(path.join(folder,'edit.json'),JSON.stringify(o))
    }
}
await testPage('playback',48670,async({page:p,click,ready})=>{
    let data=[]
    for(const name of ['Original','Screen','Shorts']){
        await click('[aria-label="Open '+name+'"]');await ready()
        await p.waitForTimeout(650)
        const result=await p.evaluate(async()=>{
            const v=document.querySelector('video'),canvas=document.querySelector('#canvas')
            const fps=()=>v.getVideoPlaybackQuality()
            const first=fps(),times=[],widths=new Set()
            const begin=performance.now()
            let updates=0
            const observer=new MutationObserver(()=>updates++)
            observer.observe(document.querySelector('#now'),{subtree:true,childList:true,characterData:true})
            document.querySelector('#play').click()
            let j=0
            while(performance.now()-begin<4200&&j++<520){
                times.push(await new Promise(requestAnimationFrame))
                widths.add(canvas.width)
            }
            const end=fps()
            const jumps=times.slice(1).map((t,i)=>t-times[i]).sort((a,b)=>b-a)
            const native=!v.hidden
            document.querySelector('#play').click()
            observer.disconnect()
            return {native,widths:[...widths],updates,FPS:Math.round(jumps.length*1000/(times.at(-1)-times[0])),over50:jumps.filter(n=>n>50.5).length,p95:Math.round(jumps[Math.round(jumps.length*.05)]),max:Math.round(jumps[0]),frames:end.totalVideoFrames-first.totalVideoFrames,dropped:end.droppedVideoFrames-first.droppedVideoFrames,position:+v.currentTime.toFixed(2)}
        })
        console.log(name,result);assert.ok(result.position>3&&result.frames>=60)
        data.push({test:name,...result})
        await click('#projects')
    }
    fs.writeFileSync('tools/check/playback-'+(process.argv.at(2)||'before')+'.json',JSON.stringify(data,null,2))
},{setup})

