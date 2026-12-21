import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createCanvas} from '@napi-rs/canvas'
import {testPage,testProject} from './test-page.mjs'
import {adjustPiece} from '../web/layers.mjs'
import {defaults,draw} from '../web/engine.mjs'
import {titles} from '../web/titles.mjs'
import {validate} from '../media.mjs'
process.env.VEGA_NATIVE_TEST='1'
const setup=dir=>testProject(dir,'tools/check/sound-test/library/demo','Timeline')
const canvas=createCanvas(450,800),g=canvas.getContext('2d')
const photo=createCanvas(960,540),c=photo.getContext('2d')
c.fillStyle='#5d51ad';c.fillRect(0,0,960,540)
c.fillStyle='#e7dcfc';c.font='bold 72px Arial';c.fillText('Vega',400,290)
const media={name:'Photo.png',mimeType:'image/png',buffer:photo.toBuffer('image/png')}
const o={cuts:[[0,2],[4,7]],layers:[{start:.5,end:1.5}]}
assert.deepEqual(adjustPiece(o,'layers',0,1,2).layers,[{start:1,end:2}])
assert.deepEqual(adjustPiece(o,'layers',0,2,3.5).layers,[{start:4,end:5.5}])
assert.deepEqual(adjustPiece(o,'layers',0,1,3.5).layers,[{start:1,end:5.5}])
await testPage('layer-editing',48689,async({page:p,click,fixture,ready,hidden,snap})=>{
    const m=fixture.m,hashes=new Set()
    for(const [style,label,color] of titles){
        const value=validate(m,{...defaults(m),layers:[{kind:'text',text:'Hello · Мир',style,color,x:.5,y:.4,start:0,end:2,size:10}]})
        draw(g,photo,m,value,.46)
        hashes.add(canvas.toDataURL())
    }
    assert.ok(hashes.size===titles.length)
    const saved=()=>JSON.parse(fs.readFileSync(fixture.folder+'/edit.json'))
    await click('.projectBody');await ready()
    await click('#tab-media')
    for(const [id,label] of [['mediaAudio','Import audio'],['pickPhotos','Add photos'],['makeTitle','Add text']]){
        assert.equal((await p.locator('#'+id).innerText()).trim(),label)
    }
    for(const [id,expect] of [['mediaAudio','audioPick'],['pickPhotos','photoPick']]){
        const [file]=await Promise.all([p.waitForEvent('filechooser'),click('#'+id)])
        assert.equal(await file.element().getAttribute('id'),expect)
    }
    await snap('media-tools')
    await p.setInputFiles('#photoPick',media)
    await p.waitForSelector('.piece[data-piece=scenes]');await hidden()
    await p.selectOption('#pieceDisplay','overlay')
    await click('#savePiece')
    await p.waitForTimeout(360)
    assert.equal(saved().scenes[0].presentation,'overlay')
    await click('#addTitle')
    await p.fill('#layerText','One more try')
    await click('#sampleText-impact')
    await p.waitForTimeout(560)
    const stage=await p.locator('#canvas').boundingBox()
    const drag=async(x,y,dx,dy)=>{
        await p.mouse.move(x,y)
        await p.mouse.down()
        await p.mouse.move(x+dx,y+dy,{steps:12})
        await p.mouse.up()
        await p.waitForTimeout(330)
    }
    await drag(stage.x+stage.width*.5,stage.y+stage.height*.5,0,-stage.height*.18)
    await click('#savePiece')
    await p.waitForSelector('.piece[data-piece=layers]')
    await snap('title-placed')
    const first=saved().layers[0]
    assert.equal(first.style,'impact');assert.equal(first.text,'One more try')
    assert.ok(Math.abs(first.y-.32)<.012,'Title move '+first.y)
    const piece=p.locator('.piece[data-piece=layers]')
    let box=await piece.boundingBox()
    await drag(box.x+box.width*.5,box.y+box.height*.5,90,0)
    const second=saved().layers[0]
    assert.ok(second.start>first.start+.32,'Drag to move')
    assert.ok(Math.abs(second.end-second.start-3)<.02)
    box=await piece.boundingBox()
    await drag(box.x+box.width-4,box.y+box.height*.5,-75,0)
    assert.ok(saved().layers[0].end<second.end-.3,'Drag to trim')
    await click('#deletePiece');await p.waitForTimeout(320)
    assert.equal(saved().layers?.length,0);assert.equal(saved().scenes.length,1)
    await click('#undo');await p.waitForTimeout(350)
    assert.equal(saved().layers.length,1)
    await p.reload();await click('.projectBody');await ready()
    await p.waitForSelector('.piece[data-piece=layers]')
    await click('.piece[data-piece=scenes]');await p.waitForSelector('#pieceDisplay')
    await snap('photo-placed')
    await click('#editDetails');await p.waitForSelector('#scenePlacement');assert.equal(await p.inputValue('#scenePlacement'),'overlay')
    await click('#close');await hidden()
    await p.emulateMedia({colorScheme:'light'})
    for(const [width,height] of [[1920,1032],[1024,670],[890,600],[1440,900]]){
        await p.setViewportSize({width,height});await p.waitForTimeout(300)
        const rect=await p.evaluate(()=>{
            const r=id=>document.getElementById(id).getBoundingClientRect()
            return {left:r('split').left,right:r('workText').right,edge:r('timeline').right,height:r('canvas').height,end:r('zooms').bottom,bottom:r('timeline').bottom}
        })
        assert.ok(rect.right<rect.edge&&rect.height>=100&&rect.end<=rect.bottom+1,JSON.stringify({width,height,rect}))
    }
    await p.evaluate(()=>{
        const el=document.querySelector('#tracks'),r=el.getBoundingClientRect(),dt=new DataTransfer()
        const c=document.createElement('canvas');c.width=300;c.height=250
        const g=c.getContext('2d');g.fillStyle='#ffaa55';g.fillRect(0,0,300,250)
        const b=Uint8Array.from(atob(c.toDataURL().split(',')[1]),ch=>ch.charCodeAt(0))
        dt.items.add(new File([b],'photo.png',{type:'image/png'}))
        el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt,clientX:r.x+.6*r.width,clientY:r.y+52}))
    })
    await p.waitForFunction(()=>document.querySelectorAll('.piece[data-piece=scenes]').length===2)
    await p.waitForTimeout(340)
    assert.ok(Math.abs(saved().scenes[1].start-4.2)<.04,'Drop timestamp')
    await snap('timeline-photos-light')
    await p.keyboard.press('Delete');await p.waitForTimeout(300)
    assert.equal(saved().scenes.length,1)
    console.log('Eight styles, direct placement, moving, trimming, undo, reopening, editing, toolbar bounds and file drop passed')
},{setup,before:async p=>p.emulateMedia({colorScheme:'dark'}),timeout:15000})
