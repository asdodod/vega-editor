import {service} from './local-service.mjs'
import {chromium} from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
export function testProject(dir,src='tools/check/fixture/library/demo',name='Walkthrough'){
    const id=randomUUID(),folder=path.resolve(dir,'library',id)
    fs.mkdirSync(folder,{recursive:true})
    const meta=JSON.parse(fs.readFileSync(path.join(src,'meta.json')))
    for(const f of ['source.mp4','thumb.jpg','cards.jpg','speech.json','faces.json']){
        const p=path.join(src,f)
        if(fs.existsSync(p))fs.linkSync(p,path.join(folder,f))
    }
    const next={...meta,id,name}
    fs.writeFileSync(path.join(folder,'meta.json'),JSON.stringify(next))
    return {folder,m:next}
}
export async function testPage(label,port,test,{size={width:1440,height:900},dir='tools/check/'+label+'-'+randomUUID(),setup=()=>{},before=()=>{},timeout=12000,firstRun=false}={}){
    const fixture=await setup(dir)
    const server=await service(port,dir)
    let browser,page
    try{
        browser=await chromium.launch({channel:'msedge',headless:true})
        page=await browser.newPage({viewport:size})
        const errors=[]
        page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
        page.on('response',r=>{if(r.status()>=400){console.error(r.status(),r.url());errors.push(r.status()+' '+r.url())}})
        page.setDefaultTimeout(timeout)
        const snap=async (name,wait=650)=>{
            await page.evaluate(()=>document.fonts.ready)
            if(wait)await page.waitForTimeout(wait)
            await page.screenshot({path:'tools/check/'+name+'.png'})
        }
        const click=selector=>page.locator(selector).first().click()
        const hidden=()=>page.waitForSelector('#dialog',{state:'hidden'})
        const close=async()=>{await click('dialog #close');await hidden()}
        const ready=()=>page.waitForFunction(()=>document.querySelector('#video').readyState>=2&&document.querySelector('main').offsetWidth>0)
        if(!firstRun)await page.addInitScript(()=>localStorage.setItem('vega.setup.v1','done'))
        await before(page)
        await page.goto('http://127.0.0.1:'+port)
        await page.evaluate(()=>document.documentElement.classList.add('desktop'))
        await test({page,dir,snap,click,close,hidden,ready,fixture,errors})
        assert.deepEqual(errors,[])
        console.log(label+' checks passed')
    }catch(err){
        if(page){
            await page.screenshot({path:'tools/check/'+label+'-failure.png'}).catch(()=>{})
            console.error(await page.locator('dialog').innerText({timeout:500}).catch(()=>'').then(s=>s.slice(-680)))
        }
        throw err
    }finally{
        await browser?.close();server.kill()
    }
}

