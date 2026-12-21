import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'
import {testPage} from './test-page.mjs'

// Generate a synthetic source so no user media or project is needed.
function setup(dir){
    const folder=path.resolve(dir,'library','demo')
    const dest=path.resolve(dir,'Готовые видео','A & B')
    fs.mkdirSync(folder,{recursive:true})
    fs.mkdirSync(dest,{recursive:true})
    const ff=args=>execFileSync('ffmpeg',['-v','error',...args],{cwd:folder,windowsHide:true})
    ff(['-f','lavfi','-i','testsrc2=size=320x180:rate=30:duration=1','-c:v','libx264','source.mp4'])
    ff(['-i','source.mp4','-vf','scale=160:90,tile=18x1','-frames:v','1','thumb.jpg'])
    const meta={id:'demo',name:'Export test',duration:1,fps:30,w:320,h:180,sound:false,
        audio:[],track:[],clicks:[],marks:[],motion:[],peaks:[]}
    fs.writeFileSync(path.join(folder,'meta.json'),JSON.stringify(meta))
    const settings=path.resolve(dir,'library','.mp4-folder.json')
    fs.writeFileSync(settings,JSON.stringify(dest))
    return {dest,settings}
}
await testPage('export-folder',48732,async({page,click,close,ready,fixture:{dest,settings},dir})=>{
    await click('.projectBody');await ready()
    await click('#export')
    await page.waitForSelector('#go:enabled')
    const shown=()=>page.locator('#destinationPath').textContent()
    assert.equal(await shown(),dest)
    assert.ok(await page.locator('#chooseDestination').isVisible())
    await click('#go')
    await page.waitForSelector('#openfolder',{timeout:30000})
    const files=fs.readdirSync(dest)
    assert.equal(files.length,1)
    assert.ok(files[0].endsWith('.mp4'))
    execFileSync('ffmpeg',['-v','error','-xerror','-i',path.join(dest,files[0]),'-f','null','-'],{windowsHide:true})
    await close()
    fs.writeFileSync(settings,JSON.stringify(path.join(dest,'missing')))
    await click('#export')
    await page.waitForSelector('#destinationPath.unavailable')
    assert.ok(await page.locator('#go').isDisabled())
    await click('#defaultDestination')
    await page.waitForSelector('#go:enabled')
    assert.equal(await shown(),path.resolve(dir,'Exports'))
    assert.equal(JSON.parse(fs.readFileSync(settings)),null)
    await click('#go')
    await page.waitForSelector('#openfolder',{timeout:30000})
    assert.equal(fs.readdirSync(path.resolve(dir,'Exports')).filter(f=>f.endsWith('.mp4')).length,1)
    console.log('Custom destination, decode, unavailable folder and reset passed')
},{setup})
