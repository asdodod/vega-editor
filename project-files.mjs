import path from 'node:path'
import fs from 'node:fs'
import {randomUUID} from 'node:crypto'
import {loadImage} from '@napi-rs/canvas'
import {findAsset} from './web/assets.mjs'
import {subtitles} from './web/transcript.mjs'
import {clockAt} from './web/engine.mjs'
import {sourceFile} from './web/editing.mjs'

const key=k=>typeof k==='string'&&/^[a-f0-9-]{36}$/.test(k)
const str=(s,n)=>s===undefined||typeof s==='string'&&s.length<=n
const num=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b
const optional=(v,a,b)=>v===undefined||num(v,a,b)
const array=(a,n,fn)=>a===undefined||Array.isArray(a)&&a.length<=n&&a.every(fn)
import {validateEffects} from './web/effects.mjs'
export function validateExtras(m,o){
    validateEffects(m,o)
    if(!array(o.audioClips,64,c=>c&&(findAsset(c.id)?.type==='music'||typeof c.id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(c.id))&&str(c.name,120)&&
        num(c.duration,.01,14400)&&num(c.at,0,86400)&&num(c.offset,0,14400)&&num(c.length,.01,86400)&&
        num(c.volume,0,200)&&optional(c.fadeIn,0,60)&&optional(c.fadeOut,0,60)&&
        ['muted','loop','duck'].every(k=>c[k]===undefined||typeof c[k]==='boolean')&&
        (c.loop||c.offset+c.length<=c.duration+.001)&&array(c.peaks,4096,v=>num(v,0,255)))){
        throw Error('Check the audio track and trim points.')
    }
    if(o.music&&findAsset(o.music)?.type!=='music'||o.wallpaper&&findAsset(o.wallpaper)?.type!=='background'||
        !array(o.sounds,1000,c=>findAsset(c.id)?.type==='sound'&&num(c.start,0,m.duration)&&num(c.volume,0,100)&&
            num(c.offset??0,0,findAsset(c.id).duration)&&num(c.length??findAsset(c.id).duration,.001,findAsset(c.id).duration-(c.offset??0)+.001))||
        !optional(o.musicVolume,0,100)||!optional(o.clickVolume,0,100))throw Error('Check the background, music and sound effects.')
    if(!array(o.importedWords,45000,([a,b,t],i,list)=>num(a,i?list[i-1][0]:0,m.duration)&&num(b,a,m.duration+.001)&&typeof t==='string'&&t.length<=120))throw Error('Invalid subtitle timing.')
    if(o.corrections&&(typeof o.corrections!=='object'||!Object.entries(o.corrections).every(([i,s])=>/^\d{1,6}$/.test(i)&&str(s,150))))throw Error('Invalid transcript correction.')
    if(!array(o.layers,120,c=>['text','dot','box'].includes(c.kind)&&num(c.start,0,m.duration)&&num(c.end,c.start+.01,m.duration+.001)&&num(c.x,0,1)&&num(c.y,0,1)&&num(c.size,1,100)&&typeof c.text==='string'&&str(c.text,300)&&/^#[a-f0-9]{6}$/i.test(c.color)))throw Error('Invalid graphic layer.')
    if(!array(o.chapters,100,c=>num(c.start,0,m.duration)&&str(c.title,130)&&c.title?.length>0))throw Error('Invalid chapter.')
    if(!array(o.sources,30,a=>key(a.id)&&str(a.label,128)&&str(a.note,520)))throw Error('Invalid source image.')
    if(!array(o.scenes,200,s=>['title','chapter','source','stat','detail','quote','focus','cards','game'].includes(s.kind)&&num(s.start,0,m.duration)&&num(s.end,s.start+.01,m.duration+.001)&&
            str(s.text,220)&&str(s.subtitle,128)&&str(s.label,128)&&num(s.x,0,1)&&num(s.y,0,1)&&
            optional(s.scale,1,3)&&optional(s.photoScale,.025,1)&&array(s.examples,5,t=>num(t,0,m.duration))&&
            (s.kind!=='source'||key(s.asset)&&o.sources?.some(a=>a.id===s.asset)&&
                (s.presentation===undefined||['fit','fill','overlay'].includes(s.presentation)))&&
            (s.kind!=='cards'||s.examples?.length>=2)&&
            (!s.mark||s.mark.length===4&&array(s.mark,4,n=>num(n,0,1))&&s.mark[2]>s.mark[0]&&s.mark[3]>s.mark[1])))throw Error('Invalid scene. Check the source and timing.')
    if(!optional(o.captionSize,45,180)||!optional(o.captionY,5,95)||!optional(o.captionWords,1,14)||!str(o.journalTitle,100)||!str(o.journalSub,100)||
        o.captionColor!==undefined&&!/^#[a-fA-F0-9]{6}$/.test(o.captionColor))throw Error('Invalid caption settings.')
    return o
}
export async function photoBytes(data){
    if(typeof data!=='string'||data.length>3950000||!/^data:image\/(jpeg|png);base64,[a-zA-Z0-9+/=]{32,}$/.test(data))throw Error('Choose a smaller JPEG or PNG image.')
    const bytes=Buffer.from(data.slice(data.indexOf(',')+1),'base64')
    if(data.startsWith('data:image/png;')){
        if(bytes.length<33||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.readUInt32BE(16)*bytes.readUInt32BE(20)>8200000)throw Error('Choose a readable PNG under 8 megapixels.')
    }else if(bytes[0]!==255||bytes[1]!==216)throw Error('Choose a readable image.')
    const image=await loadImage(bytes)
    if(image.width*image.height>8200000)throw Error('Maximum 8 megapixels per source.')
    return bytes
}
export async function addSource(dir,jpeg){
    const bytes=await photoBytes(jpeg)
    const ref={id:randomUUID()}
    if(bytes[0]===137)ref.png=true
    fs.writeFileSync(path.join(dir,sourceFile(ref)),bytes,{flag:'wx'})
    return ref
}
export function chapterText(o){
    const out=[]
    let prev=-1
    for(const s of [...o.chapters||[]].sort((a,b)=>a.start-b.start)){
        if(!o.cuts.some(([a,b])=>s.start>=a&&s.start<b))continue
        const n=Math.floor(clockAt(o.cuts,s.start)+.0001)
        if(n<=prev)continue
        prev=n
        const fields=[Math.floor(n/60)%60,n%60]
        if(n>=3600)fields.unshift(Math.floor(n/3600))
        out.push(fields.map(x=>String(x).padStart(2,'0')).join(':')+' '+s.title.replace(/\s+/g,' ').trim())
    }
    return out.join('\n')
}
export function sidecar(dir,m,o,kind,name='Vega-'+Date.now()){
    let value,ext
    if(kind==='srt'){ext='.srt';value=subtitles(m,o)}
    if(kind==='chapters'){ext='-chapters.txt';value=chapterText(o)}
    if(!value)throw Error('No timing entries match the current edit.')
    const file=path.join(dir,name+ext)
    fs.writeFileSync(file,value,{encoding:'utf8',flag:'wx'})
    return {file}
}
