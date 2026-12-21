import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {testPage,testProject} from './test-page.mjs'
import {chat,execute} from '../assistant.mjs'
import {keepPhotos} from '../web/editing.mjs'
import {defaults,draw} from '../web/engine.mjs'
import {metadata,run,render} from '../media.mjs'
process.env.VEGA_NATIVE_TEST='1'
function photo(color){
    const c=createCanvas(300,200),g=c.getContext('2d')
    g.fillStyle=color;g.fillRect(0,0,300,200)
    return c
}
const photos=['#22dd80','#ff427b'].map(photo)
const jpeg=photos.map(v=>v.toDataURL('image/jpeg',.9))
const png=photos.map((v,i)=>({name:'private-name'+i+'.png',mimeType:'image/png',buffer:v.toBuffer('image/png')}))
const cutout=createCanvas(288,288)
const paint=cutout.getContext('2d')
paint.fillStyle='#ff2544';paint.fillRect(88,88,112,112)
const sticker={name:'Transparent.png',mimeType:'image/png',buffer:cutout.toBuffer('image/png')}
const setup=dir=>testProject(dir,'tools/check/sound-test/library/demo','Photos')
await testPage('photos',48688,async({page:p,click,fixture,ready,dir,hidden,close,snap})=>{
    const m=metadata(fixture.folder),o={...defaults(m),cuts:[[0,2],[4,7]]},req={message:'Use photo two',photos:jpeg,frames:true}
    const scratch=path.join(dir,'input-test')
    fs.mkdirSync(scratch)
    const check=async(kind,input,opts)=>{
        assert.equal(kind,'chat');assert.equal(input.attachedPhotos.length,2);assert.ok(input.sampleTimes.length)
        assert.ok(!JSON.stringify(input).includes('base64'))
        const files=await opts.images(scratch)
        assert.equal(files.length,3)
        assert.ok(files[0].endsWith('photo-1.jpg'));assert.ok(files[2].includes('timeline-'))
        assert.deepEqual(fs.readFileSync(files[1]),Buffer.from(jpeg[1].split(',')[1],'base64'))
        return {operations:[{action:'photo',value:2,text:'overlay',x:.22,y:.4,start:1.3,end:3.75}]}
    }
    const result=await chat(fixture.folder,m,o,req,{},check)
    assert.equal(result.edit.sources.length,1)
    assert.equal(result.edit.scenes[0].end,5.75)
    assert.deepEqual(keepPhotos(defaults(m),result.edit).scenes,result.edit.scenes)
    const moved=await chat(fixture.folder,m,result.edit,{message:'Move the photo to the start'}, {},async (kind,input,opts)=>{
        assert.equal(input.timelinePhotos[0].end,3.75)
        assert.ok(!input.attachedPhotos&&!opts.images&&!JSON.stringify(input).includes(result.edit.sources[0].id))
        return {operations:[{action:'move_photo',start:0,end:1,value:1,x:.6,y:.6,text:'fill'}]}
    })
    assert.equal(moved.edit.scenes[0].presentation,'fill')
    assert.equal(moved.edit.scenes[0].start,0)
    const removed=execute(m,moved.edit,{operations:[{action:'remove_photo',value:1}]})
    assert.equal(removed.edit.scenes.length,0);assert.equal(removed.edit.sources.length,1)
    const projectPhotos=()=>fs.readdirSync(fixture.folder).filter(f=>/^source-.*\.jpg$/.test(f))
    assert.equal(projectPhotos().length,1)
    const still=await loadImage(path.join(fixture.folder,projectPhotos()[0]))
    const canvas=photo('black'),ctx=canvas.getContext('2d')
    draw(ctx,photo('black'),m,result.edit,1.8,{images:new Map([[result.edit.sources[0].id,still]])})
    assert.ok(ctx.getImageData(66,80,1,1).data[0]>230)
    const readOnly=await chat(fixture.folder,m,o,{...req,frames:false},{},async()=>({operations:[]}))
    assert.equal(readOnly.edit,null);assert.equal(projectPhotos().length,1)
    await assert.rejects(chat(fixture.folder,m,o,{...req,photos:['not an image']},{}),/JPEG/)
    await assert.rejects(chat(fixture.folder,m,o,{...req,photos:Array(7).fill(jpeg[0])},{}),/6 photos/)
    const bad=await chat(fixture.folder,m,o,{...req,frames:false},{},async()=>({operations:[{action:'photo',value:9,start:0,end:2}]}))
    assert.equal(bad.edit,null);assert.equal(projectPhotos().length,1)
    console.log('Model input verified, referenced images only, optional frames, source times and validation')
    await click('.projectBody');await ready()
    await click('#openChat');await p.waitForSelector('#chatInput')
    async function choose(selector,files){
        const [picker]=await Promise.all([p.waitForEvent('filechooser'),click(selector)])
        assert.ok(picker.isMultiple())
        await picker.setFiles(files)
    }
    await choose('#attachFiles',png[0]);await p.waitForSelector('#photoTray img')
    const photoEvent=async(type)=>p.evaluate(({type,data})=>{
        const dt=new DataTransfer(),bytes=Uint8Array.from(atob(data.split(',')[1]),c=>c.charCodeAt(0))
        dt.items.add(new File([bytes],'ref.jpg',{type:'image/jpeg'}))
        const el=document.querySelector('#chatInput'),init={bubbles:true,cancelable:true,dataTransfer:dt,clipboardData:dt}
        if(type==='drop')el.dispatchEvent(new DragEvent('dragover',init))
        el.dispatchEvent(type==='drop'?new DragEvent(type,init):new ClipboardEvent(type,init))
    },{type,data:jpeg[1]})
    await photoEvent('paste');await p.waitForSelector('#photoTray div:nth-child(2)')
    await photoEvent('drop');await p.waitForSelector('#photoTray div:nth-child(3)')
    await click('#photoTray div:first-child .photoOpen')
    await p.waitForSelector('.photoZoom[open]')
    await click('.photoZoom button:has-text("Move later")')
    assert.equal(await p.textContent('.photoZoom strong'),'Photo 2 of 3')
    await p.keyboard.press('Alt+ArrowLeft')
    assert.equal(await p.textContent('.photoZoom strong'),'Photo 1 of 3')
    await p.keyboard.press('Escape')
    await p.waitForSelector('.photoZoom',{state:'detached'})
    await click('#photoTray div:first-child .photoRemove')
    assert.equal(await p.locator('#photoTray img').count(),2)
    await p.setInputFiles('#chatFiles',{name:'bad.xyz',mimeType:'application/x-test',buffer:Buffer.from('bad')})
    await p.waitForSelector('#fileTray button')
    await click('#fileTray button')
    await p.setInputFiles('#chatFiles',png[0]);await p.waitForSelector('#photoTray div:nth-child(3)')
    await p.fill('#chatInput','Use image 2 at the end.')
    await snap('chat-attachments')
    let sent,attempt=0
    await p.route('**/chat',async route=>{
        const data=route.request().postDataJSON()
        if(data.localPhotos)return route.continue()
        sent=data
        assert.equal(data.photos.length,3)
        assert.ok(!route.request().postData().includes('private-name'))
        await route.fulfill({json:{job:'mock'}})
    })
    await p.route('**/status',async r=>{
        if(r.request().postDataJSON().job!=='mock')return r.continue()
        if(!attempt++)return r.fulfill({json:{done:true,error:'Test retry'}})
        const value=await chat(fixture.folder,m,sent.edit,sent,{},async()=>({reply:'Placed at the end.',operations:[{action:'photo',text:'fill',value:2,start:4,end:6}]}))
        await r.fulfill({json:{done:true,value}})
    })
    await click('#sendChat');await p.waitForSelector('#chatError:visible')
    assert.equal(await p.inputValue('#chatInput'),'Use image 2 at the end.')
    assert.equal(await p.locator('#photoTray img').count(),3)
    await click('#sendChat');await p.waitForSelector('#chatUndo')
    assert.equal(await p.locator('#photoTray img').count(),0)
    assert.equal(await p.evaluate(()=>JSON.stringify(localStorage).includes('base64')),false)
    await p.waitForFunction(()=>{
        const c=document.querySelector('#chatFrame')
        return c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data[0]>238
    })
    assert.equal(attempt,2)
    await click('#chatUndo');await close()
    await click('#projects');await click('#fromScratch')
    await p.fill('#blankDuration','2')
    await p.selectOption('#blankShape','portrait')
    await p.setInputFiles('#chatFiles',png);await p.waitForSelector('#photoTray div:nth-child(2)')
    for(const [width,height] of [[1280,720],[944,560],[830,470],[640,650],[1440,900]]){
        await p.setViewportSize({width,height})
        await p.fill('#chatInput','Type\n'.repeat(25))
        await p.waitForTimeout(125)
        const dims=await p.evaluate(()=>{
            const rect=id=>document.getElementById(id).getBoundingClientRect()
            const d=rect('dialog')
            return {textarea:rect('chatInput').height,visible:['insertPhotos','chatInput','sendChat','photoTray'].every(id=>{const box=rect(id);return box.bottom<=d.bottom+1&&box.top>=d.top-1&&box.right<=d.right+1})}
        })
        assert.ok(dims.visible&&dims.textarea>=48,JSON.stringify({dims,width,height}))
    }
    await p.fill('#chatInput','');await click('#insertPhotos');await hidden();await ready()
    await p.waitForTimeout(500)
    const id=await p.evaluate(()=>localStorage.project),folder=path.join(dir,'library',id)
    const stored=JSON.parse(fs.readFileSync(path.join(folder,'edit.json')))
    assert.equal(stored.scenes.length,2);assert.equal(stored.scenes[1].start,1);assert.equal(stored.scenes[1].end,2)
    assert.equal(attempt,2)
    const file=await p.evaluate(async({id,edit})=>{
        const api=(name,data)=>fetch('/'+name,{method:'POST',headers:{'X-Vega':'1'},body:JSON.stringify(data)}).then(r=>r.json())
        const {job}=await api('export',{id,edit,quality:720,fps:30})
        for(let i=0;i<180;i++){
            const r=await api('status',{job})
            if(r.error)throw Error(r.error)
            if(r.done)return r.value.file
            await new Promise(f=>setTimeout(f,200))
        }
        throw Error('Export timeout')
    },{id,edit:stored})
    for(const [index,t] of [.5,1.5].entries()){
        const frame=path.resolve(dir,'out-'+index+'.png')
        await run('ffmpeg',['-loglevel','error','-ss',t,'-i',file,'-frames:v',1,frame])
        const f=await loadImage(frame)
        assert.equal(f.width,720);assert.equal(f.height,1280)
        ctx.drawImage(f,0,0,300,200)
        const [r,g]=ctx.getImageData(150,100,1,1).data
        assert.ok(index===0?g-r>140:r-g>140)
    }
    console.log('Picker, paste, drop, removal, failed request retry, undo, local slideshow and 720×1280 MP4 color frames passed')
    await click('#projects')
    const local=[]
    p.on('request',r=>{if(r.method()==='POST')local.push(new URL(r.url()).pathname)})
    await choose('#loadVideo',[sticker,png[0]])
    await p.waitForSelector('#pieceDisplay');await hidden();await ready()
    await p.waitForFunction(()=>document.querySelector('.pieceThumb')?.naturalWidth===288)
    const photoID=await p.evaluate(()=>localStorage.project),photoDir=path.resolve(dir,'library',photoID)
    const project=metadata(photoDir),value=JSON.parse(fs.readFileSync(photoDir+'/edit.json'))
    assert.equal(project.duration,6);assert.equal(project.w,project.h)
    assert.equal(value.sources[0].png,true);assert.equal(value.sources[1].png,false)
    assert.deepEqual(value.scenes.map(s=>[s.start,s.end]),[[0,3],[3,6]])
    assert.ok(local.includes('/photos')&&!local.some(k=>['/chat','/codex'].includes(k)))
    await snap('photo-only')
    const dest=path.resolve(dir,'Exports','transparent.mp4'),frame=path.resolve(dir,'alpha.png')
    await render(photoDir,value,dest,720,30,()=>{},{})
    await run('ffmpeg',['-loglevel','error','-ss','0.7','-i',dest,'-frames:v','1',frame])
    const im=await loadImage(frame)
    ctx.drawImage(im,0,0,300,200)
    const center=ctx.getImageData(150,100,1,1).data,corner=ctx.getImageData(50,50,1,1).data
    assert.ok(center[0]>220&&center[1]<65)
    assert.ok(corner[0]<50&&corner[1]<50&&corner[2]<50)
    await click('#projects')
    await p.waitForSelector('[data-id="'+photoID+'"] .projectThumb[style*=".png"]')
    await click('[data-id="'+photoID+'"] .projectBody');await ready()
    await p.waitForSelector('.piece[data-piece=scenes]')
    assert.equal(await p.locator('.piece[data-piece=scenes]').count(),2)
    console.log('Photo-only project, local route, transparent PNG pixels in MP4, cover and reopen passed')
},{setup,before:async p=>{
    await p.emulateMedia({colorScheme:'dark'})
    await p.route('**/connection',r=>r.fulfill({json:{signedIn:true,astra:true}}))
},timeout:20000})
