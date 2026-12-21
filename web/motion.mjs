// All coordinates are fractions of the source, and all events use source time.
// Each exported frame is seekable. Playback and rendering share the same camera.
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v))
const mix=(a,b,u)=>a+(b-a)*u
const smooth=t=>{const u=clamp(t);return u*u*u*(10+u*(6*u-15))}
const cubic=t=>{const u=clamp(t);return u*u*(3-2*u)}
const indexAfter=(points,t)=>{
    let lo=0,hi=points.length
    while(lo<hi){const i=(lo+hi)>>>1;if(points[i][0]<=t)lo=i+1;else hi=i}
    return lo
}
export const motionDefaults={
    zoomStyle:'smooth',zoomBlur:45,panBlur:55,zoomSpeed:100,zoomScale:1.75,follow:true,
    pointer:'system',idle:0,tilt:true,clickStyle:'pulse',tail:'still',shadow:36
}
// Keep the three amounts in the project. One switch gates every sampling pass
// in preview, in the frames sent to Astra and in the export compositor.
export const blurEnabled=o=>o.motionBlur!==false&&!!(o.zoomBlur||o.panBlur||o.blur)
export function withMotionBlur(o,enabled){
    const next={...o,motionBlur:!!enabled}
    if(enabled&&!blurEnabled(next))Object.assign(next,{blur:60,zoomBlur:45,panBlur:55})
    return next
}
export function cleanScreen(o,m){
    const next={...o,screenStyle:'clean',motionBlur:false,
        pad:0,radius:0,shadow:0,smooth:0,size:100,tilt:false,follow:false,
        rings:false,clickStyle:'none',tail:'normal',idle:0,
        zooms:o.zooms.filter(z=>z[5]!=='auto')}
    if(o.wallpaper==='milk'&&(o.screenStyle==='studio'||o.pad===7&&o.radius===22))delete next.wallpaper
    if(o.short?.id==='steps'||m?.track?.length&&!m.faces?.length)next.autoFace=false
    return next
}
export function automaticZooms(m,amount=1.75){
    const out=[]
    for(const [t,x,y] of m.clicks){
        if(t<0||t>m.duration)continue
        const prev=out.at(-1)
        // A flurry of clicks is one continuous camera move. Reframing uses all clicks.
        if(prev&&t-prev[1]<1.22)prev[1]=Math.min(t+1.87,m.duration)
        else if(out.length<1000)out.push([Math.max(0,t-.64),Math.min(m.duration,t+1.87),x,y,amount,'auto'])
    }
    return out
}
const zoomClicks=new WeakMap()
function anchors(z,m){
    const [a,b]=z,c=zoomClicks.get(z)
    if(c&&c.a===a&&c.b===b&&c.src===m.clicks)return c.pts
    const pts=m.clicks.slice(indexAfter(m.clicks,a-1e-6),indexAfter(m.clicks,b))
    zoomClicks.set(z,{a,b,src:m.clicks,pts})
    return pts
}
// Interpolate the final approach, so the new control is in focus on the click.
function target(pts,t,span){
    const i=indexAfter(pts,t)
    const p=pts[Math.max(0,i-1)],q=pts[i]
    if(!i||!q)return [p[1],p[2]]
    const dist=Math.hypot(q[1]-p[1],q[2]-p[2])
    const duration=Math.min(q[0]-p[0],span*(.66+clamp(dist)*.8))
    const u=smooth(1-(q[0]-t)/Math.max(.001,duration))
    return [mix(p[1],q[1],u),mix(p[2],q[2],u)]
}
export function cameraAt(m,o,t){
    const zoom=o.zooms.find(([a,b,,,,,off])=>!off&&t>=a&&t<=b)
    if(!zoom)return {z:1,x:.5,y:.5}
    const [a,b,x,y,amount,mode]=zoom
    const auto=mode==='auto'
    const pts=auto?anchors(zoom,m):null
    if(auto&&!pts.length)return {z:1,x:.5,y:.5}
    const focused=o.zoomStyle==='focused'
    const span=(focused?.39:.59)*100/(o.zoomSpeed||100)
    const enter=Math.min(span,(b-a)*.48,auto?Math.max(.11,pts[0][0]-a):Infinity)
    const exit=Math.min(zoom[7]==='typing'?.22:span*1.07,(b-a)*.48,auto?Math.max(.11,b-pts.at(-1)[0]):Infinity)
    const phase=Math.min((t-a)/Math.max(.001,enter),(b-t)/Math.max(.001,exit))
    const z=1+(amount-1)*(focused?cubic(phase):smooth(phase))
    let [fx,fy]=auto?target(pts,t,span):[x,y]
    if(auto&&o.follow!==false&&m.track.length){
        const p=pointerAt(m,t,Math.max(68,o.smooth),o)
        // Keep the pointer in view when a user moves toward the next control.
        if(p?.visible){
            const adjust=(a,b)=>{
                const delta=b-a,excess=Math.max(0,Math.abs(delta)-.26/amount)
                return a+Math.sign(delta)*excess*cubic(excess*amount*6)
            }
            fx=adjust(fx,p.x);fy=adjust(fy,p.y)
        }
    }
    return {z,x:fx,y:fy}
}
function axisOffset(origin,extent,screen,focus,z){
    const left=Math.max(origin,0),right=Math.min(origin+extent,screen)
    const center=(left+right)*.5
    const end=clamp(center-extent*focus*z,right-extent*z,left)
    // Blend towards a stable focal point without a discontinuity near 1x.
    const pinned=origin-extent*focus*(z-1)
    return mix(clamp(pinned,right-extent*z,left),end,cubic((z-1)/.50))
}
export function geometry(w,h,m,o,t,cam=cameraAt(m,o,t),frame=null){
    const k=(o.fit==='cover'?Math.max:Math.min)(w/m.w,h/m.h)*(1-o.pad*.02)
    const W=m.w*k,H=m.h*k,focus=frame??[o.short?.focus/100||0,.5]
    const X=(w-W)*(W>w&&o.short?clamp(focus[0]):.5),Y=(h-H)*(H>h&&frame?clamp(focus[1]):.5)
    const {z,x,y}=cam
    return {X,Y,W,H,z,xx:axisOffset(X,W,w,x,z),yy:axisOffset(Y,H,h,y,z),ww:W*z,hh:H*z}
}
function samplePosition(track,t,sigma,lo){
    const p=track[Math.max(0,lo-1)]
    if(!p||!p[4]||sigma<.0001)return p
    let x=0,y=0,n=0,i=Math.max(0,lo-1)
    const radius=sigma*3
    while(i>0&&track[i][0]>t-radius&&track[i-1][4])i--
    // Integrate events by the duration for which they were displayed.
    // This keeps pauses stationary with irregular mouse polling intervals.
    for(;i<track.length;i++){
        let a=track[i],b=track[i+1]
        if(!a[4]||a[0]>t+radius)break
        const start=Math.max(i?a[0]:-Infinity,t-radius),end=Math.min(b?.[0]??Infinity,t+radius)
        if(end<=start)continue
        const dt=end-start,steps=Math.max(1,Math.ceil(dt/(sigma*.5)))
        for(let j=0;j<steps;j++){
            const when=start+dt*(j+.5)/steps
            const weight=Math.exp(-.5*((when-t)/sigma)**2)*dt/steps
            x+=a[1]*weight;y+=a[2]*weight;n+=weight
        }
    }
    return n?[t,x/n,y/n]:p
}
export function pointerAt(m,t,amount=65,opts={}){
    const track=m.track
    if(!track?.length)return null
    const end=opts.cuts?.at(-1)?.[1]??m.duration
    if(opts.tail==='still'&&end>1.3&&t>end-.32&&!(m.clicks.at(-1)?.[0]>end-.38))t=end-.32
    const lo=indexAfter(track,t),p=track[Math.max(0,lo-1)]
    if(!p[4])return {visible:false,alpha:0}
    const sigma=.00115*amount
    let [,x,y]=samplePosition(track,t,sigma,lo)
    const idx=indexAfter(m.clicks,t)
    const near=[m.clicks[idx-1],m.clicks[idx]].filter(Boolean).sort((a,b)=>Math.abs(a[0]-t)-Math.abs(b[0]-t))[0]
    if(near&&amount>0){
        const u=1-smooth(Math.abs(t-near[0])/(sigma*1.4+.055))
        x=mix(x,near[1],u);y=mix(y,near[2],u)
    }
    if(opts.tail==='loop'&&end>1.25&&t>end-.7){
        const first=track[Math.max(0,indexAfter(track,opts.cuts?.[0][0]||0)-1)]
        if(first?.[4]){const u=smooth((t-end+.7)/.7);x=mix(x,first[1],u);y=mix(y,first[2],u)}
    }
    const idle=opts.idle||0
    const alpha=idle?1-cubic((t-p[0]-idle)/.24):1
    return {x,y,visible:alpha>0,alpha,kind:p[5]||'arrow',held:p[6]}
}
const shape=(g,kind,size,tilt,shadow)=>{
    g.save()
    g.scale(size,size);g.rotate(tilt)
    if(shadow){g.shadowColor='#0008';g.shadowBlur=3*size;g.shadowOffsetY=1.6*size}
    g.lineJoin='round';g.lineCap='round';g.lineWidth=3.1;g.strokeStyle='white';g.fillStyle='#13141a'
    g.beginPath()
    if(kind==='touch'){
        g.arc(0,0,13,0,Math.PI*2);g.fillStyle='#16162299'
    }else if(kind==='text'){
        for(let i of [-1,1]){
            g.moveTo(0,0);g.lineTo(0,i*14);g.quadraticCurveTo(-2,i*17,-6,i*17)
            g.moveTo(0,i*14);g.quadraticCurveTo(2,i*17,6,i*17)
        }
        g.lineWidth=5;g.stroke();g.lineWidth=2.5;g.strokeStyle='#111';g.shadowColor='transparent';g.stroke()
        g.restore();return
    }else if(kind==='hand'){
        g.moveTo(-3,16);g.lineTo(-3,2);g.bezierCurveTo(-3,-3,3,-3,3,2);g.lineTo(3,13)
        for(let j=0;j<3;j++){
            const x=3+6*j,y=13+j*2
            g.bezierCurveTo(x,y-5,x+6,y-5,x+6,y);g.lineTo(x+6,y+3)
        }
        g.quadraticCurveTo(21,25,16,32);g.lineTo(2,32);g.lineTo(-11,18)
        g.quadraticCurveTo(-12,11,-3,18);g.closePath()
    }else{
        g.moveTo(0,0);g.lineTo(1,30);g.lineTo(8,23);g.lineTo(14,36);g.lineTo(20,33);g.lineTo(14,21);g.lineTo(25,21);g.closePath()
        if(kind==='light'){g.fillStyle='white';g.strokeStyle='#17171b';g.lineWidth=2.3}
    }
    g.stroke();g.shadowColor='transparent';g.fill();g.restore()
}
let canvasFactory=(w,h)=>new OffscreenCanvas(w,h)
export function useCanvasFactory(fn){canvasFactory=fn}
const buffers=new WeakMap()
function pointerLayer(g,w,h){
    let layer=buffers.get(g)
    if(!layer||layer.width<w||layer.height<h){
        layer=canvasFactory(Math.ceil(w/128)*128,Math.ceil(h/128)*128)
        buffers.set(g,layer)
    }
    const layerCtx=layer.getContext('2d')
    layerCtx.clearRect(0,0,layer.width,layer.height)
    return layerCtx
}
function drawPointer(g,m,o,t,box,unit){
    const p=pointerAt(m,t,o.smooth,o)
    if(!p?.visible)return
    const {xx,yy,ww,hh}=box
    const x=xx+ww*p.x,y=yy+hh*p.y
    let size=o.size*.01*unit
    const idx=indexAfter(m.clicks,t)
    const last=m.clicks[idx-1]
    const age=last?(t-last[0])/.43:10
    if(age>=0&&age<1&&o.clickStyle!=='none'){
        if(o.rings&&o.clickStyle!=='press'){
            const cx=xx+ww*last[1],cy=yy+hh*last[2]
            g.save();g.globalAlpha=(1-age)**1.3
            g.beginPath();g.arc(cx,cy,size*(7+28*(1-(1-age)**2)),0,Math.PI*2)
            g.lineWidth=2.4*unit;g.strokeStyle='#fff';g.stroke()
            g.fillStyle=o.clickStyle==='ring'?'#100d160f':'#9767ff75';g.fill();g.restore()
        }
        size*=1-.19*Math.sin(Math.PI*clamp(age*1.75))
    }
    const strength=blurEnabled(o)?o.blur:0
    const q=strength||o.tilt?pointerAt(m,t-.016,o.smooth,o):null
    const dx=q?.visible?(p.x-q.x)*ww:0,dy=q?.visible?(p.y-q.y)*hh:0
    const tilt=o.tilt?clamp(dx/(100*unit),-.25,.25):0
    const kind=o.pointer==='system'?p.kind:o.pointer
    const blur=Math.min(strength*.015,36*size/(.001+Math.hypot(dx,dy)))
    const len=Math.hypot(dx,dy)*blur
    g.save()
    g.globalAlpha=p.alpha
    if(len<1.3||!strength){
        g.translate(x,y);shape(g,kind,size,tilt,true)
    }else{
        // Integrate premultiplied samples into a transparent layer. No opaque
        // cursor is stamped over a row of ghosts.
        const r=Math.ceil(48*size+5),vx=dx*blur,vy=dy*blur
        const left=Math.floor(x-Math.max(0,vx))-r,top=Math.floor(y-Math.max(0,vy))-r
        const layer=pointerLayer(g,2*r+Math.abs(vx)+4,2*r+Math.abs(vy)+4)
        const count=clamp(Math.ceil(len/1.4),4,48)
        layer.save();layer.globalCompositeOperation='lighter';layer.globalAlpha=1/count
        for(let i=0;i<count;i++){
            const u=i/(count-1)
            layer.save();layer.translate(x-left-vx*u,y-top-vy*u)
            shape(layer,kind,size,tilt,false);layer.restore()
        }
        layer.restore()
        g.shadowColor='#0007';g.shadowBlur=2*size;g.shadowOffsetY=size
        g.drawImage(layer.canvas,left,top)
    }
    g.restore()
}
export function drawScreen(g,src,m,o,t,focus=null){
    const {width:w,height:h}=g.canvas,unit=Math.min(w,h)/900
    const cam=cameraAt(m,o,t)
    const box=geometry(w,h,m,o,t,cam,focus)
    const {X,Y,W,H}=box
    g.save()
    g.beginPath();g.roundRect(X,Y,W,H,o.radius*unit)
    if((o.pad||o.radius)&&o.shadow!==0){
        g.shadowColor='#08042375';g.shadowBlur=(o.shadow??36)*unit;g.shadowOffsetY=(o.shadow??36)*.34*unit;g.fillStyle='#15141a';g.fill()
        g.shadowColor='transparent';g.shadowOffsetY=0
    }
    g.clip()
    let count=1
    if(cam.z>1&&blurEnabled(o)&&(o.zoomBlur||o.panBlur)){
        const prev=cameraAt(m,o,t-.015)
        const travel=Math.abs(prev.z-cam.z)*Math.max(W,H)*(o.zoomBlur||0)/100+
            (cam.z-1)*Math.hypot(W*(prev.x-cam.x),H*(prev.y-cam.y))*(o.panBlur||0)/100
        count=clamp(Math.ceil(travel/2.6),1,9)
    }
    for(let i=count-1;i>=0;i--){
        let b=box
        if(i){
            const delta=.015*i/(count-1)
            const scale=cameraAt(m,o,t-delta*(o.zoomBlur||0)/100)
            const pan=cameraAt(m,o,t-delta*(o.panBlur||0)/100)
            b=geometry(w,h,m,o,t,{...pan,z:scale.z},focus)
        }
        g.globalAlpha=1/(count-i)
        g.drawImage(src,b.xx,b.yy,b.ww,b.hh)
    }
    g.globalAlpha=1
    if(!m.cursorEmbedded&&o.show&&m.track.length)drawPointer(g,m,o,t,box,unit)
    g.restore()
    return box
}

