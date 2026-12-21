// Also shipped as project/build.mjs. Rebuild a package offline with node build.mjs.
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const esc=text=>String(text??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
const key=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'')
const round=n=>Math.round(n*1e5)/1e5
const accentColor=s=>/^#[\da-f]{6}$/i.test(s)?s:'#c8623c'
const contrast=s=>{
    const [r,g,b]=s.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
    return .2126*r+.7152*g+.0722*b>.179?'#101216':'#ffffff'
}
function timeOf(words,cue,fallback){
    if(!cue)return fallback
    let n=0
    const hit=words.find(w=>key(w[2])===key(cue.word)&&++n===(cue.n||1))
    return round((hit?.[0]??cue.time??fallback)+(Number(cue.offset)||0))
}
export function resolveClips(plan,book,words){
    return plan.clips.map((clip,i)=>{
        const c=book.clips?.[clip.id],cue=book.cues?.[c?.from||clip.id]
        const first=timeOf(words,cue,clip.start),last=timeOf(words,book.cues?.[c?.to||clip.id],first)
        let start=round(Math.max(0,cue?first-(c?.pre??cue.pre??0):clip.start))
        const end=round(Math.min(plan.duration,cue?last+(c?.post??cue.post??0):clip.end))
        if(clip.kind==='caption'&&plan.duration-end<.18&&end-start<2.06){
            const previous=plan.clips[i-1]?.end||0
            start=Math.min(start,Math.max(previous,end-2.07))
        }
        const speech=words.filter(w=>w[0]<end&&w[1]>start)
        const hard=clip.hard??!speech.some(w=>w[0]<start+.12&&w[1]>start-.02)
        const inTime=Math.min(.34,(end-start)*.23)
        const tokens=String(clip.headline||'').trim().split(/\s+/u)
        let current=0
        const times=tokens.map((t,j)=>{
            const at=speech.findIndex((w,k)=>k>=current&&key(w[2])===key(t))
            if(at>=0)current=at+1
            const stamp=at>=0?speech[at][0]:start+.06+j*.035
            return round(Math.max(start,Math.min(end-.18,stamp)))
        })
        return {...clip,index:i,start,end,times,tokens,hard,inTime,initial:first}
    }).filter(c=>c.end-c.start>.1&&c.headline)
}
export function buildComposition(dir){
    const read=f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8'))
    const spec=read('composition.json'),book=read('cues.json'),words=read('transcript.json')
    const {w,h,duration:d,fps}=spec,accent=accentColor(spec.accent),ink=contrast(accent)
    const clips=resolveClips(spec,book,words)
    const u=Math.min(w/16,h/9),tall=w<h
    const values=[],markup=[],mainMotion=[]
    const folder=path.join(dir,'compositions')
    fs.mkdirSync(folder,{recursive:true})
    for(const c of clips){
        const {start:a,end:b,index:i}=c,span=round(b-a),motion=[]
        const id='art'+i,sel='#'+id+'-in',side=c.side==='right'?1:-1
        const type=['panel','caption','impact'].includes(c.kind)?c.kind:'panel'
        const isPanel=type==='panel',impact=type==='impact',caption=type==='caption'
        // Use explicit composition pixels, including when viewing at a different scale.
        const width=caption?w*.84:isPanel?w*(tall?.88:.426):w
        const height=caption?h*.20:isPanel?h*(tall?.34:.61):h
        const cx=w*(isPanel&&!tall?.5+side*.232:.5)
        const cy=h*(caption?.767:isPanel&&tall?.725:.5)
        const pad=caption?u*.35:isPanel?u*.57:u*1.15
        const textWidth=width-pad*2
        const breaks=Math.max(...c.tokens.map(t=>t.length),1)
        const preferred=caption?u*.56:impact?u*.99:u*.713
        const rows=caption?2:impact?4:c.detail?3:4
        const font=round(Math.min(preferred,textWidth/(Math.min(breaks,28)*.76),textWidth*rows/(c.headline.length*.72)))
        const small=Math.min(u*.33,(textWidth*2.7)/(Math.max(1,c.detail?.length)*.65))
        const inline='width:'+round(width)+'px;height:'+round(height)+'px;left:'+round(cx-width/2)+'px;top:'+round(cy-height/2)+'px;'
        const head=c.tokens.map((t,j)=>'<span id="'+id+'w'+j+'">'+esc(t)+'</span>').join(' ')
        const content=(caption?'':'<div id="'+id+'-symbol" class="symbol"><svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 25L20 34L37 15" pathLength="1"/></svg></div>')+
          '<div class="headline" style="font-size:'+font+'px">'+head+'</div>'+
          (c.detail?'<div id="'+id+'-detail" class="detail" style="font-size:'+round(small)+'px">'+esc(c.detail)+'</div>':'')
        markup.push(`<div class="graphic ${type}" id="${id}-layer" data-composition-id="${id}" data-composition-src="compositions/${id}.html" data-start="${a}" data-duration="${span}" data-track-index="${i+1}"></div>`)
        values.push({id:c.id,start:a,duration:span,word:c.anchor})
        const hold=caption&&d-b<.16
        const enter=c.hard||hold?0:round(c.inTime),exit=hold?0:Math.min(.19,span*.16),out=round(b-exit)
        if(isPanel){
            const x=tall?0:round(-side*w*.24),y=tall?round(-.185*h):0,scale=tall?.50:.42
            mainMotion.push(`tl.to("#speaker",{x:${x},y:${y},scale:${scale},duration:${enter},ease:"power3.out"},${a}).to("#speaker",{scale:1,x:0,y:0,duration:${exit},ease:"power2.inOut"},${out});`)
        }
        const from=impact?{y:h}:caption?{y:u*.42,scale:.96}:{x:side*width*.55,y:0}
        motion.push(`tl.fromTo("${sel}",{...${JSON.stringify(from)},autoAlpha:0},{autoAlpha:1,x:0,y:0,scale:1,duration:${enter},ease:"power3.out"},0);`)
        if(!caption){
            motion.push(`tl.fromTo("#${id}-symbol path",{strokeDasharray:1,strokeDashoffset:1},{strokeDashoffset:0,duration:${Math.min(.3,span*.26)},ease:"sine.out"},${round(Math.max(0,Math.min(.22,c.initial-a)))});`)
        }
        c.times.forEach((stamp,j)=>{
            const at=round(Math.min(b-Math.min(.21,span*.25),stamp))
            motion.push(`tl.fromTo("#${id}w${j}",{y:${round(font*.32)},visibility:"hidden"},{visibility:"visible",y:0,duration:${Math.min(.18,span*.21)},ease:"power3.out"},${round(Math.max(0,at-a))});`)
        })
        if(c.detail)motion.push(`tl.fromTo("#${id}-detail",{visibility:"hidden",y:12},{visibility:"visible",y:0,duration:${Math.min(span*.16,.22)}},${round(Math.min(.35+enter,.38*span))});`)
        motion.push(`tl.to("${sel}",{y:${impact?-h:Math.round(u*.25)},autoAlpha:0,ease:"power2.in",duration:${exit}},${round(span-exit)}).set("${sel}",{autoAlpha:0},${span});`)
        const sub=`<template id="${id}-template">
<div data-composition-id="${id}" data-width="${w}" data-height="${h}" data-duration="${span}" class="${type}">
<div id="${id}-in" class="box" style="${inline}padding:${round(pad)}px">${content}</div>
<script>
(function(){
const tl=gsap.timeline({paused:true});
${motion.join('\n')}
window.__timelines=window.__timelines||{};
window.__timelines["${id}"]=tl;
})();
</script>
</div></template>`
        fs.writeFileSync(path.join(folder,id+'.html'),sub)
    }
    const html=`<!doctype html>
<html lang="${esc(spec.lang||'en')}"><head><meta charset="utf-8"><title>Vega · Speech edit</title>
<script src="./gsap.min.js"></script>
<style>
@font-face{font-family:Inter;src:url("./inter-latin.woff2") format("woff2");font-weight:100 900}
@font-face{font-family:Inter;src:url("./inter-cyrillic.woff2") format("woff2");font-weight:100 900;unicode-range:U+0400-052F}
:root{--accent:${accent};--ink:#14161a;--panel:#fcfbf8;--on:${ink};--u:${round(u)}px}
*{box-sizing:border-box}html,body{margin:0;padding:0;background:#edeae4}
#main{position:relative;overflow:hidden;width:${w}px;height:${h}px;font-family:Inter,system-ui,sans-serif;color:var(--ink)}
#speaker,#footage,.graphic{position:absolute;inset:0;width:100%;height:100%}
#speaker{overflow:hidden;transform-origin:50% 50%}#footage{object-fit:cover}
.graphic{pointer-events:none}
.box{position:absolute;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;background:var(--panel);border-radius:calc(.18 * var(--u));box-shadow:0 calc(.18 * var(--u)) calc(.6 * var(--u)) rgba(29,22,19,.16);gap:calc(.28 * var(--u));overflow:hidden}
.symbol{width:calc(.79 * var(--u));height:calc(.79 * var(--u));background:var(--accent);color:var(--on);flex-shrink:0;display:grid;place-items:center;border-radius:50%}
.symbol svg{width:82%;height:82%}
.headline{font-weight:650;line-height:1.06;letter-spacing:-.045em;max-width:100%;text-wrap:balance;overflow-wrap:anywhere}
.headline span{display:inline-block;max-width:100%}
.detail{line-height:1.25;letter-spacing:-.012em;font-weight:450;max-width:100%;overflow-wrap:anywhere}
.impact .box{border-radius:0;background:var(--accent);color:var(--on);align-items:center;text-align:center}
.impact .symbol{color:var(--accent);background:var(--on)}
.caption .box{align-items:center;text-align:center;border-bottom:calc(.068 * var(--u)) solid var(--accent)}
</style>
</head><body>
<div id="main" data-composition-id="main" data-width="${w}" data-height="${h}" data-fps="${fps}" data-start="0" data-duration="${round(d)}">
<div id="speaker"><video id="footage" class="clip" data-start="0" data-duration="${round(d)}" data-track-index="0" data-has-audio="true" playsinline preload="auto" src="cut.mp4"></video></div>
${markup.join('\n')}
</div>
<script>
const cues=${JSON.stringify(values).replaceAll('<','\\u003c')};
const tl=gsap.timeline({paused:true});
tl.set("#speaker",{x:0,y:0,scale:1},0);
${mainMotion.join('\n')}
tl.set("#speaker",{opacity:1},${round(d)});
window.__timelines=window.__timelines||{};
window.__timelines.main=tl;
</script></body></html>`
    fs.writeFileSync(path.join(dir,'index.html'),html)
    return clips
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))buildComposition(path.dirname(fileURLToPath(import.meta.url)))
