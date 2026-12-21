// A refractive lip for small controls. The centre stays flat so labels remain crisp.
// The neutral map is 50% red and green. Normals come from a rounded rectangle.
const ns='http://www.w3.org/2000/svg'
const node=(tag,attrs={})=>{
    const item=document.createElementNS(ns,tag)
    for(const [key,value] of Object.entries(attrs))item.setAttribute(key,String(value))
    return item
}
function mapFor(w,h){
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=h
    const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(w,h)
    const r=Math.min(w,h)/2,edge=Math.min(12,r*.53)
    for(let y=0;y<h;y++){
        for(let x=0;x<w;x++){
            const cx=Math.min(w-r,Math.max(r,x+.5)),cy=Math.min(h-r,Math.max(r,y+.5))
            const dx=cx-x-.5,dy=cy-y-.5,d=Math.hypot(dx,dy)||1
            const lip=Math.min(1,Math.max(0,(r-d)/edge))
            const bend=100*(1-lip)**1.7-25*Math.sin(lip*Math.PI)
            const idx=(y*w+x)*4
            pixels.data[idx]=128+bend*dx/d
            pixels.data[idx+1]=128+bend*dy/d
            pixels.data[idx+2]=128
            pixels.data[idx+3]=255
        }
    }
    ctx.putImageData(pixels,0,0)
    return canvas.toDataURL()
}
export function liquidGlass({prefs,remember}){
    const root=document.documentElement
    const reduce=matchMedia('(prefers-reduced-transparency:reduce)')
    const dark=matchMedia('(prefers-color-scheme:dark)')
    let preview
    const theme=()=>{
        const mode=preview||prefs.theme||'system'
        root.dataset.theme=mode==='system'?(dark.matches?'dark':'light'):mode
        const size=Math.min(135,Math.max(80,prefs.interfaceScale||100))
        if(window.__VEGA_RUST__){
            window.ipc?.postMessage('theme-'+root.dataset.theme)
            window.ipc?.postMessage('scale-'+size)
            root.style.setProperty('--zoom','1')
        }else root.style.setProperty('--zoom',size/100)
    }
    theme();dark.addEventListener('change',theme)
    const motion=matchMedia('(prefers-reduced-motion:reduce)')
    const defs=node('svg',{width:0,height:0,'aria-hidden':'true'})
    defs.style.position='absolute'
    document.body.append(defs)
    const registry=new Map()
    const targets=[...document.querySelectorAll('.toolbar,#controls')]
    function lens(el){
        const w=el.offsetWidth,h=el.offsetHeight
        if(!w||!h||h>90||w>730)return
        const item=registry.get(el)
        if(item?.w===w&&item.h===h)return
        item?.filter.remove()
        const id='lip'+targets.indexOf(el)
        const filter=node('filter',{id,x:0,y:0,width:'100%',height:'100%','color-interpolation-filters':'sRGB',filterUnits:'objectBoundingBox'})
        filter.append(node('feImage',{width:w,height:h,x:0,y:0,href:mapFor(w,h),result:'normal',preserveAspectRatio:'none'}))
        filter.append(node('feDisplacementMap',{in:'SourceGraphic',in2:'normal',scale:h*.67,xChannelSelector:'R',yChannelSelector:'G'}))
        defs.append(filter)
        registry.set(el,{w,h,filter})
        el.style.setProperty('--optics','url(#'+id+')')
    }
    const resize=new ResizeObserver(entries=>{
        if(root.dataset.glass==='solid')return
        for(const e of entries)lens(e.target)
    })
    for(const el of targets)resize.observe(el)
    const apply=()=>{
        const reduced=prefs.reduceTransparency??reduce.matches
        root.dataset.glass=reduced?'solid':prefs.glass==='clear'?'clear':'regular'
        if(!reduced)targets.forEach(lens)
    }
    apply()
    reduce.addEventListener('change',apply)
    const active='header .toolbar, #controls, .primary, nav, .segment, .modelMenu, .recordMode'
    let current,point,tick
    document.addEventListener('pointermove',e=>{
        if(motion.matches||root.dataset.glass==='solid')return
        const next=e.target.closest(active)
        if(current!==next){
            current?.style.removeProperty('--shine')
            current=next
        }
        if(!current)return
        point=e.clientX
        if(tick)return
        tick=requestAnimationFrame(()=>{
            tick=0
            if(!current)return
            const rect=current.getBoundingClientRect()
            current.style.setProperty('--shine',Math.round(100*(point-rect.left)/rect.width)+'%')
        })
    },{passive:true})
    const indicator=document.createElement('span')
    indicator.className='glassPill'
    indicator.setAttribute('aria-hidden','true')
    const nav=document.getElementById('nav')
    function movePill(){
        const selected=nav.querySelector('.active')
        indicator.hidden=!selected
        if(!selected)return
        indicator.style.transform='translateX('+(selected.offsetLeft-4)+'px)'
        indicator.style.width=selected.offsetWidth+'px'
    }
    const observer=new ResizeObserver(movePill);observer.observe(nav)
    function tabs(){
        if(!indicator.isConnected)nav.prepend(indicator)
        movePill()
    }
    function setScale(n){
        prefs.interfaceScale=Math.max(80,Math.min(135,n));remember();theme()
        if(document.getElementById('interfaceSize'))document.getElementById('interfaceSize').textContent=prefs.interfaceScale+'%'
    }
    document.addEventListener('keydown',e=>{
        if(!(e.ctrlKey||e.metaKey)||!['-','=','+','0'].includes(e.key))return
        e.preventDefault()
        setScale(e.key==='0'?100:(prefs.interfaceScale||100)+(e.key==='-'?-5:5))
    })
    function settings(toggle,select){
        return '<h3>Appearance</h3>'+select('appearance','Theme',[['system','System'],['light','Light'],['dark','Dark']],prefs.theme||'system')+
            '<div class="line"><span>Interface size</span><div class="sizes"><button id="interfaceMinus" title="Smaller (Ctrl −)">−</button><button id="interfaceSize" title="Reset (Ctrl 0)">'+(prefs.interfaceScale||100)+'%</button><button id="interfacePlus" title="Larger (Ctrl +)">+</button></div></div>'+
            select('material','Liquid Glass',[['regular','Regular'],['clear','Clear']],prefs.glass||'regular')+toggle('solidGlass','Reduce transparency',root.dataset.glass==='solid')+'<hr>'
    }
    function bind(){
        const mat=document.getElementById('material'),solid=document.getElementById('solidGlass')
        document.getElementById('appearance').onchange=e=>{prefs.theme=e.target.value;remember();theme()}
        document.getElementById('interfaceMinus').onclick=()=>setScale((prefs.interfaceScale||100)-5)
        document.getElementById('interfacePlus').onclick=()=>setScale((prefs.interfaceScale||100)+5)
        document.getElementById('interfaceSize').onclick=()=>setScale(100)
        mat.disabled=solid.checked
        solid.onchange=()=>{prefs.reduceTransparency=solid.checked;mat.disabled=solid.checked;remember();apply()}
        mat.onchange=()=>{prefs.glass=mat.value;remember();apply()}
    }
    return {tabs,settings,bind,previewTheme:mode=>{preview=mode;theme()}}
}
