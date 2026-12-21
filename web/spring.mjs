// Motion is interruptible. Each interaction begins from the current visible position.
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const recordings=new WeakMap()
let trigger
const dim=el=>el?.getBoundingClientRect?.()??el
const center=r=>[r.left+r.width/2,r.top+r.height/2]
const clamp=(v,l,h)=>Math.min(h,Math.max(l,v))
function frames(response,ratio,fn,delay=0){
    const length=1.16*response,omega=2*Math.PI/response
    const wd=omega*Math.sqrt(1-ratio*ratio)
    const result=[]
    for(let i=0;i<=40;i++){
        const t=length*i/40
        const p=i===40?1:1-Math.exp(-ratio*omega*t)*(Math.cos(wd*t)+ratio*omega/wd*Math.sin(wd*t))
        result.push(fn(p,i/40))
    }
    return [result,{duration:length*1000,easing:'linear',delay,fill:'backwards'}]
}
function animate(el,key,params){
    if(!el||reduced.matches||!el.isConnected)return
    const rec=recordings.get(el)||{}
    rec[key]?.cancel()
    const a=el.animate(...params)
    rec[key]=a
    recordings.set(el,rec)
    a.onfinish=()=>{if(rec[key]===a)delete rec[key]}
    return a
}
const soft='cubic-bezier(.21,.84,.28,1)'
export function captureTrigger(el){
    if(el)trigger=dim(el)
}
document.addEventListener('pointerdown',e=>{
    if(e.button!==0)return
    const el=e.target.closest('button,.projectRow,.stockTile,summary')
    if(!el||el.disabled)return
    if(!el.closest('dialog,[popover]'))captureTrigger(el)
    if(reduced.matches||el.closest('#tracks,#traffic'))return
    const r=dim(el)
    const press=clamp(1-3.7/Math.max(r.width,r.height),.929,.982)
    const a=animate(el,'press',[[{scale:'1'},{scale:String(press)}],{duration:96,easing:soft,fill:'forwards'}])
    const release=()=>{
        window.removeEventListener('pointerup',release,true)
        window.removeEventListener('pointercancel',release,true)
        const s=Number.parseFloat(getComputedStyle(el).scale)
        a?.cancel()
        animate(el,'press',frames(.37,.64,p=>({scale:String(1-(1-p)*(1-(Number.isFinite(s)?Math.min(s,.97):.96)))})))
    }
    window.addEventListener('pointerup',release,true)
    window.addEventListener('pointercancel',release,true)
},true)
const modalOrigins=new WeakMap()
export function appear(el,wasOpen,from){
    if(reduced.matches||el.classList.contains('miniBar'))return
    const content=el.firstElementChild
    if(wasOpen){
        animate(content,'in',[[{opacity:.28,translate:'0 7px'},{opacity:1,translate:'0 0'}],{duration:230,easing:soft}])
        return
    }
    const start=from||trigger
    requestAnimationFrame(()=>{
        if(!el.open||el.classList.contains('miniBar'))return
        const end=dim(el),[x,y]=center(end)
        const [a,b]=start?center(start):[x,y+40]
        const dx=(a-x)*.88,dy=(b-y)*.88
        const sx=start?clamp(start.width/end.width,.15,.87):.86
        const sy=start?clamp(start.height/end.height,.10,.91):.86
        modalOrigins.set(el,{dx,dy,sx,sy})
        animate(el,'sheet',frames(.46,.827,(v,t)=>{
            const p=1-v
            return {opacity:Math.min(1,t*7+.08),transform:'translate('+dx*p+'px,'+dy*p+'px) scale('+(sx+(1-sx)*v)+','+(sy+(1-sy)*v)+')',borderRadius:(29+52*p)+'px'}
        }))
        animate(content,'in',[[{opacity:0,translate:'0 13px',offset:0},{opacity:0,offset:.15},{opacity:1,translate:'0 0',offset:1}],{duration:305,easing:'ease-out'}])
    })
}
export function dismiss(el){
    const pos=modalOrigins.get(el)
    if(!pos||reduced.matches)return el.close()
    if(el.dataset.dismissing)return
    const {dx,dy,sx,sy}=pos
    const a=animate(el,'sheet',[[{transform:'none',opacity:1},{opacity:.95,offset:.34},{transform:'translate('+dx+'px,'+dy+'px) scale('+sx+','+sy+')',opacity:0}],{duration:218,easing:'cubic-bezier(.48,0,.29,1)'}])
    animate(el.firstElementChild,'in',[[{opacity:1},{opacity:0}],{duration:125,easing:'ease-in',fill:'forwards'}])
    if(!a)return el.close()
    el.dataset.dismissing='1'
    a.finished.then(()=>{delete el.dataset.dismissing;el.close()},()=>{delete el.dataset.dismissing})
}
export function menuIn(el,origin,above){
    const rect=dim(el),r=dim(origin)
    const x=clamp((r.x+r.width/2-rect.x)/rect.width*100,3,97)
    el.style.transformOrigin=x+'% '+(above?'bottom':'top')
    animate(el,'menu',frames(.38,.79,(p,u)=>({opacity:Math.min(1,u*6+.2),transform:'scale('+(.6+.4*p)+','+(.35+.65*p)+')'})))
    animate(el.firstElementChild,'title',[[{opacity:0},{opacity:1}],{duration:180}])
}
export function oldTiles(container){
    return Array.from(container.querySelectorAll('.tiles .active,.segment .active')).map(el=>({group:el.parentElement.className,id:el.id,r:dim(el)}))
}
export function refreshPanel(el,old,shift){
    if(reduced.matches)return
    if(shift){
        for(const [i,child] of Array.from(el.children).slice(0,15).entries()){
            if(child.tagName==='HR')continue
            animate(child,'enter',frames(.395,.87,(p,u)=>({opacity:Math.min(1,u*3.4),translate:Math.sign(shift)*23*(1-p)+'px 0px'}),Math.min(i*10,49)))
        }
        return
    }
    for(const button of el.querySelectorAll('.tiles .active,.segment .active')){
        const prev=old.find(item=>item.group===button.parentElement.className)
        if(!prev||prev.id===button.id)continue
        const r=dim(button)
        const dx=prev.r.left-r.left,dy=prev.r.top-r.top
        const sheet=document.createElement('b')
        sheet.className='travelling'
        button.append(sheet)
        button.classList.add('land')
        const a=animate(sheet,'track',frames(.416,.772,(p,t)=>({
            transform:'translate('+dx*(1-p)+'px,'+dy*(1-p)+'px) scale('+(1+.092*Math.sin(Math.PI*clamp(t*2,0,1)))+','+(1-.06*Math.sin(Math.PI*clamp(t*2,0,1)))+')'
        })))
        const finish=()=>{button.classList.remove('land');sheet.remove()}
        if(a)a.finished.then(finish,finish);else finish()
    }
}
export function revealGrid(grid){
    if(reduced.matches)return
    Array.from(grid.children).slice(0,9).forEach((el,i)=>{
        animate(el,'tile',frames(.45,.82,(p,t)=>({opacity:Math.min(1,t*3.6),transform:'translate3d(0,'+15*(1-p)+'px,0) scale('+( .975+.025*p)+')'}),Math.min(i*18,108)))
    })
}
export function openView(to,from){
    if(reduced.matches)return
    const end=dim(to),r=dim(from)
    const [x,y]=center(end)
    const [a,b]=r?center(r):[x,y+48]
    const scale=r?clamp(r.width/end.width,.32,.89):.93
    animate(to,'page',frames(.493,.84,(p,t)=>({opacity:Math.min(1,.14+t*4.2),transform:'translate('+(a-x)*(1-p)+'px,'+(b-y)*(1-p)+'px) scale('+(scale+p*(1-scale))+')'})))
}
export function popGlyph(el){
    animate(el,'glyph',frames(.315,.62,(p,t)=>({scale:String(.47+.53*p),opacity:Math.min(1,.2+t*6)})))
}
// A single detached highlight follows the selection. Text remains at native scale.
export function glide(button,previous){
    if(!button||!previous||reduced.matches)return
    const r=dim(button)
    if(!r.width||Math.abs(previous.y-r.y)>r.height)return
    const zoom=r.width/(button.offsetWidth||r.width)
    const gap=(previous.x+previous.width/2-r.x-r.width/2)/zoom,ratio=previous.width/r.width
    const sheet=document.createElement('span');sheet.className='glideSpot'
    const group=button.parentElement
    for(const other of group.querySelectorAll('.sliding')){other.classList.remove('sliding');other.querySelector('.glideSpot')?.remove()}
    button.classList.add('sliding');button.append(sheet)
    const anim=animate(sheet,'glide',frames(.39,.759,(p,t)=>{
        const pull=Math.sin(Math.PI*Math.min(1,t*2.1))
        return {transform:'translate3d('+gap*(1-p)+'px,0,0) scale('+(ratio+(1-ratio)*p+pull*.13)+','+(1-pull*.08)+')'}
    }))
    const end=()=>{if(sheet.isConnected){sheet.remove();button.classList.remove('sliding')}}
    if(anim)anim.finished.then(end,end);else end()
}
const acceptedAt=new WeakMap()
export function accepted(button,icon){
    const current=Date.now();acceptedAt.set(button,current)
    button.classList.add('assetChosen')
    button.innerHTML=icon('check')
    popGlyph(button.firstElementChild)
    setTimeout(()=>{
        if(!button.isConnected||acceptedAt.get(button)!==current)return
        button.classList.remove('assetChosen');button.innerHTML=icon('plus')
        popGlyph(button.firstElementChild)
    },1350)
}

