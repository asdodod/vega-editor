// Values are fractions of the rendered canvas. Opposite corners stay fixed.
const limit=(v,a,b)=>Math.max(a,Math.min(b,v))
export function resizedBox(b,corner,dx,dy,w,h){
    if(!corner){
        let x=limit(b.x+dx,0,1-b.w),y=limit(b.y+dy,0,1-b.h)
        if(Math.abs(x+b.w/2-.5)*w<5)x=.5-b.w/2
        if(Math.abs(y+b.h/2-.5)*h<5)y=.5-b.h/2
        return {x,y,w:b.w,h:b.h}
    }
    const sx=corner.includes('w')?-1:1,sy=corner.includes('n')?-1:1
    const ax=sx<0?b.x+b.w:b.x,ay=sy<0?b.y+b.h:b.y
    const max=Math.min((sx<0?ax:1-ax)/b.baseW,(sy<0?ay:1-ay)/b.baseH,b.limit||1)
    const min=Math.min(max,Math.max(.025,Math.min(.22,20/Math.min(w*b.baseW,h*b.baseH))))
    const a=b.baseW*w,c=b.baseH*h
    const scale=limit(((b.w+sx*dx)*w*a+(b.h+sy*dy)*h*c)/(a*a+c*c),min,max)
    const nw=b.baseW*scale,nh=b.baseH*scale
    return {x:sx<0?ax-nw:ax,y:sy<0?ay-nh:ay,w:nw,h:nh}
}
export function transformBox({stage,canvas,read,write,commit,rollback}){
    const box=document.createElement('div')
    box.id='transformBox';box.hidden=true
    box.innerHTML=['nw','ne','se','sw'].map((dir,i)=>'<button type="button" class="resizeDot" data-corner="'+dir+'" aria-label="Resize from '+['top left','top right','bottom right','bottom left'][i]+'"></button>').join('')
    stage.append(box)
    let drag=null
    const pct=n=>100*n+'%'
    function redraw(){
        const b=read()
        if(!b||canvas.hidden||stage.classList.contains('aiming')){box.hidden=true;return}
        const r=canvas.getBoundingClientRect(),s=stage.getBoundingClientRect()
        if(!s.width||!s.height||!r.width||!r.height){box.hidden=true;return}
        box.hidden=false
        Object.assign(box.style,{left:pct((r.left-s.left+r.width*b.x)/s.width),top:pct((r.top-s.top+r.height*b.y)/s.height),
            width:pct(b.w*r.width/s.width),height:pct(b.h*r.height/s.height)})
    }
    box.onpointerdown=e=>{
        if(e.button!==0||!e.isPrimary||drag)return
        const b=read()
        if(!b)return
        e.preventDefault();e.stopPropagation()
        drag={b,corner:e.target.dataset.corner,x:e.clientX,y:e.clientY,id:e.pointerId,r:canvas.getBoundingClientRect()}
        box.setPointerCapture(e.pointerId)
    }
    box.onpointermove=e=>{
        if(!drag||drag.id!==e.pointerId)return
        const {b,corner,r}=drag
        const dx=e.clientX-drag.x,dy=e.clientY-drag.y
        if(!drag.changed&&Math.hypot(dx,dy)<2)return
        drag.changed=true
        write(resizedBox(b,corner,dx/r.width,dy/r.height,r.width,r.height),b)
        redraw()
    }
    function finish(save){
        const changed=drag?.changed
        drag=null
        if(changed)(save?commit:rollback)()
        redraw()
    }
    box.onpointerup=e=>{if(drag?.id===e.pointerId)finish(true)}
    box.onpointercancel=box.onlostpointercapture=()=>{if(drag)finish(false)}
    window.addEventListener('keydown',e=>{
        if(drag&&e.key==='Escape'){e.preventDefault();e.stopPropagation();finish(false)}
    },true)
    const observer=new ResizeObserver(redraw)
    observer.observe(stage);observer.observe(canvas)
    return {redraw,hide(){box.hidden=true;drag=null}}
}
