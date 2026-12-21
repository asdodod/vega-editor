import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import {randomUUID} from 'node:crypto'
import {start,run,ffargs} from './media.mjs'
const flags=['-protocol_whitelist','file','-format_whitelist','mov,matroska,webm,avi,mpegts,mpeg,flv,asf']
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const videoExt=/\.(mp4|mov|mkv|webm|m4v|avi|mpg|mpeg|wmv|ts)$/i

// Only an explicit file path pasted by the user in Vega's local attachment UI.
// This route never consumes model output or chat history. Other folders use the file picker.
export function localVideoPath(value){
    const error=()=>{throw Error('Choose a local video using Attach video. Pasted paths work in Videos, Downloads, Desktop and Documents.')}
    if(typeof value!=='string'||!videoExt.test(value)||!/^([A-Za-z]):[\\/]/.test(value)||/[:\x00-\x1f]/.test(value.slice(2)))error()
    const input=path.resolve(value)
    const relative=path.relative(os.homedir(),input)
    if(!/^(Videos|Downloads|Desktop|Documents)[\\/]/i.test(relative))error()
    let current=os.homedir()
    for(const name of relative.split(path.sep)){
        current=path.join(current,name)
        const info=fs.lstatSync(current,{throwIfNoEntry:false})
        if(!info||info.isSymbolicLink())error()
    }
    if(!fs.statSync(input).isFile())error()
    return input
}
async function probe(input,dir){
    const data=JSON.parse(await run('ffprobe',['-v','error',...flags,'-select_streams','V:0','-show_entries','stream=codec_name,pix_fmt,width,height,duration:stream_side_data=rotation:format=duration','-of','json',input],dir))
    const v=data.streams?.[0]
    const duration=Number(v?.duration)||Number(data.format?.duration)||0
    if(!v||!Number.isFinite(duration)||duration<.01||duration>14400||v.width<2||v.height<2||v.width*v.height>33554432)throw Error('Use a video shorter than four hours.')
    return {...v,duration}
}
export async function decodeOverlay(dir,data,state={},fromPath=false){
    const key=fromPath?randomUUID():data.key
    if(!uuid.test(key))throw Error('Invalid video reference.')
    const input=fromPath?localVideoPath(data.path):'overlay-'+key+'.upload'
    const output='overlay-'+key+'.mp4',part=output+'.part.mp4'
    let cancelled=false,proc
    state.cancel=()=>{cancelled=true;proc?.kill()}
    try{
        const source=await probe(input,dir)
        const copy=source.codec_name==='h264'&&source.pix_fmt==='yuv420p'&&Math.max(source.width,source.height)<=1920&&!source.side_data_list?.some(r=>r.rotation)
        const stats=fs.statfsSync(dir)
        const room=stats.bsize*stats.bavail-180e6
        if(room<Math.min(fs.statSync(path.resolve(dir,input)).size,2e9))throw Error('Free space before adding a video overlay.')
        if(cancelled)throw Error('Import cancelled.')
        const transcode=['-vf','scale=1920:1080:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=bicubic,setsar=1','-c:v','libx264','-preset','veryfast','-threads','4','-crf','17','-pix_fmt','yuv420p']
        state.detail='Preparing an editable video layer on this PC…'
        proc=start('ffmpeg',[...ffargs.slice(0,4),...flags,'-nostdin','-i',input,'-map','0:V:0','-an','-sn','-dn','-map_metadata','-1','-map_chapters','-1',
            ...(copy?['-c:v','copy']:transcode),'-movflags','+faststart','-fs',room,'-progress','pipe:1',part],dir)
        proc.stdin.end()
        proc.stdout.on('data',buf=>{
            const us=Number(buf.toString().match(/out_time_us=(\d+)/)?.[1])
            if(us)state.progress=Math.min(.98,us/1e6/source.duration)
        })
        await proc.done
        const v=await probe(part,dir)
        if(cancelled)throw Error('Import cancelled.')
        if(v.duration<source.duration-.25)throw Error('Incomplete overlay. Check available disk space.')
        const file=path.join(dir,output)
        if(fs.existsSync(file))throw Error('The video is already in this project.')
        fs.renameSync(path.join(dir,part),file)
        return {id:key,name:String(fromPath?path.basename(input):data.name||'Video').trim().slice(0,110),duration:v.duration,w:v.width,h:v.height}
    }catch(err){
        if(cancelled)throw Error('Import cancelled.')
        if(/Invalid data|Error opening|Invalid argument|whitelist|Unknown decoder/i.test(err.message))throw Error('This video cannot be read. Try MP4, MOV or WebM.')
        throw err
    }finally{
        delete state.cancel
        fs.rmSync(path.join(dir,part),{force:true})
        if(!fromPath)fs.rmSync(path.join(dir,input),{force:true})
    }
}
