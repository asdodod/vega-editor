import assert from 'node:assert/strict'
import {readReport,diagnose,summarize} from '../web/insights.mjs'
import {learnFrom,applyLook,blankCreator} from '../web/creator.mjs'
import {chromium} from 'playwright-core'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
const en='Content,Video title,Duration,Views,Average view duration,Average percentage viewed (%)\nTotal,,,,,\n12345,"Two words, one title",12,52,0:10,83.3\nxyz,Another title,30,24,0:17,56.6'
const ru='Видео;Название видео;Просмотры;Средний процент просмотра (%)\n123;Курсор;72;85,3'
const curve='Video position (%),Absolute audience retention (%)\n0,101\n4,82\n10,80\n30,82\n50,71\n100,60'
assert.equal(readReport(en).rows[0].title,'Two words, one title')
assert.equal(readReport(ru).rows[0].averageViewPercentage,85.3)
assert.equal(summarize(readReport(en).rows).views,76)
assert.equal(diagnose(readReport(curve).points).action,'open')
const person=learnFrom(blankCreator(),{track:[1],duration:20},{cuts:[[2,6]],zooms:[],ratio:'portrait',title:'should not be saved',blur:27,volume:31})
assert.equal(person.examples[0].keep,20)
assert.equal(person.style.title,undefined)
assert.equal(applyLook({volume:100},{track:[]},person).blur,27)
const port=48649
const server=spawn(process.execPath,['server.mjs'],{env:{...process.env,VEGA_PORT:String(port),VEGA_DATA:'tools/check/profile'},stdio:['ignore','pipe','inherit'],windowsHide:true})
await once(server.stdout,'data')
let browser
try{
browser=await chromium.launch({channel:'msedge',headless:true})
const page=await browser.newPage({viewport:{width:1440,height:900}})
const errors=[]
page.on('pageerror',err=>{console.error(err);errors.push(err.message)})
page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text())})
page.setDefaultTimeout(8000)
await page.goto('http://127.0.0.1:'+port)
await page.waitForSelector('#apply')
await page.click('#creator')
await page.click('#newProfile')
await page.fill('#p-name','Studio demos')
await page.fill('#p-makes','Walkthroughs of screen recording tools')
await page.fill('#p-audience','New editors')
await page.fill('#p-needs','See every button and keep the result on screen')
await page.selectOption('#p-mode','lesson')
await page.click('#learnNow')
await page.waitForFunction(()=>document.querySelector('#forgetLook') && !document.getAnimations().some(a=>a.playState==='running'))
for(const width of [1440,1000,390,1440]){
    await page.setViewportSize({width,height:900})
    for(const id of ['forgetLook','deleteProfile']){
        const box=await page.locator('#'+id).boundingBox()
        assert.equal(box.width,32);assert.equal(box.height,32)
        console.log(width,id,box.width,box.height)
    }
}
await page.screenshot({path:'tools/check/profile.png'})
await page.locator('#learnNow').locator('..').screenshot({path:'tools/check/eraser.png'})
await page.click('#saveProfile')
await page.reload()
await page.waitForSelector('#apply')
assert.equal(await page.locator('#profileName').textContent(),'Studio demos')
await page.click('#channel')
await page.waitForSelector('#openCSV')
await page.screenshot({path:'tools/check/analytics.png'})
const csv=async value=>page.setInputFiles('#csv',{name:'Table data.csv',mimeType:'text/csv',buffer:Buffer.from(value)})
await csv(en)
await page.waitForSelector('.reportRows')
await csv(curve)
await page.waitForSelector('#curve')
await page.screenshot({path:'tools/check/curve.png'})
await page.click('#experiment')
await page.click('#creator')
assert.equal(await page.locator('#p-experiment').inputValue(),'open')
await page.click('#deleteProfile')
await page.click('#confirmRemove')
await page.waitForSelector('#p-name')
assert.deepEqual(errors,[])
console.log('Profiles, CSV import, retention experiment and UI persistence passed')
}finally{await browser?.close();server.kill()}
