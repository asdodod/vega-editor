import {drawLayers} from './titles.mjs'
import {speechFrame} from './speech-art.mjs'
import {drawEffects} from './effects.mjs'
import {wallpaper} from './assets.mjs'
import {experiment,suggestChapters,localJournal,journalChapters} from './storyboard.mjs'
import {phrases,wordsFor,drawCaptions} from './transcript.mjs'
import {drawScene,cropFocus,verticalScene,atScene} from './scenes.mjs'
import {motionDefaults,automaticZooms,drawScreen,cleanScreen} from './motion.mjs'
import {overlay,composeShort,templateById} from './shorts.mjs'
export const clamp=(x,a,b)=>Math.min(b,Math.max(a,x))
export const lengthOf=cuts=>cuts.reduce((n,[a,b])=>n+b-a,0)
export function locate(cuts,t){
    for(const [a,b] of cuts){
        if(t<b-a)return a+Math.max(0,t)
        t-=b-a
    }
    return cuts.at(-1)[1]
}
export function clockAt(cuts,t){
    let s=0
    for(const [a,b] of cuts){
        if(t<b)return s+Math.max(0,t-a)
        s+=b-a
    }
    return s
}
export function dimensions(meta,opts,quality=1080){
    const ratio=opts.ratio==='portrait'?9/16:opts.ratio==='square'?1:opts.ratio==='wide'?16/9:meta.w/meta.h
    return ratio>=1?[2*Math.round(quality*ratio/2),quality]:[quality,2*Math.round(quality/ratio/2)]
}
export function defaults(m,style){
    let screen=!!m.track.length && style!=='game'
    return {...motionDefaults,cuts:[[0,m.duration]],zooms:[],ratio:style==='short'?'portrait':'source',pad:screen?9:0,radius:screen?16:0,bg:0,show:!m.cursorEmbedded&&(screen||!!m.recorded&&!!m.track.length),smooth:65,blur:60,size:130,rings:true,volume:100,fit:style==='short'?'cover':'contain',title:''}
}
export function screenDemo(m,inputs={},focus=inputs.zooms||[]){
    const zoomScale=1.68
    // User and Astra focus moves take priority over click-driven camera moves.
    const manual=focus.filter(z=>z[5]!=='auto')
    const auto=automaticZooms(m,zoomScale).filter(([a,b])=>!manual.some(([l,r])=>a<r&&b>l))
    const zooms=[...auto,...manual].sort((a,b)=>a[0]-b[0])
    return {...defaults(m),...inputs,editMode:inputs.short||inputs.editMode==='short'?'short':'lesson',zoomScale,zooms,
        motionBlur:true,screenStyle:'studio',tilt:true,rings:true,follow:true,idle:0,clickStyle:'pulse',
        pad:7,radius:22,wallpaper:inputs.wallpaper||'milk',shadow:42,size:145,blur:64,smooth:68,
        show:!m.cursorEmbedded&&m.track.some(p=>p[4])&&(m.track.length>1||!!m.pointerSamples||!!m.clicks.length),
        tail:'normal',zoomStyle:'smooth',zoomSpeed:96,zoomBlur:46,panBlur:52}
}
function combine(ranges,d,gap=.45){
    let out=[]
    for(let [a,b] of ranges.sort((x,y)=>x[0]-y[0])){
        a=clamp(a,0,d); b=clamp(b,0,d)
        if(b-a<.12)continue
        if(out.length&&a<=out.at(-1)[1]+gap)out.at(-1)[1]=Math.max(b,out.at(-1)[1])
        else out.push([a,b])
    }
    return out.length&&out.length<=180?out:[[0,d]]
}
export function edit(m,profile='auto',template='',custom=null,creator={}){
    const pace={fast:.57,natural:1,calm:1.67}[creator.pace]||1
    const preset=templateById(template)
    if(profile==='short'&&preset){
        const base=['take','story'].includes(preset.id)?edit(m,'talk','',null,creator):defaults(m,'short')
        const next=composeShort(m,preset,base,custom)
        next.captions=!!wordsFor(m).length
        return next
    }
    const {duration:d,track,motion,audio,marks}=m
    if(profile==='auto')profile=marks.length&&m.id!=='demo'?'game':track.length?'lesson':wordsFor(m).length?'talk':motion.filter(x=>x>.095).length>motion.length*.42?'game':audio.some(x=>x>.01)?'talk':'lesson'
    let o=defaults(m,profile)
    const clicks=track.filter(p=>p[3]&&p[4])
    if(['lesson','journal','long'].includes(profile))o.zooms=automaticZooms(m,o.zoomScale)
    if(profile==='game'||profile==='short'){
        const scores=motion.map((v,i)=>[i*.5,v*1.8+(audio[i*2]||0)+(audio[i*2+1]||0)*.6])
        const span=profile==='short'?9:8,n=profile==='short'?3:clamp(Math.round(d/22),1,14)
        let peaks=marks.slice(0,profile==='short'?3:100)
        for(let [t] of scores.sort((a,b)=>b[1]-a[1])){
            if(peaks.length>=n)break
            if(peaks.every(p=>Math.abs(p-t)>span))peaks.push(t)
        }
        if(marks.length||d>span*1.6)o.cuts=combine(peaks.map(t=>{let a=clamp(t-span*.62,0,Math.max(0,d-span));return [a,a+span]}),d,0)
    }else{
        const level=Math.max(.004,audio.reduce((n,x)=>Math.max(n,x),0)*.045)
        let active=audio.map((v,i)=>v>level||(profile==='lesson'&&motion[i>>1]>.03))
        if(profile==='lesson')for(let p of clicks)active[Math.floor(p[0]*4)]=true
        if(profile!=='lesson'){
            for(const line of phrases(m)){
                for(let i=Math.floor(line.start*4);i<Math.ceil(line.end*4);i++)active[i]=true
            }
            if(['long','journal'].includes(profile))for(const [i,x] of motion.entries())if(x>.038)active[i*2]=true
        }
        if(active.some(Boolean)){
            let ranges=active.flatMap((v,i)=>v?[[i/4-.27,i/4+.58]]:[])
            const tolerance=profile==='lesson'?1.7:profile==='long'||profile==='journal'?1.35:.55
            let trim=combine(ranges,d,tolerance*pace)
            if(lengthOf(trim)>Math.min(2,d*.6)&&(profile==='talk'||lengthOf(trim)>d*.25))o.cuts=trim
        }
    }
    if(!['game','short'].includes(profile))experiment(m,o,creator)
    if(['long','journal'].includes(profile))o.chapters=suggestChapters(m,o)
    if(profile==='journal')return journalChapters(localJournal(m,o))
    return profile==='short'?cleanScreen(o,m):o
}
export const colors=[['#31168d','#8053ff','#f095fc','#ff9d5e'],['#12276a','#286cf0','#40cefd','#a6fff0'],['#5a1334','#dc3154','#ff936d','#ffe3a8'],['#142625','#166554','#77d4ad','#d2f8af'],['#17181b'],['#ececef']]
export function backdrop(g,w,h,index){
    const c=colors[index]||colors[0]
    let grad=g.createLinearGradient(0,0,w,h)
    c.forEach((color,i)=>grad.addColorStop(i/(c.length-1||1),color))
    g.fillStyle=grad;g.fillRect(0,0,w,h)
    if(c.length===1)return
    g.save();g.scale(w,h)
    for(let i=0;i<4;i++){
        let y=.34+i*.22
        let a=g.createLinearGradient(.18,y-.34,.41,y+.19)
        a.addColorStop(0,c[0]+'06');a.addColorStop(.6,c[1]+'9a');a.addColorStop(1,c[3]+'4a')
        g.fillStyle=a;g.beginPath();g.moveTo(-.1,y+.31);g.bezierCurveTo(.32,y-.62,.59,y+.13,1.1,y-.83);g.lineTo(1.1,1.2);g.lineTo(-.1,1.2);g.fill()
    }
    g.restore()
}
export function draw(g,src,m,o,t,assets={}){
    const {width:w,height:h}=g.canvas,unit=Math.min(w,h)/900
    const finishSpeech=o.speech?speechFrame(g,o,t):null
    if(m.blank||o.pad||o.radius||o.fit==='contain'&&Math.abs(w/h-m.w/m.h)>.00001){
        if(!wallpaper(g,w,h,o.wallpaper,clockAt(o.cuts,t)))backdrop(g,w,h,o.bg)
    }
    const split=o.short?.version===2&&((o.short.id==='steps'&&m.w/m.h>1.12)||(o.short.id==='stream'&&m.w>m.h))
    const screen=!m.blank&&!split?drawScreen(g,src,m,o,t,cropFocus(m,o,t)):null
    const s=atScene(o,t),elapsed=clockAt(o.cuts,t)
    const spot=o.short?verticalScene(g,src,m,o,t,s,assets):undefined
    drawScene(g,src,m,o,t,assets)
    drawEffects(g,src,o,t,assets,screen)
    if(o.layers?.length)drawLayers(g,o.layers,t)
    if(o.short&&s?.kind!=='source')overlay(g,w,h,o.short,elapsed,lengthOf(o.cuts),o.cuts)
    if(!['title','quote','chapter','stat'].includes(s?.kind))drawCaptions(g,m,o,elapsed,spot)
    finishSpeech?.()
    if(o.title){
        g.font='bold '+36*unit+'px Arial';g.textAlign='center';g.fillStyle='white'
        g.shadowColor='#000';g.shadowBlur=7*unit;g.fillText(o.title,w/2,h*.88,w*.91);g.shadowBlur=0
    }
}

