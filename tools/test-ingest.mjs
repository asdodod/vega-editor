import fs from 'node:fs'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {service} from './local-service.mjs'
import {edit} from '../web/engine.mjs'
import {start,ff,run} from '../media.mjs'

const port=48669,base='http://127.0.0.1:'+port
const dir='tools/check/ingest-'+randomUUID(),gpu=process.env.VEGA_DECODE||'default'
const api=async (name,body={},ok=true,more={})=>{
    const r=await fetch(base+'/'+name,{method:'POST',headers:{'X-Vega':'1',...more},body:Buffer.isBuffer(body)?body:JSON.stringify(body)})
    const data=await r.json()
    if(ok&&!r.ok)throw Error(JSON.stringify(data))
    if(!ok&&r.ok)throw Error('Expected failure '+name)
    return data
}
async function job({job},cancel=false,expectError=false){
    let progress=[]
    for(let i=0;i<900;i++){
        const s=await api('status',{job})
        if(s.done){
            if(expectError){assert.ok(s.error);console.log('Expected failure',s.error.slice(0,85));return s}
            if(s.error)throw Error(s.error)
            return {...s,values:progress}
        }
        if(s.progress>0)progress.push(+s.progress.toFixed(3))
        if(cancel&&s.cancellable&&!s.done)await api('cancel',{job})
        await wait(82)
    }
    throw Error('Timeout '+job)
}
const mp4='tools/check/video-speed.mp4'
if(!fs.existsSync(mp4)||!fs.statSync(mp4).size)await ff(['-f','lavfi','-i','testsrc2=size=1920x1080:rate=60','-f','lavfi','-i','sine=frequency=440:sample_rate=48000','-t',22,'-c:v','libx264','-threads',5,'-preset','ultrafast','-crf',20,'-pix_fmt','yuv420p','-g',90,'-c:a','aac','-movflags','faststart',mp4])
const media=fs.readFileSync(mp4)
const benchmark=[]
for(const native of [true,...process.argv.includes('--compare')?[false]:[]]){
    const folder=dir+(native?'-rust':'-js')
    const proc=await service(port,folder,native)
    try{
        if(native)assert.equal((await api('ping')).engine,'rust')
        assert.equal((await fetch(base+'/list',{method:'POST'})).status,403)
        assert.equal((await fetch(base+'/',{headers:{Origin:'https://external.invalid'}})).status,403)
        for(const test of ['../server.mjs','app.mjs/../server.mjs','server.mjs','file/demo/meta.json','art/%2e%2e/server.mjs'])assert.equal((await fetch(base+'/'+test)).status,404)
        const at=performance.now()
        const result=await job(await api('upload?name='+encodeURIComponent('Пример 1080p60.mp4'),media))
        const ms=Math.round(performance.now()-at)
        const m=result.value,info={native,gpu,ms,steps:[...new Set(result.values)],frames:m.motion.length,levels:m.audio.length}
        console.log(info)
        benchmark.push(info)
        assert.equal(m.w,1920);assert.equal(m.h,1080);assert.equal(m.fps,60)
        assert.equal(m.name,'Пример 1080p60.mp4')
        assert.ok(m.motion.length>=43&&m.audio.length>=86&&m.motion.some(x=>x>.001)&&m.audio.every(x=>x>.025))
        if(!native)continue
        assert.ok(info.steps.length>=2)
        const file=base+'/file/'+m.id+'/source.mp4'
        for(const [range,expected] of [['bytes=10-100',media.subarray(10,101)],['bytes=-40',media.subarray(-40)],['bytes='+(media.length-15)+'-',media.subarray(-15)]]){
            const res=await fetch(file,{headers:{Range:range}})
            assert.equal(res.status,206)
            assert.equal(res.headers.get('Content-Length'),String(expected.length))
            assert.deepEqual(Buffer.from(await res.arrayBuffer()),expected)
        }
        assert.equal((await fetch(file,{headers:{Range:'bytes='+media.length+'-'}})).status,416)
        const source=folder+'/library/'+m.id+'/'
        assert.deepEqual(fs.readdirSync(source).sort(),['cards.jpg','meta.json','source.mp4','thumb.jpg'])
        const o=edit(m,'game')
        await api('save',{id:m.id,edit:o})
        const row={id:m.id,edit:o}
        const {versions}=await api('snapshot',row)
        assert.equal(versions.length,1)
        await api('save',{id:m.id,edit:{...o,cuts:[[0,10],[6,11]]}},false)
        assert.deepEqual((await api('restore',{id:m.id,key:versions[0]})).edit,o)
        assert.deepEqual((await api('load',{id:m.id})).edit,o)
        const models=await api('models')
        assert.ok(Array.isArray(models.models)&&models.models.length)
        console.log('Codex models',models.models.length)
        const probe=await job(await api('export',{...row,edit:{...o,cuts:[[0,1],[3,4]]},quality:720,fps:30}))
        assert.ok(fs.statSync(probe.value.file).size>5000)
        await job(await api('upload?name=invalid',Buffer.from('Not a video')),false,true)
        await job(await api('upload?name=cancel',media),true,true)
        assert.equal(fs.readdirSync(folder+'/library').length,1)
        await ff(['-f','lavfi','-i','testsrc2=size=320x480:rate=24','-t','2','-c:v','libvpx-vp9','-deadline','realtime','-cpu-used','7','upright.webm'],folder)
        const portrait=(await job(await api('upload?name=vertical.webm',fs.readFileSync(folder+'/upright.webm')))).value
        assert.ok(!portrait.sound&&portrait.audio.length===0&&portrait.w===320&&portrait.h===480&&portrait.duration>1.9)
        console.log('Media ranges, project safety, versions, services, cancellation, export and portrait transcoding passed')
    }finally{proc.kill();await once(proc,'exit').catch(()=>{})}
}
fs.writeFileSync('tools/check/import-'+gpu+'.json',JSON.stringify(benchmark,null,2))

