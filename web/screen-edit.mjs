import {geometry,cameraAt} from './motion.mjs'
import {cropFocus} from './scenes.mjs'
import {dimensions,clamp} from './engine.mjs'

// A point belongs to the original video. Neither window size, padding, nor a
// later change in output ratio should move it to a different pixel.
export function zoomInterval(m,o,t,index=-1){
    let lo=0,hi=m.duration
    for(const [i,[a,b]] of o.zooms.entries()){
        if(i===index||index<0&&a<=t&&t<b)return {index:i,range:o.zooms[i].slice()}
        if(b<=t)lo=Math.max(lo,b)
        if(a>=t)hi=Math.min(hi,a)
    }
    if(index!==-1||o.zooms.length>=1000)return null
    const cut=o.cuts.find(([a,b])=>a<=t&&t<b)??o.cuts.at(-1)
    lo=Math.max(lo,cut[0]);hi=Math.min(hi,cut[1])
    const a=Math.max(lo,t-.68),b=Math.min(hi,t+1.55)
    if(b-a<.08)return null
    return {index:-1,range:[a,b,.5,.5,1.6,'manual']}
}

function projection(m,o,t,camera){
    const [w,h]=dimensions(m,o,900)
    return {...geometry(w,h,m,o,t,camera,cropFocus(m,o,t)),w,h}
}
export function focusCrop(m,o,t,x,y,z){
    const b=projection(m,o,t,{x,y,z})
    const left=Math.max(0,b.X),top=Math.max(0,b.Y)
    return {left:clamp((left-b.xx)/b.ww,0,1),top:clamp((top-b.yy)/b.hh,0,1),
        width:(Math.min(b.w,b.X+b.W)-left)/b.ww,height:(Math.min(b.h,b.Y+b.H)-top)/b.hh}
}
const pct=v=>(100*v)+'%'
const pointStyle=(el,x,y)=>{el.style.left=pct(x);el.style.top=pct(y)}
function videoRect(node){
    const r=node.getBoundingClientRect()
    const ratio=(node.videoWidth||node.width)/(node.videoHeight||node.height)
    const w=Math.min(r.width,r.height*ratio),h=Math.min(r.height,r.width/ratio)
    return {x:r.left+(r.width-w)/2,y:r.top+(r.height-h)/2,w,h}
}
export function previewPoint(m,o,t,node,e){
    const r=videoRect(node),b=projection(m,o,t)
    const x=(e.clientX-r.x)/r.w*b.w,y=(e.clientY-r.y)/r.h*b.h
    if(x<b.X||y<b.Y||x>b.X+b.W||y>b.Y+b.H)return null
    return [clamp((x-b.xx)/b.ww,0,1),clamp((y-b.yy)/b.hh,0,1)]
}

