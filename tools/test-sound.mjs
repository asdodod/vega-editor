import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {catalogue} from '../web/assets.mjs'
import {exportClock} from '../audio.mjs'
import {defaults} from '../web/engine.mjs'
import {soundPlan} from '../web/mixer.mjs'
process.env.VEGA_DATA='tools/check/sound-test'
const {library,run,ff,save,prepare,render,saveAsset,exportsDir}=await import('../media.mjs')
const dir=path.join(library,'demo')
fs.mkdirSync(dir,{recursive:true})
await ff(['-f','lavfi','-i','testsrc2=size=480x270:rate=25:duration=7','-f','lavfi','-i','sine=frequency=660:duration=7:sample_rate=44100','-c:a','aac','-c:v','libx264','-preset','veryfast','source.mp4'],dir)
const meta=await prepare(dir,'Test track'),o=defaults(meta)
o.cuts=[[.711,1.392],[1.7,2.03],[2.399,4.27],[6.019,7]]
const probe=async file=>JSON.parse(await run('ffprobe',['-loglevel','error','-show_streams','-of','json',file],dir))
o.sounds=[{id:'done',start:1.45,volume:100},{id:'drop',start:2.4,volume:52}]
o.music='dawn';o.musicVolume=30
assert.equal(soundPlan(meta,o).cues.length,1)
const check=async (file,t,opt,fps)=>{
    const {streams}=await probe(file)
    assert.equal(streams.length,2)
    const a=streams.find(s=>s.codec_type==='audio'),v=streams.find(s=>s.codec_type==='video')
    assert.equal(a.sample_rate,'48000')
    assert.equal(a.channels,2)
    assert.ok(Math.abs(+a.duration-t)<.022)
    assert.equal(+v.nb_frames,exportClock(opt,fps).frames)
    console.log(file,a.duration,v.duration,v.nb_frames)
}
for(const [name,opts,fps] of [['mix',o,30],['muted',{...o,volume:0,pad:8,wallpaper:'daybreak'},60],['clean',{...o,music:null,sounds:[]},60]]){
    await render(dir,opts,name+'.mp4',720,fps)
    await check(name+'.mp4',exportClock(o,fps).d,opts,fps)
}
save(dir,'meta',{...meta,sound:false})
const only={...o,music:null}
await render(dir,only,'effect.mp4',720,30)
const x=await run('ffmpeg',['-i','effect.mp4','-vn','-af','silencedetect=n=-45dB:d=0.04,ametadata=mode=print:file=-','-f','null','-'],dir)
const hit=Number(x.match(/silence_end=(\d+(?:\.\d+)?)/)?.[1])
assert.ok(Math.abs(hit-1.012)<.026,'Sound hit at '+hit)
console.log('Cut-anchored sound starts at',hit)
for(const item of catalogue.filter(x=>x.duration))assert.ok(fs.statSync('web/sound/'+item.id+'.wav').size>2000)
const {file}=await saveAsset('click')
assert.ok(fs.readFileSync(file).equals(fs.readFileSync('web/sound/click.wav')))
const state={}
const cancelled=saveAsset('iris',state)
setTimeout(()=>state.cancel?.(),300)
await assert.rejects(cancelled,/cancelled/)
assert.ok(!fs.readdirSync(exportsDir).some(n=>n.includes('.part.')))
for(const key of ['title','iris']){
    const {file}=await saveAsset(key)
    const {streams:[v]}=await probe(file)
    assert.equal(v.width,1920);assert.equal(v.height,1080);assert.equal(+v.nb_frames,key==='title'?210:720)
    console.log(key,'saved',v.duration)
}
console.log('Sound plans, exact audio timing, 30/60fps, cancellation, WAV & MP4 passed.')

