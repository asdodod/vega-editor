import {createCanvas,ImageData} from '@napi-rs/canvas'
import {videoLayers,overlaySeconds} from './web/effects.mjs'

// Keep one scaled frame per active input. A long cut seeks directly instead of
// decoding all the missing time, and backpressure bounds the decoder queues.
async function* frames(proc,w,h){
    const buffer=new Uint8ClampedArray(w*h*4)
    const canvas=createCanvas(w,h),g=canvas.getContext('2d')
    let used=0
    for await(const block of proc.stdout){
        let at=0
        while(at<block.length){
            const count=Math.min(buffer.length-used,block.length-at)
            buffer.set(block.subarray(at,at+count),used)
            used+=count;at+=count
            if(used===buffer.length){
                g.putImageData(new ImageData(buffer,w,h),0,0)
                used=0;yield canvas
            }
        }
    }
    await proc.done
}
export function overlayDecoder(o,assets,job,fps,quality){
    const layers=videoLayers(o)
    if(!layers.size)return null
    const current=new Map()
    assets.videos=new Map()
    function drop(key){
        const prev=current.get(key)
        if(!prev)return
        prev.proc.kill();prev.proc.stdout.destroy()
        current.delete(key);assets.videos.delete(key)
    }
    async function advance(key,{effect:e,ref},t){
        const at=overlaySeconds(e,t)
        if(t<e.start||t>=e.end||at>=ref.duration){drop(key);return}
        const target=Math.floor(at*fps+.00001)
        let feed=current.get(key)
        if(feed&&(target<feed.index||target>feed.index+fps*.5)){drop(key);feed=null}
        if(!feed){
            const k=Math.min(1,Math.min(1440,quality*1.5)/Math.max(ref.w,ref.h))
            const w=2*Math.max(1,Math.round(ref.w*k/2)),h=2*Math.max(1,Math.round(ref.h*k/2))
            const proc=job.spawn(['-threads','2','-ss',target/fps,'-i','overlay-'+ref.id+'.mp4','-an','-vf',
                'fps='+fps+':start_time=0:eof_action=pass,scale='+w+':'+h+',tpad=stop_mode=clone:stop=3',
                '-pix_fmt','rgba','-f','rawvideo','pipe:1'])
            proc.stdin.end()
            feed={proc,stream:frames(proc,w,h),index:target-1}
            current.set(key,feed)
        }
        while(feed.index<target){
            const {done,value}=await feed.stream.next()
            if(done)throw Error('A video overlay ended early. Check the source and trim points.')
            assets.videos.set(key,value)
            feed.index++
        }
    }
    return async t=>{
        let count=0
        for(const [key,value] of layers){
            if(t>=value.effect.start&&t<value.effect.end&&++count>4)throw Error('Use up to four simultaneous video overlays.')
            await advance(key,value,t)
        }
    }
}