// The OS owns the outer window transition. Ease the few surfaces that change size
// inside the WebView, without writing layout sizes or re-rendering video each frame.
export function windowMotion(){
    const root=document.documentElement
    const targets='#stage canvas:not([hidden]),#stage video:not([hidden]),main aside,#timeline,#controls,#home:not([hidden]) .shelf'
    let before=null,lastState=root.classList.contains('maximized'),lastSize=[innerWidth,innerHeight],resizeAt=0
    const eligible=()=>!reduced.matches&&!root.classList.contains('mini')&&!document.fullscreenElement&&!document.querySelector('dialog[open]')
    const parts=()=>[...document.querySelectorAll(targets)].filter(el=>el.offsetWidth&&el.offsetHeight)
    function capture(){
        before=eligible()?{time:performance.now(),width:innerWidth,height:innerHeight,items:parts().map(el=>[el,dim(el)])}:null
    }
    function fit(){
        const data=before
        if(!data||innerWidth===data.width&&innerHeight===data.height)return
        before=null
        if(!eligible()||performance.now()-data.time>850)return
        const dx=innerWidth-data.width,dy=innerHeight-data.height
        if(Math.max(Math.abs(dx),Math.abs(dy))<8)return
        const batch=data.items.filter(([el])=>el.isConnected).map(([el,old])=>[el,old,dim(el)])
        for(const [el,old,next] of batch){
            if(!next.width||!next.height)continue
            const media=el.id==='canvas'||el.id==='video'
            const x=clamp(old.x+old.width/2+dx/2-next.x-next.width/2,-42,42)
            const y=clamp(old.y+old.height/2+dy/2-next.y-next.height/2,-32,32)
            const scale=media?clamp(old.width/next.width,.84,1.12):clamp(Math.sqrt(old.width*old.height/(next.width*next.height)),.969,1.026)
            if(Math.abs(x)+Math.abs(y)<.5&&Math.abs(scale-1)<.002)continue
            animate(el,'window',frames(.36,.90,p=>{
                const left=1-p
                return {transform:'translate3d('+x*left+'px,'+y*left+'px,0) scale('+(1+(scale-1)*left)+')'}
            }))
        }
    }
    function stateChanged(){
        const now=root.classList.contains('maximized')
        if(now===lastState)return
        lastState=now
        if(eligible()){
            const glyph=document.querySelector('#maxWindow svg'+(now?'.restoreIcon':':first-child'))
            if(glyph)animate(glyph,'swap',frames(.28,.84,p=>({transform:'scale('+(.72+.28*p)+')'})))
        }
        fit()
    }
    addEventListener('resize',()=>{
        const w=innerWidth,h=innerHeight
        if(before)fit()
        else if(eligible()&&performance.now()-resizeAt>160&&Math.abs(lastSize[0]-w)>80&&Math.abs(lastSize[1]-h)>32){
            // Also cover Win+Up and the system menu. Resizing by dragging an edge
            // never runs a new animation on every resize event.
            const scale=clamp(Math.min(lastSize[0]/w,lastSize[1]/h),.916,1.065)
            for(const el of parts())if(['canvas','video','controls'].includes(el.id)||el.classList.contains('shelf')){
                animate(el,'window',frames(.34,.9,p=>({transform:'scale('+(1+(scale-1)*(1-p))+')'})))
            }
        }
        lastSize=[w,h];resizeAt=performance.now()
    })
    new MutationObserver(stateChanged).observe(root,{attributes:true,attributeFilter:['class']})
    return capture
}