// Choose frame numbers on the finished timeline. A uniform grid guarantees coverage,
// then spend the remaining budget on the opening, boundaries and camera moves.
export function reviewFrames(m,o,mode='balanced',fps=30){
    const d=lengthOf(o.cuts)
    const last=Math.max(0,Math.round(d*fps)-1)
    const deep=mode==='detailed'
    const target=Math.min(last+1,deep?300:60,Math.max(10,Math.ceil(d*(deep?2.5:1.15))+Math.min(15,o.cuts.length*2)+5))
    const frames=new Set()
    function add(t){
        if(Number.isFinite(t)&&frames.size<target)frames.add(clamp(Math.round(fps*t),0,last))
    }
    const count=Math.max(2,Math.ceil(target*.68))
    for(let i=0;i<count;i++)add(i*last/(fps*(count-1)))
    for(const t of [.25,.65,1.25,2.4,d-.44,d-1.7])if(t<d&&t>0)add(t)
    let at=0
    const cuts=[]
    for(const [a,b] of o.cuts){
        at+=b-a
        if(at<d-.04)cuts.push(at)
    }
    const times=[]
    for(const t of cuts)times.push(t+.10,t-.11)
    for(const s of o.scenes||[])times.push(clockAt(o.cuts,(s.start+s.end)/2))
    for(const [a,b] of o.zooms)times.push(clockAt(o.cuts,(a+b)/2))
    const free=target-frames.size
    for(let i=0;i<Math.min(free,times.length);i++)add(times[Math.floor(i*times.length/Math.min(free,times.length))])
    if(frames.size<target){
        const peaks=[]
        for(const [a,b] of o.cuts)for(let k=Math.ceil(a*2);k*.5<b;k++){
            const score=m.motion?.[k]||0
            if(score>.01)peaks.push([score,k*.5])
        }
        for(const [,src] of peaks.sort((a,b)=>b[0]-a[0]).slice(0,target)){
            if(frames.size>=target)break
            add(clockAt(o.cuts,src))
        }
    }
    while(frames.size<target){
        const points=Array.from(frames).sort((a,b)=>a-b)
        let widest=1,mid=null
        for(let i=1;i<points.length;i++){
            const gap=points[i]-points[i-1]
            if(gap>widest){widest=gap;mid=points[i-1]+Math.floor(gap/2)}
        }
        if(mid===null)break
        frames.add(mid)
    }
    return [...frames].sort((a,b)=>a-b)
}