export function zoomPointPicker({$,icon,context,apply,begin}){
    const stage=$('stage'),canvas=$('canvas')
    stage.insertAdjacentHTML('beforeend',
        '<div id="focusPicker" hidden role="group" aria-label="Choose a zoom point">'+
        '<div id="focusBar">'+icon('crosshair')+'<strong>Click where to zoom</strong><span>Scroll to adjust</span>'+
        '<b id="focusScale"></b><button id="cancelFocus" type="button" aria-label="Cancel zoom point" title="Cancel (Esc)">'+icon('x')+'</button></div>'+
        '<div id="focusArea"><div id="focusFrame" role="button" tabindex="0" aria-label="Choose a point with the mouse or use arrows and Enter">'+
        '<canvas id="focusSource"></canvas><div id="focusMask"></div><i id="focusDot"></i></div></div></div>'+
        '<button id="focusPin" hidden title="Drag to move the zoom point or click to choose again" aria-label="Move zoom point"></button>')
    const picker=$('focusPicker'),frame=$('focusFrame'),area=$('focusArea'),layer=$('focusSource')
    const mask=$('focusMask'),dot=$('focusDot'),pin=$('focusPin')
    let pick=null,grip=null,drag=null
    function update(){
        if(!pick)return
        const {m,o,t,range:[,,x,y,z]}=pick
        const b=focusCrop(m,o,t,x,y,z)
        pointStyle(mask,b.left,b.top)
        mask.style.width=pct(b.width);mask.style.height=pct(b.height)
        pointStyle(dot,x,y)
        $('focusScale').textContent=Number(z.toFixed(2))+'×'
    }
    function adjust(amount){
        pick.range[4]=clamp(Math.round((pick.range[4]+amount)*20)/20,1.05,3)
        update()
    }
    function showFrame(){
        const video=$('video')
        if(!pick||video.readyState<2)return
        const {m}=pick,k=Math.min(1,1920/m.w,1440/m.h)
        layer.width=Math.max(1,Math.round(k*m.w));layer.height=Math.max(1,Math.round(k*m.h))
        layer.getContext('2d',{alpha:false}).drawImage(video,0,0,layer.width,layer.height)
    }
    function layout(){
        if(!pick)return
        const {m}=pick,k=Math.min(area.clientWidth/m.w,area.clientHeight/m.h)
        frame.style.width=(m.w*k)+'px';frame.style.height=(m.h*k)+'px'
        update()
    }
    function marker(){
        const v=context(),video=$('video')
        pin.hidden=true
        if(pick||!v||v.playing||v.panel!=='cursor'||v.zoom<0||canvas.hidden||video.seeking)return
        const {m,o,zoom}=v,z=o.zooms[zoom],t=video.currentTime
        if(!z||z[6]||z[5]==='auto'||t<z[0]||t>z[1]||o.short?.version===2&&['stream','steps'].includes(o.short.id))return
        const b=projection(m,o,t),r=videoRect(canvas)
        if(!r.w||!r.h)return
        movePin(r.x+r.w*(b.xx+b.ww*z[2])/b.w,r.y+r.h*(b.yy+b.hh*z[3])/b.h)
        pin.hidden=false
    }
    function movePin(x,y){
        const s=stage.getBoundingClientRect()
        if(s.width&&s.height)pointStyle(pin,(x-s.left)/s.width,(y-s.top)/s.height)
    }
    function close(){
        if(!pick&&!drag)return
        pick=null;grip=null;drag=null
        stage.classList.remove('aiming')
        picker.hidden=true
        $('addZoom').setAttribute('aria-pressed','false')
        marker()
    }
    function start(target){
        close()
        pick=target
        if(pick.range[5]==='auto'){
            const cam=cameraAt(pick.m,pick.o,pick.t)
            pick.range[2]=cam.x;pick.range[3]=cam.y
        }
        picker.hidden=false;pin.hidden=true
        stage.classList.add('aiming')
        $('addZoom').setAttribute('aria-pressed','true')
        layout();showFrame();frame.focus({preventScroll:true})
    }
    function commit(){
        const editing=pick
        close()
        if(editing)apply(editing)
    }
    function track(e){
        const r=frame.getBoundingClientRect()
        pick.range[2]=clamp((e.clientX-r.left)/r.width,0,1)
        pick.range[3]=clamp((e.clientY-r.top)/r.height,0,1)
        update()
    }
    frame.onpointerdown=e=>{
        if(!pick||!e.isPrimary||e.button!==0)return
        grip=e.pointerId;frame.setPointerCapture(grip);track(e);e.preventDefault()
    }
    frame.onpointermove=e=>{
        if(pick&&(grip===e.pointerId||grip===null&&!e.buttons))track(e)
    }
    frame.onpointerup=e=>{if(pick&&e.pointerId===grip){track(e);commit()}}
    frame.onpointercancel=()=>close()
    frame.onlostpointercapture=()=>{grip=null}
    frame.onwheel=e=>{
        if(!pick||e.ctrlKey)return
        e.preventDefault()
        adjust(e.deltaY<0?.1:-.1)
    }
    $('cancelFocus').onclick=close
    frame.oncontextmenu=e=>{e.preventDefault();close()}
    pin.onpointerdown=e=>{
        if(e.button!==0)return
        const {m,o,zoom}=context()
        const z=o.zooms[zoom]
        drag={m,o,index:zoom,t:$('video').currentTime,range:z.slice(),id:e.pointerId,x:e.clientX,y:e.clientY}
        pin.setPointerCapture(e.pointerId);e.preventDefault()
    }
    pin.onpointermove=e=>{
        if(!drag||drag.id!==e.pointerId||Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<3&&!drag.moved)return
        const {m,o,t}=drag,r=videoRect(canvas),b=projection(m,o,t)
        const x=clamp((e.clientX-r.x)*b.w/r.w,Math.max(0,b.X),Math.min(b.w,b.X+b.W))
        const y=clamp((e.clientY-r.y)*b.h/r.h,Math.max(0,b.Y),Math.min(b.h,b.Y+b.H))
        drag.range[2]=clamp((x-b.xx)/b.ww,0,1);drag.range[3]=clamp((y-b.yy)/b.hh,0,1)
        drag.moved=true
        movePin(r.x+x*r.w/b.w,r.y+y*r.h/b.h)
    }
    pin.onpointerup=e=>{
        if(!drag||drag.id!==e.pointerId)return
        const target=drag;drag=null
        if(target.moved)apply(target)
        else begin(target.index)
    }
    pin.onlostpointercapture=()=>{if(drag){drag=null;marker()}}
    pin.onclick=e=>{if(!e.detail)begin(context().zoom)}
    window.addEventListener('keydown',e=>{
        if(!pick&&!drag)return
        if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();return}
        if(!pick)return
        const step=e.shiftKey?10:1
        const arrow={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[e.key]
        if(arrow){
            pick.range[2]=clamp(pick.range[2]+arrow[0]/pick.m.w,0,1)
            pick.range[3]=clamp(pick.range[3]+arrow[1]/pick.m.h,0,1)
            update()
        }else if(e.key==='Enter'&&e.target!==$('cancelFocus'))commit()
        else if(['+','=','-'].includes(e.key)&&!e.ctrlKey)adjust(e.key==='-'?-.1:.1)
        else if(e.key==='Tab'||e.target===$('cancelFocus')&&[' ','Enter'].includes(e.key))return
        else{close();return}
        e.preventDefault();e.stopPropagation()
    },true)
    window.addEventListener('pointerdown',e=>{
        if(pick&&!picker.contains(e.target)&&!e.target.closest('#addZoom,#insert,#setFocus'))close()
    },true)
    stage.addEventListener('seeked',showFrame,true)
    stage.addEventListener('loadeddata',showFrame,true)
    const sensor=new ResizeObserver(()=>{layout();marker()})
    for(const node of [area,stage,canvas])sensor.observe(node)
    return {start,close,marker,active:()=>!!pick}
}
