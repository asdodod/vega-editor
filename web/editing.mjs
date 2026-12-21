import {clockAt,locate,lengthOf,clamp} from './engine.mjs'
import {wordsFor,wordText} from './transcript.mjs'

// Source time is stable across regenerated cuts. A photo outside the new cut
// remains editable if the user restores its section of the recording.
export function keepPhotos(next,previous){
    const photos=(previous.scenes||[]).filter(s=>s.kind==='source')
    if(!photos.length)return next
    const rest=(next.scenes||[]).filter(s=>photos.every(p=>p.end<=s.start||p.start>=s.end))
    return {...next,sources:previous.sources,scenes:[...photos,...rest].sort((a,b)=>a.start-b.start)}
}

export function trimTime(o,left,right){
    const result=[]
    let offset=0
    const until=lengthOf(o.cuts)
    const a=clamp(left,0,until),b=clamp(right,0,until)
    if(b-a<.02)return null
    for(const [start,end] of o.cuts){
        const next=offset+end-start
        if(offset>=b||next<=a)result.push([start,end])
        else{
            if(a-offset>=.05)result.push([start,start+a-offset])
            if(next-b>=.05)result.push([end-(next-b),end])
        }
        offset=next
    }
    if(!result.length||result.length>200||lengthOf(result)<.12)return null
    return {...o,cuts:result}
}
export function sourceRange(o,start,duration){
    const t=locate(o.cuts,clamp(start,0,Math.max(0,lengthOf(o.cuts)-.05)))
    const clip=o.cuts.find(([a,b])=>a<=t&&t<b)||o.cuts.at(-1)
    const left=Math.min(Math.max(clip[0],t),clip[1]-.02)
    return {start:left,end:clamp(left+duration,left+.02,clip[1])}
}
// A splice ends on the previous source clip. A new layer starts on the next.
export function sourceAt(cuts,t,end=false){
    if(!end)return locate(cuts,t)
    let elapsed=0
    for(const [a,b] of cuts){
        const next=elapsed+b-a
        if(t<=next+1e-7)return Math.min(b,a+Math.max(0,t-elapsed))
        elapsed=next
    }
    return cuts.at(-1)[1]
}
export function correctLine(m,o,line,text){
    const edits={...o.corrections}
    const input=wordsFor(m,o),indices=line.words.map(w=>w.i)
    const next=text.trim().split(/\s+/u).filter(Boolean)
    if(!next.length)throw Error('Use Cut line to remove speech, or enter a correction.')
    if(line.words.length===1&&line.words[0].part!=null){
        const {i,part}=line.words[0],parts=wordText(m,o,i).trim().split(/\s+/u)
        parts.splice(part,1,...next)
        edits[i]=parts.join(' ')
        return {...o,corrections:edits}
    }
    // Preserve timestamps of all unchanged prefix and suffix words.
    let prefix=0
    while(next.length&&indices.length&&wordText(m,o,indices[0])===next[0]){
        indices.shift();next.shift();prefix++
    }
    while(next.length&&indices.length&&wordText(m,o,indices.at(-1))===next.at(-1)){
        indices.pop();next.pop()
    }
    if(!indices.length&&next.length){
        const i=line.words[Math.max(0,prefix-1)].i
        edits[i]=(prefix?[wordText(m,o,i),...next]:[...next,wordText(m,o,i)]).join(' ')
    }else{
        for(const [j,i] of indices.entries()){
            const a=Math.round(j*next.length/indices.length),b=Math.round((j+1)*next.length/indices.length)
            const value=next.slice(a,b).join(' ')
            if(input[i]?.[2]===value)delete edits[i]
            else edits[i]=value
        }
    }
    for(const k of Object.keys(edits))if(edits[k].length>150)throw Error('Make a shorter correction.')
    return {...o,corrections:edits}
}
export const inCut=(o,t)=>o.cuts.some(([a,b])=>t>=a&&t<b)
export const editTime=(o,t)=>inCut(o,t)?clockAt(o.cuts,t):null
export const photoTypes='image/jpeg,image/png,image/webp,image/avif,image/bmp'
export const sourceFile=ref=>'source-'+ref.id+(ref.png===true?'.png':'.jpg')
export const sourceURL=(m,o,id)=>'/file/'+m.id+'/'+sourceFile(o.sources?.find(r=>r.id===id)||{id})
export const isPhoto=file=>!!file&&(/^image\/(jpeg|png|webp|avif|bmp)$/i.test(file.type)||!file.type&&/\.(jpe?g|png|webp|avif|bmp)$/i.test(file.name))
export async function imageDataURL(file,side=2048,budget=3850000){
    if(!isPhoto(file)||file.size>32*1024*1024)throw Error('Choose a JPG, PNG, AVIF, BMP or WebP up to 32 MB.')
    const bitmap=await createImageBitmap(file).catch(()=>{throw Error('This photo could not be opened. Try a JPG or PNG.')})
    try{
        const c=document.createElement('canvas')
        const max=Math.max(bitmap.width,bitmap.height)
        const g=c.getContext('2d',{willReadFrequently:true})
        let alpha
        for(let pixels=Math.min(side,max);pixels>0;pixels=Math.floor(pixels*.75)){
            c.width=Math.max(1,Math.round(bitmap.width*pixels/max));c.height=Math.max(1,Math.round(bitmap.height*pixels/max))
            g.drawImage(bitmap,0,0,c.width,c.height)
            if(alpha===undefined){
                alpha=false
                if(file.type!=='image/jpeg'){
                    const rgba=g.getImageData(0,0,c.width,c.height).data
                    for(let i=3;i<rgba.length;i+=4)if(rgba[i]!==255){alpha=true;break}
                }
            }
            if(alpha){
                const png=c.toDataURL('image/png')
                if(png.length<budget&&png.startsWith('data:image/png;base64,'))return png
                continue
            }
            for(const quality of [.92,.84,.75]){
                const data=c.toDataURL('image/jpeg',quality)
                if(data.length<budget&&data.startsWith('data:image/jpeg;base64,'))return data
            }
            if(pixels<512)break
        }
        throw Error('This image is too large. Use a smaller version.')
    }finally{bitmap.close()}
}
