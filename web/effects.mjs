// Astra's portable effects are data. No scripts, external URLs, paths or native commands.
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x))
const id=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const kinds=['source','video','photo','shape','text','path','line','progress','spotlight']
const shapes=['circle','rect','pill','diamond','star']
const blend=['source-over','screen','multiply','overlay','difference','lighter']
const easing=['linear','smooth','out','in','back','step']
const colors=/^#[a-f0-9]{6}([a-f0-9]{2})?$/i
const ranges={x:[-4,4],y:[-4,4],w:[.005,5],h:[.005,5],scale:[0,5],opacity:[0,1],angle:[-3600,3600],radius:[0,.5],
    stroke:[0,40],shadow:[0,80],blur:[0,30],focusX:[0,1],focusY:[0,1],crop:[1,8],progress:[0,1],brightness:[0,3],saturation:[0,4]}
const valid=(n,a,b)=>Number.isFinite(n)&&n>=a&&n<=b
const check=(ok,reason='Invalid effect. Try a simpler description.')=>{if(!ok)throw Error(reason)}
function numeric(obj){
    const data={}
    for(const [key,bounds] of Object.entries(ranges))if(obj[key]!==undefined){
        check(valid(obj[key],...bounds),'Check effect property '+key+'.')
        data[key]=obj[key]
    }
    return data
}
function node(raw,o,compile){
    check(raw&&kinds.includes(raw.kind),'Unsupported effect layer.')
    const out={kind:raw.kind,...numeric(raw)}
    for(const k of ['fill','outline','gradient'])if(raw[k]!==undefined){
        check(typeof raw[k]==='string'&&colors.test(raw[k]),'Check effect color.')
        out[k]=raw[k]
    }
    if(raw.kind==='video'||raw.kind==='photo'){
        const list=raw.kind==='video'?o.videos:o.sources
        const item=compile?list?.[(raw.slot||1)-1]:list?.find(v=>v.id===raw.asset)
        check(item&&id.test(item.id),'Add the referenced '+raw.kind+' to this project first.')
        out.asset=item.id
    }
    for(const [key,items] of [['shape',shapes],['blend',blend],['ease',easing]])if(raw[key]!==undefined){
        check(items.includes(raw[key]));out[key]=raw[key]
    }
    if(raw.kind==='text'){
        check(typeof raw.text==='string'&&raw.text.length>0&&raw.text.length<=300,'Choose 1–300 characters for the text layer.')
        out.text=raw.text
        if(valid(raw.weight,200,900))out.weight=Math.round(raw.weight)
    }
    if(raw.kind==='path'){
        check(Array.isArray(raw.points)&&raw.points.length>=2&&raw.points.length<=96&&raw.points.every(v=>Array.isArray(v)&&v.length===2&&v.every(t=>valid(t,-1,2))))
        out.points=raw.points
        out.closed=!!raw.closed
    }
    if(raw.from!==undefined||raw.to!==undefined){
        check(valid(raw.from??0,0,1)&&valid(raw.to??1,0,1)&&(raw.to??1)>(raw.from??0))
        out.from=raw.from??0;out.to=raw.to??1
    }
    if(raw.repeat!==undefined){check(Number.isInteger(raw.repeat)&&valid(raw.repeat,1,120));out.repeat=raw.repeat}
    if(raw.keys!==undefined){
        check(Array.isArray(raw.keys)&&raw.keys.length<=40)
        out.keys=raw.keys.map((frame,i)=>{
            check(valid(frame.t,0,1)&&(!i||raw.keys[i-1].t<frame.t),'Effect keyframes must be in order between 0 and 1.')
            return {t:frame.t,...numeric(frame)}
        })
    }
    return out
}
export function createEffect(o,recipe,start,end){
    check(recipe&&typeof recipe==='object'&&Array.isArray(recipe.nodes)&&recipe.nodes.length>=1&&recipe.nodes.length<=32,'An effect needs 1–32 visual layers.')
    const x=recipe.x??.5,y=recipe.y??.5,size=recipe.size??100
    check(valid(x,0,1)&&valid(y,0,1)&&valid(size,2,250)&&valid(recipe.offset??0,0,14400))
    check(valid(start,0,86400)&&valid(end,start+.01,86400.01))
    return {kind:'effect',name:String(recipe.name||'Custom effect').trim().slice(0,64)||'Custom effect',
        start,end,x,y,size,offset:recipe.offset??0,...(recipe.space==='source'?{space:'source'}:{}),nodes:recipe.nodes.map(n=>node(n,o,true))}
}
export function effectRecipe(e,o){
    const {name,x,y,size}=e
    return {name,x,y,size,...(e.space==='source'?{space:'source'}:{}),nodes:e.nodes.map(({asset,...n})=>{
        if(asset)n.slot=(n.kind==='photo'?o.sources:o.videos).findIndex(v=>v.id===asset)+1
        return n
    })}
}
export function webcamRecipe(slot=0,opts={}){
    const size=clamp(opts.size??27,4,95)
    const shape=shapes.includes(opts.shape)?opts.shape:'circle'
    const color=colors.test(opts.outline)?opts.outline:'#ffffff'
    return {name:'Webcam',x:opts.x??.82,y:opts.y??.8,size,nodes:[{kind:slot?'video':'source',
        ...(slot?{slot}:{}),shape,w:1,h:1,focusX:.5,focusY:.5,radius:.12,outline:color,stroke:clamp(opts.stroke??4,0,40),shadow:15}]}
}
export function validateEffects(m,o){
    check(o.videos===undefined||Array.isArray(o.videos)&&o.videos.length<=16&&o.videos.every(v=>v&&id.test(v.id)&&typeof v.name==='string'&&v.name.length<=120&&valid(v.w,2,8192)&&valid(v.h,2,8192)&&valid(v.duration,.01,14400)),'Invalid overlay video.')
    if(o.effects===undefined)return
    check(Array.isArray(o.effects)&&o.effects.length<=80)
    let count=0,videos=0
    for(const e of o.effects){
        check(e?.kind==='effect'&&typeof e.name==='string'&&e.name.length<=64&&valid(e.start,0,m.duration)&&valid(e.end,e.start+.01,m.duration+.001)&&valid(e.x,0,1)&&valid(e.y,0,1)&&valid(e.size,2,250)&&valid(e.offset??0,0,14400))
        check(Array.isArray(e.nodes)&&e.nodes.length&&e.nodes.length<=32)
        for(const n of e.nodes){
            node(n,o,false);count++
            if(n.kind==='video')videos++
        }
    }
    check(count<=320&&videos<=16,'Too many effects in this project.')
}
const ease=(v,type)=>type==='linear'?v:type==='step'?+(v>=1):type==='out'?1-(1-v)**3:type==='in'?v**3:
    type==='back'?1+2.70158*(v-1)**3+1.70158*(v-1)**2:v*v*(3-2*v)
