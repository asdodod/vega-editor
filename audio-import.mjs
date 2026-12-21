import path from 'node:path'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {pipeline} from 'node:stream/promises'
import {start,run,project,ffargs} from './media.mjs'

const sampleRate=48000
const inputFlags=['-protocol_whitelist','file','-format_whitelist','wav,mp3,flac,ogg,aac,mov,matroska,webm,aiff,asf,ape,ac3,amr,mpc,mpeg,mpegts']
export async function storeAudio(req,params,overlay=false){
    const id=params.get('id'),dir=project(id),size=Number(req.headers['content-length'])
    if(!fs.existsSync(path.join(dir,'meta.json')))throw Error('Open a project before adding media.')
    if(!Number.isSafeInteger(size)||size<1||size>2147483648)throw Error('Choose a file up to 2 GB.')
    const space=fs.statfsSync(dir)
    if(space.bavail*space.bsize<size+250e6)throw Error('Not enough space to import media.')
    const key=randomUUID(),file=path.join(dir,(overlay?'overlay-':'audio-')+key+'.upload')
    try{
        await pipeline(req,fs.createWriteStream(file,{flags:'wx'}))
        if(fs.statSync(file).size!==size)throw Error('Incomplete upload.')
        return {id,key,name:params.get('name')}
    }catch(err){fs.rmSync(file,{force:true});throw err}
}
// The browser never supplies a file path. Only the fresh ID from this upload is decoded.
export async function decodeAudio(dir,{key,name,web=false},state={}){
    const maxDuration=web?15*60:4*3600
    if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(key))throw Error('Invalid audio reference.')
    const input='audio-'+key+'.upload',target='music-'+key+'.wav',part=target+'.part'
    const file=path.join(dir,part)
    let cancelled=false,proc
    state.cancel=()=>{cancelled=true;proc?.kill()}
    try{
        const probe=JSON.parse(await run('ffprobe',['-v','error',...inputFlags,'-select_streams','a:0','-show_entries','stream=codec_type,duration:format=duration','-of','json',input],dir).catch(()=>'{}'))
        if(!probe.streams?.length)throw Error('No readable audio. Try MP3, WAV, M4A, FLAC, OGG or a video with sound.')
        const estimate=Number(probe.streams[0].duration)||Number(probe.format?.duration)||0
        if(estimate>maxDuration)throw Error(web?'Choose a web track under 15 minutes.':'Choose a track shorter than four hours.')
        const space=fs.statfsSync(dir),available=space.bavail*space.bsize-150e6
        if(available<Math.max(estimate,.01)*sampleRate*4)throw Error('Not enough free space for the audio track.')
        if(cancelled)throw Error('Import cancelled.')
        state.detail='Reading audio on this PC…'
        proc=start('ffmpeg',[...ffargs.slice(0,4),...inputFlags,'-nostdin','-i',input,'-map','0:a:0','-vn','-sn','-dn','-map_metadata','-1','-ar',sampleRate,'-ac',2,'-c:a','pcm_s16le','-fflags','+bitexact','-t',maxDuration+1,'-fs',Math.min(available,4*sampleRate*(maxDuration+1)+44),'-f','wav','-progress','pipe:1',part],dir)
        proc.stdin.end()
        proc.stdout.on('data',buf=>{
            const p=Number(buf.toString().match(/out_time_us=(\d+)/)?.[1])
            if(p&&estimate>0)state.progress=Math.min(.8,.8*p/1e6/estimate)
        })
        await proc.done
        if(cancelled)throw Error('Import cancelled.')
        const bytes=fs.statSync(file).size
        if(bytes>=available-8192)throw Error('Not enough space to finish decoding the track.')
        const samples=(bytes-44)/4,duration=samples/sampleRate
        if(duration<.01||duration>maxDuration||!Number.isInteger(samples))throw Error('Check the duration of this track.')
        state.detail='Drawing the waveform…'
        const n=Math.min(4096,Math.max(32,Math.ceil(duration*100)))
        const peaks=new Float32Array(n)
        let at=0,peak=0
        for await(const b of fs.createReadStream(file,{start:44,highWaterMark:262144})){
            if(cancelled)throw Error('Import cancelled.')
            const values=new Int16Array(b.buffer,b.byteOffset,b.length/2)
            for(let i=0;i<values.length;i+=2,at++){
                const j=Math.floor(at*n/samples),v=Math.max(Math.abs(values[i]),Math.abs(values[i+1]))
                if(v>peaks[j])peaks[j]=v
                if(v>peak)peak=v
            }
            state.progress=.8+.19*at/samples
        }
        if(cancelled)throw Error('Import cancelled.')
        fs.renameSync(file,path.join(dir,target))
        return {id:key,name:String(name||'Track').replace(/[\u0000-\u001f]/g,' ').trim().slice(0,100)||'Track',duration,peaks:Array.from(peaks,p=>Math.round(255*Math.sqrt(p/Math.max(1,peak))))}
    }catch(err){
        if(cancelled)throw Error('Import cancelled.')
        if(proc&&/ffmpeg|Error opening|Decoding error/i.test(err.message))throw Error('Could not decode this audio. Try a WAV or MP3 file.')
        throw err
    }finally{
        delete state.cancel
        for(const p of [input,part])fs.rmSync(path.join(dir,p),{force:true})
    }
}
