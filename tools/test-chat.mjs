import {testPage} from './test-page.mjs'
import {chat,execute} from '../assistant.mjs'
import {defaults} from '../web/engine.mjs'
import fs from 'node:fs'
import assert from 'node:assert/strict'
import {metadata,run} from '../media.mjs'
process.env.VEGA_NATIVE_TEST='1'
const scene={action:'layer_text',text:'Vega',color:'#FFFFFF',x:.5,y:.48,value:14,start:0,end:2}
const m=metadata('tools/check/sound-test/library/demo')
const o={...defaults(m),cuts:[[0,2],[4,7]]}
const e=execute(m,o,{reply:'Test',operations:[{...scene,action:'zoom',start:2.3,end:3.3,value:1.5},{...scene,action:'cut',start:.5,end:1}]})
assert.deepEqual(e.edit.cuts,[[0,.5],[1,2],[4,7]])
assert.ok(Math.abs(e.edit.zooms[0][0]-4.3)<.001)
const styled=execute(m,{...o,ratio:'portrait',short:{id:'experiment',version:2,focus:50,labels:['','']}},{operations:[
    scene,{action:'title_style',value:1,color:'#b38bfa',text:'signal'},
    {action:'short_label',value:2,text:'The result'},
    {action:'title_style',value:4,text:'plain'},{action:'short_label',value:-1,text:'bad'}
]})
assert.equal(styled.edit.layers[0].style,'signal')
assert.equal(styled.edit.layers[0].color,'#b38bfa')
assert.deepEqual(styled.edit.short.labels,['','The result'])
assert.equal(styled.skipped.length,2)
await testPage('astra-chat',48675,async({page:p,click,dir,ready,hidden,close,snap})=>{
    await p.emulateMedia({colorScheme:'dark'})
    await click('#fromScratch')
    await p.waitForSelector('#linkState[data-ok=true]',{timeout:20000})
    console.log(await p.locator('#linkState').textContent())
    await snap('chat-from-scratch')
    await p.fill('#blankDuration','2')
    await p.selectOption('#blankShape','portrait')
    await p.fill('#blankName','Test canvas')
    let id,folder
    const call=async(kind,input,opts)=>{
        assert.equal(kind,'chat');assert.equal(input.blankCanvas,true);assert.equal(input.history.length,0)
        assert.ok(!opts.images&&!input.transcript)
        return {reply:'Controlled result',operations:[{...scene,action:'wallpaper',text:'iris'},scene]}
    }
    await p.route('**/chat',async r=>{
        const payload=r.request().postDataJSON()
        id=payload.id
        folder=dir+'/library/'+id
        const value=await chat(folder,metadata(folder),payload.edit,payload,{},call)
        await r.fulfill({json:{job:'controlled',value}})
        p.mockResponse=value
    })
    await p.route('**/status',async r=>{
        if(r.request().postDataJSON().job==='controlled')return r.fulfill({json:{done:true,value:p.mockResponse}})
        await r.continue()
    })
    await p.fill('#chatInput','Test card in lilac')
    await click('#sendChat');await p.waitForSelector('#chatUndo',{timeout:20000})
    await ready()
    await snap('chat-applied')
    assert.ok(await p.locator('#chatFrame').evaluate(c=>c.getContext('2d').getImageData(6,6,1,1).data[3]===255),'Expected preview pixels')
    assert.ok(fs.readdirSync(folder).some(f=>f.startsWith('v-')))
    assert.equal(JSON.parse(fs.readFileSync(folder+'/edit.json')).layers[0].text,'Vega')
    const exportFile=await p.evaluate(async id=>{
        const api=(r,v)=>fetch('/'+r,{method:'POST',headers:{'X-Vega':'1'},body:JSON.stringify(v)}).then(r=>r.json())
        const {edit}=await api('load',{id})
        const {job}=await api('export',{id,edit,quality:720,fps:30})
        for(let i=0;i<150;i++){
            const s=await api('status',{job})
            if(s.done){if(s.error)throw Error(s.error);return s.value.file}
            await new Promise(r=>setTimeout(r,190))
        }
        throw Error('Export timeout')
    },id)
    assert.ok(fs.statSync(exportFile).size>5000)
    const result=JSON.parse(await run('ffprobe',['-v','error','-show_entries','stream=width,height,nb_frames','-of','json',exportFile]))
    assert.equal(result.streams[0].width,720);assert.equal(result.streams[0].height,1280);assert.equal(result.streams[0].nb_frames,'60')
    fs.copyFileSync(exportFile,'tools/check/chat-card.mp4')
    await click('#chatUndo');await p.waitForTimeout(500);await close()
    assert.equal(JSON.parse(fs.readFileSync(folder+'/edit.json')).layers,undefined)
    await click('#openChat');await p.waitForSelector('#chatInput')
    assert.ok((await p.locator('#conversation').textContent()).includes('Test card'))
    await close();await click('#projects');await click('#fromScratch')
    await p.fill('#blankDuration','1');await click('#blankOnly');await hidden();await ready()
    console.log('No-template chat, session, connection, mock response, snapshot, undo, 720x1280 output and local blank creation passed')
},{timeout:16000})