const base={x:.5,y:.5,w:1,h:1,scale:1,opacity:1,angle:0,radius:0,stroke:0,shadow:0,blur:0,focusX:.5,focusY:.5,crop:1,progress:1,brightness:1,saturation:1}
export function animated(n,phase){
    const from=n.from??0,to=n.to??1
    if(phase<from||phase>to)return null
    const cycles=(phase-from)/(to-from)*(n.repeat||1),u=phase===to?1:cycles%1
    const p={...base,...n}
    if(n.kind==='progress'&&n.progress===undefined)p.progress=u
    if(!n.keys?.length)return p
    for(const k of Object.keys(ranges)){
        let a=0,v=p[k]
        for(const frame of n.keys){
            if(frame[k]===undefined)continue
            if(frame.t<=u){a=frame.t;v=frame[k];continue}
            v+=(frame[k]-v)*ease(clamp((u-a)/(frame.t-a)),n.ease)
            break
        }
        p[k]=clamp(v,...ranges[k])
    }
    return p
}
function trace(g,n,w,h){
    const x=-w/2,y=-h/2
    if(n.kind==='path'){
        n.points.forEach(([a,b],i)=>g[i?'lineTo':'moveTo'](x+w*a,y+h*b))
        if(n.closed)g.closePath()
    }else if(n.kind==='line'){
        g.moveTo(x,y);g.lineTo(-x,-y)
    }else if(n.shape==='circle')g.ellipse(0,0,w/2,h/2,0,0,Math.PI*2)
    else if(n.shape==='star'||n.shape==='diamond'){
        const star=n.shape==='star',count=star?10:4
        for(let i=0;i<count;i++){
            const angle=2*Math.PI*i/count-Math.PI/2,k=star&&i%2?.43:1
            g[i?'lineTo':'moveTo'](Math.cos(angle)*w*.5*k,Math.sin(angle)*h*.5*k)
        }
        g.closePath()
    }else g.roundRect(x,y,w,h,(n.shape==='pill'?.5:n.radius)*Math.min(w,h))
}
export function overlaySeconds(e,t){return Math.max(0,t-e.start+(e.offset||0))}
export function overlayKey(i,n){return i+'-'+n.asset}
export function videoLayers(o){
    const out=new Map()
    for(const [i,e] of (o.effects||[]).entries())for(const n of e.nodes)if(n.kind==='video'){
        const ref=o.videos?.find(r=>r.id===n.asset)
        if(ref)out.set(overlayKey(i,n),{effect:e,ref})
    }
    return out
}
function raster(g,img,p,w,h){
    const a=img.videoWidth||img.width,b=img.videoHeight||img.height
    if(!a||!b||img.readyState<2)return
    const k=Math.max(w/a,h/b)*p.crop,sw=w/k,sh=h/k
    g.drawImage(img,clamp(a*p.focusX-sw/2,0,a-sw),clamp(b*p.focusY-sh/2,0,b-sh),sw,sh,-w/2,-h/2,w,h)
}
// Most shapes live in the final canvas. A source highlight belongs to the
// recording, so use the same viewport and camera as the underlying pixels.
export function sourceBox(e,box,W,H){
    const x=box.xx+e.x*box.ww,y=box.yy+e.y*box.hh
    const baseW=e.nodes[0].w*box.ww/W,baseH=e.nodes[0].h*box.hh/H
    const w=baseW*e.size/100,h=baseH*e.size/100
    return {x:x/W-w/2,y:y/H-h/2,w,h,baseW,baseH,limit:2.5,source:box}
}
export function drawEffects(g,src,o,t,assets={},box=null){
    if(!o.effects?.length)return
    const {width:W,height:H}=g.canvas,unit=Math.min(W,H)/900
    for(const [i,e] of o.effects.entries()){
        if(t<e.start||t>=e.end)continue
        const anchored=e.space==='source'
        if(anchored&&!box)continue
        const size=e.size*9*unit
        const scaleX=anchored?box.ww*e.size/100:size,scaleY=anchored?box.hh*e.size/100:size
        const phase=clamp((t-e.start)/(e.end-e.start))
        for(const n of e.nodes){
            const p=animated(n,phase)
            if(!p||!p.opacity||!p.scale)continue
            const image=n.kind==='source'?src:n.kind==='video'?assets.videos?.get(overlayKey(i,n)):n.kind==='photo'?assets.images?.get(n.asset):null
            if(['source','video','photo'].includes(n.kind)&&(!image||image.readyState<2))continue
            if(n.kind==='video'&&overlaySeconds(e,t)>=(o.videos.find(v=>v.id===n.asset)?.duration||0))continue
            const w=p.w*scaleX,h=p.h*scaleY
            const x=(anchored?box.xx+e.x*box.ww:e.x*W)+(p.x-.5)*scaleX
            const y=(anchored?box.yy+e.y*box.hh:e.y*H)+(p.y-.5)*scaleY
            g.save()
            if(anchored){
                g.beginPath();g.roundRect(box.X,box.Y,box.W,box.H,(o.radius||0)*unit);g.clip()
            }
            g.globalAlpha=p.opacity
            if(p.blend)g.globalCompositeOperation=p.blend
            g.translate(x,y);g.rotate(p.angle*Math.PI/180);g.scale(p.scale,p.scale)
            g.fillStyle=p.fill||'#946aff'
            if(p.gradient){
                const gradient=g.createLinearGradient(-w/2,-h/2,w/2,h/2)
                gradient.addColorStop(0,p.fill||'#946aff');gradient.addColorStop(1,p.gradient)
                g.fillStyle=gradient
            }
            g.strokeStyle=p.outline||'#ffffff';g.lineWidth=Math.max(.1,p.stroke*unit)
            g.lineCap='round';g.lineJoin='round'
            if(p.shadow){g.shadowBlur=p.shadow*unit;g.shadowColor='#06022282';g.shadowOffsetY=p.shadow*.37*unit}
            if(p.kind==='spotlight'){
                g.beginPath();g.rect(-5*W,-5*H,10*W,10*H);trace(g,p,w,h)
                if(!p.fill)g.fillStyle='#0808179c'
                g.fill('evenodd')
            }else if(p.kind==='text'){
                g.font=(p.weight||700)+' '+Math.max(1,h)+'px VegaMont, Arial'
                g.textAlign='center';g.textBaseline='middle'
                if(!p.fill)g.fillStyle='#ffffff'
                if(p.stroke)g.strokeText(p.text,0,0,w)
                g.fillText(p.text,0,0,w)
            }else{
                g.beginPath();trace(g,p,w,h)
                if(image){
                    if(p.shadow){g.fillStyle='#14131a';g.fill()}
                    g.save();g.shadowColor='transparent';g.clip()
                    if(p.blur||p.brightness!==1||p.saturation!==1)g.filter='blur('+p.blur*unit+'px) brightness('+p.brightness+') saturate('+p.saturation+')'
                    raster(g,image,p,w,h)
                    g.restore()
                }else if(p.kind==='progress'){
                    g.save();g.clip();g.fillRect(-w/2,-h/2,w*p.progress,h);g.restore()
                }else if(p.kind!=='line'&&(p.kind!=='path'||p.closed))g.fill()
            }
            if(p.stroke&&p.kind!=='text'){
                g.shadowColor='transparent';g.beginPath();trace(g,p,w,h);g.stroke()
            }
            g.restore()
        }
    }
}

