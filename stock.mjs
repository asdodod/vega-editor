import {loadImage,createCanvas} from '@napi-rs/canvas'
import {addSource} from './project-files.mjs'

const entries=new Map()
const allowed=['staticflickr.com','wikimedia.org','images.pexels.com','openverse.org','wordpress.org','stocksnap.io','rawpixel.com','cdn.openverse.org','images.unsplash.com','publicdomainpictures.net','cdn.pixabay.com','pxhere.com','freerangestock.com','negativespace.co']
const publicURL=value=>{
    try{
        const u=new URL(value)
        if(u.protocol!=='https:'||u.username||u.password||u.port)return null
        return u
    }catch{return null}
}
const permit=s=>{
    const u=publicURL(s)
    return u&&allowed.some(host=>u.hostname===host||u.hostname.endsWith('.'+host))?u:null
}
const safeText=(s,max)=>typeof s==='string'?s.trim().slice(0,max):''
const opts={headers:{'User-Agent':'VegaDesktop/1.0 (CC0 asset browser)'},redirect:'manual'}
function requireItem(id){
    const item=entries.get(id)
    if(!item)throw Error('Refresh the search and select the image again.')
    return item
}
async function imageData(url,retries=2){
    const u=permit(url)
    if(!u)throw Error('Use the original source page for this photo.')
    const r=await fetch(u,{...opts,signal:AbortSignal.timeout(20000)})
    if([301,302,307,308].includes(r.status)&&retries>0){
        await r.body?.cancel()
        return imageData(new URL(r.headers.get('location'),u).href,retries-1)
    }
    const type=r.headers.get('content-type')?.split(';')[0]
    const limit=12*1024*1024
    if(!r.ok||!['image/jpeg','image/png','image/webp'].includes(type)||Number(r.headers.get('content-length'))>limit){
        await r.body?.cancel()
        throw Error('The source cannot provide a supported image under 12 MB.')
    }
    const parts=[]
    let size=0
    for await(const part of r.body){
        size+=part.length
        if(size>limit)throw Error('This image is larger than 12 MB.')
        parts.push(part)
    }
    return {type,bytes:Buffer.concat(parts)}
}
export async function searchStock({query,page}){
    const q=safeText(query,95)
    if(!q)throw Error('Enter a search term.')
    const url=new URL('https://api.openverse.org/v1/images/')
    url.search=new URLSearchParams({q,license:'cc0',mature:'false',page_size:'12',page:String(Math.max(1,Math.min(12,parseInt(page)||1)))})
    const res=await fetch(url,{...opts,signal:AbortSignal.timeout(15000)})
    if(!res.ok)throw Error(res.status===429?'Openverse search limit reached. Try again later.':'Openverse is temporarily unavailable.')
    const data=await res.json()
    const items=[]
    for(const x of data.results||[]){
        if(x.mature||x.license!=='cc0'||!/^[a-f0-9-]{36}$/.test(x.id)||!publicURL(x.foreign_landing_url))continue
        const row={id:x.id,title:safeText(x.title,120)||'Untitled',credit:safeText(x.creator,110)||'Uncredited',provider:safeText(x.source,40),direct:!!permit(x.url)}
        entries.set(x.id,{row,url:x.url,source:x.foreign_landing_url,thumb:'https://api.openverse.org/v1/images/'+x.id+'/thumb/'})
        if(entries.size>360)entries.delete(entries.keys().next().value)
        items.push(row)
    }
    return {items,more:data.page_count>Number(page||1)}
}
export function stockPage(id,page){
    if(page==='license')return 'https://creativecommons.org/publicdomain/zero/1.0/'
    return requireItem(id).source
}
export function stockThumb(id){return imageData(requireItem(id).thumb)}
export async function stockSource(dir,id){
    const item=requireItem(id)
    const {bytes}=await imageData(item.url)
    const img=await loadImage(bytes)
    if(!img.width||!img.height||img.width*img.height>50000000)throw Error('Photo is too large. Import a smaller version.')
    const scale=Math.min(1,2400/Math.max(img.width,img.height))
    const c=createCanvas(Math.ceil(img.width*scale),Math.ceil(img.height*scale))
    const g=c.getContext('2d')
    g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height)
    g.drawImage(img,0,0,c.width,c.height)
    const image=await addSource(dir,c.toDataURL('image/jpeg',.9))
    return {...image,label:(item.row.credit+' · CC0').slice(0,120),note:item.row.title,creditURL:item.source,license:'CC0 1.0'}
}