const localFile=/(?:["“]([A-Za-z]:[\\/][^"\r\n”]+?\.(?:mp4|mov|mkv|webm|m4v|avi|mpg|mpeg|wmv|ts))["”]|(?<![\w])([A-Za-z]:[\\/][^"\r\n]*?\.(?:mp4|mov|mkv|webm|m4v|avi|mpg|mpeg|wmv|ts))(?=\s|$|[,;]))/i
export function videoPath(message){
    const match=message?.match(localFile)
    return match?.[1]||match?.[2]
}
export const stripVideoPaths=s=>s.replace(new RegExp(localFile,'gi'),'[local video]')
export function localCameraRequest(message){
    const s=stripVideoPaths(message).toLowerCase()
    if(!/(web\s?cam|webcamera|face\s?cam|вебк|веб-?камер|video layer|video overlay|round video|кругл.{0,6}видео)/i.test(s)||
       !/(circl|round|круг|обводк|outline|border)/i.test(s)||
       /(without |remove|delete|explain|don't|do not|how to|animate|zoom|seconds|\d+:\d+|music|track|montage|internet|https?:|highlight|музык|трек|монтаж|интернет|убер|удал|без |не делай|как |аним|зум|секунд)/i.test(s))return null
    const color=s.match(/#[0-9a-f]{6}/i)?.[0]||(/lilac|purple|сирен|фиолет/.test(s)?'#a989ff':/black|ч[её]рн/.test(s)?'#121216':/red|красн/.test(s)?'#ff5252':'#ffffff')
    return {outline:color,x:/left|слева/.test(s)?.18:.82,y:/top|сверху/.test(s)?.2:.8}
}
