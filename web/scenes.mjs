const bound=(n,a=0,b=1)=>Math.min(b,Math.max(a,n))
const ease=t=>1-Math.pow(1-bound(t),3)
const font=(g,size,face='VegaMont, Arial',weight=800)=>g.font=weight+' '+size+'px '+face
function rect(g,x,y,w,h,r,c){
    g.fillStyle=c;g.beginPath();g.roundRect(x,y,w,h,r);g.fill()
}


function frameCard(g,img,index,cols,w,h,ratio){
    const sw=img.width/cols,sh=img.height
    const rawW=ratio>=sw/sh?sw:sh*ratio,rawH=ratio>=sw/sh?sw/ratio:sh
    const srcAspect=w/h
    const tw=srcAspect>ratio?rawW:rawH*srcAspect,th=srcAspect>ratio?rawW/srcAspect:rawH
    g.drawImage(img,index*sw+(sw-tw)/2,(sh-th)/2,tw,th,-w/2,-h/2,w,h)
}
function fan(g,m,o,t,s,assets){
    const sheet=assets.cards||assets.thumb
    const custom=(o.sources||[]).filter(a=>!a.photo&&assets.images?.get(a.id)?.width)
    if(!sheet?.width&&custom.length<2)return
    const {width:w,height:h}=g.canvas,cols=18
    const samples=custom.length>=2?custom.slice(0,5):[...new Set(s.examples.map(t=>bound(Math.floor(t/m.duration*cols),0,cols-1)))]
    if(samples.length<2)return
    const start=t-s.start,end=s.end-t
    const p=Math.min(ease(start/.19),ease(end/.29))
    const lip=.415*h,base=w*.5,unit=w/900
    g.save()
    g.translate(0,lip*(p-1))
    g.beginPath();g.rect(0,0,w,lip);g.clip()
    const red=g.createRadialGradient(w*.5,lip*.7,w*.04,w*.49,lip*.57,w*.64)
    const accent=o.short?.accent
    red.addColorStop(0,accent||'#ff7056');red.addColorStop(.52,accent||'#e1392c');red.addColorStop(1,accent?'#1d1924':'#970c1a')
    g.fillStyle=red;g.fillRect(0,0,w,lip)
    g.strokeStyle='#fff1';g.lineWidth=unit*1.4
    for(let i=1;i<6;i++){g.beginPath();g.ellipse(w*.5,lip*.77,w*i*.16,w*i*.123,0,0,Math.PI*2);g.stroke()}
    const half=(samples.length-1)/2
    const order=samples.map((item,i)=>({item,i,k:(i-half)/half})).sort((a,b)=>Math.abs(b.k)-Math.abs(a.k))
    for(const {item,i,k} of order){
        const step=bound((start-.075*i)/.42),fly=1+(1.3*(step-1)+2.3)*(step-1)**2*(step-1)
        const a=ease(step)
        if(!a)continue
        const width=w*(samples.length===2?.465:samples.length===3?.401:.32)
        const height=width*(m.w>=m.h?1.07:1.41)
        g.save()
        g.translate(base+k*w*(samples.length===2?.197:.271)*fly,lip*(.473+.10*Math.abs(k))+(1-fly)*w*.34)
        g.rotate(k*.305*a)
        g.scale(.72+.28*fly,.72+.28*fly)
        g.globalAlpha=a
        g.shadowBlur=w*.038;g.shadowOffsetY=w*.022;g.shadowColor='#3c031d83'
        rect(g,-width/2-4*unit,-height/2-4*unit,width+8*unit,height+8*unit,21*unit,'#fff')
        g.shadowColor='transparent'
        g.save()
        g.beginPath();g.roundRect(-width/2,-height/2,width,height,17*unit);g.clip()
        if(typeof item==='number')frameCard(g,sheet,item,cols,width,height,m.w/m.h)
        else crop(g,assets.images.get(item.id),-width/2,-height/2,width,height)
        g.restore()
        g.translate(0,height*.49)
        g.beginPath();g.arc(0,0,29*unit,0,Math.PI*2);g.fillStyle='#fffdf8';g.fill()
        g.textBaseline='middle';g.textAlign='center';g.fillStyle='#551414';font(g,31*unit)
        g.fillText(String(i+1),0,unit)
        g.restore()
    }
    g.restore()
    return p
}
export function cropFocus(m,o,t){
    if(!o.short||o.fit!=='cover')return null
    const visible=(o.ratio==='portrait'?9/16:1)/(m.w/m.h)
    if(visible>=1)return null
    let center=subjectAt(m,t)
    if(o.autoFace&&center)return [bound((center.x-visible/2)/(1-visible)),center.y]
    if(o.show&&m.track.length&&o.autoFace){
        const i=m.clicks.findIndex(c=>c[0]>t)
        const next=i>=0?m.clicks[i]:null,prev=m.clicks[(i<0?m.clicks.length:i)-1]
        const x0=prev?.[1]??next?.[1]??.5
        const x1=next?.[1]??x0
        const k=next?ease(1-(next[0]-t)/.67):0
        return [bound(((1-k)*x0+k*x1-visible/2)/(1-visible)),.5]
    }
    return null
}
function screenWindow(g,src,m,t,anchor=.5){
    const {width:w,height:h}=g.canvas
    const ww=w*.925,hh=Math.min(h*.38,ww*m.h/m.w),top=h*anchor-hh/2
    g.save()
    g.shadowColor='#0a081f6f';g.shadowBlur=w*.053;g.shadowOffsetY=w*.018
    rect(g,(w-ww)/2,top,ww,hh,w*.026,'#10111a')
    g.clip();g.shadowColor='transparent'
    g.drawImage(src,(w-ww)/2,top,ww,hh)
    g.restore()
}
export function verticalScene(g,src,m,o,t,s,assets){
    const {width:w,height:h}=g.canvas
    if(o.short?.version===2&&o.short.id==='steps'&&m.w/m.h>1.12){
        const part=o.cuts.find(([a,b])=>t>=a&&t<b)??o.cuts.at(-1)
        const point=o.autoFace===false?null:m.clicks.find(([at])=>at>=part[0]&&at<part[1])
        const x=point?.[1]??o.short.focus/100,y=point?.[2]??.5
        const phase=Math.min(ease((t-part[0])/.28),ease((part[1]-t)/.28))
        const top=h*.267,ww=w*.92,hh=Math.min(h*.34,ww*m.h/m.w),left=w*.04
        g.save()
        const grad=g.createLinearGradient(0,0,0,h)
        grad.addColorStop(0,'#201b30');grad.addColorStop(1,'#111217')
        g.fillStyle=grad;g.fillRect(0,0,w,h)
        const detailY=top+hh+h*(.035+.013*(1-phase)),detailH=h*.182
        g.save()
        rect(g,left,detailY,ww,detailH,w*.022,'#22222d');g.clip()
        crop(g,src,left,detailY,ww,detailH,x,y,1.46+.32*phase)
        g.restore()
        g.save()
        rect(g,left,top,ww,hh,w*.022,'#20222c');g.clip()
        g.drawImage(src,left,top,ww,hh)
        const cx=left+x*ww,cy=top+y*hh
        if(point){
            g.beginPath();g.arc(cx,cy,w*(.045+.022*(1-phase)),0,Math.PI*2)
            g.lineWidth=w*.005;g.strokeStyle=o.short.accent||'#d5c3ff';g.stroke();g.fillStyle=(o.short.accent||'#b28bff')+'37';g.fill()
        }
        g.restore();g.restore()
        return .831
    }
    if(s?.kind==='cards'){
        // A reveal that changes the framing of the live shot as the examples enter.
        const p=Math.min(ease((t-s.start)/.19),ease((s.end-t)/.29))
            const face=o.autoFace===false?null:subjectAt(m,t)
        if(p>0&&(assets.thumb?.width||assets.cards?.width||assets.images?.size>=2)){
            const top=h*.415*p
            g.save()
            g.beginPath();g.rect(0,top,w,h-top);g.clip()
            crop(g,src,0,top,w,h-top,face?.x??((o.short?.focus??50)/100),face?.y?face.y+.105:.5)
            g.restore()
        }
        if(fan(g,m,o,t,s,assets))return .434
    }
    if(o.short?.id==='stream'&&m.w>m.h){
        g.save()
        if(o.short.version===2){
            const amp=s?.kind==='game'?Math.min(ease((t-s.start)/.26),ease((s.end-t)/.31)):0
            const hh=Math.min(h*.40,w*m.h/m.w),seam=h-hh
            const x=(o.short.focus??50)/100
            g.fillStyle='#0e1014';g.fillRect(0,0,w,h)
            crop(g,src,0,0,w,seam,x,.5,1+.26*amp)
            const sw=hh*m.w/m.h
            g.drawImage(src,(w-sw)*.5,seam,sw,hh)
            const grad=g.createLinearGradient(0,seam-h*.18,0,seam)
            grad.addColorStop(0,'#04071000');grad.addColorStop(1,'#04071099')
            g.fillStyle=grad;g.fillRect(0,seam-h*.18,w,h*.18)
            g.fillStyle=o.short.accent||'#7cf3cf';g.fillRect(0,seam-w*.002,w,w*.004)
            g.restore()
            return seam/h-.064
        }
        g.fillStyle='#0c1017ad';g.fillRect(0,0,w,h)
        const x=(o.short.focus??50)/100
        const start=.185*h,stop=.556*h
        g.save()
        g.beginPath();g.roundRect(.0375*w,start,w*.925,stop-start,w*.027);g.clip()
        const amp=s?.kind==='game'?Math.min(ease((t-s.start)/.22),ease((s.end-t)/.23)):0
        crop(g,src,w*.0375,start,w*.925,stop-start,x,.49,1+.31*amp)
        g.restore()
        screenWindow(g,src,m,t,.569+Math.min(.18,(w*.925*m.h/m.w)/h/2))
        g.restore()
        return .57
    }
    return undefined
}


function darkGrid(g,w,h,v){
    g.fillStyle='#0b1010';g.fillRect(0,0,w,h)
    const u=Math.min(w/16,h/9)
    g.strokeStyle='#519d8120';g.lineWidth=u*.032
    for(let j=0;j<14;j++)for(let i=-1;i<15;i++){
        const x=w*(.12*i+(j%2)*.06+v*.006),y=h*.172*j
        g.beginPath();g.moveTo(x-.17*u,y-.14*u);g.lineTo(x,y+.14*u);g.lineTo(x+.11*u,y-.05*u)
        g.moveTo(x+.06*u,y+.14*u);g.lineTo(x+.22*u,y-.14*u);g.stroke()
    }
}
function chapter(g,w,h,s,v,left){
    const p=ease(v/.24),u=Math.min(w/16,h/9),exit=ease(left/.2)
    g.globalAlpha=Math.min(1,p*1.6,exit)
    darkGrid(g,w,h,v)
    const x=w*(p*1.07-.36)-(1-exit)*w*.68
    g.beginPath();g.moveTo(0,0);g.lineTo(x,0);g.lineTo(x-w*.14,h);g.lineTo(0,h);g.closePath()
    g.fillStyle='#31b384';g.fill()
    const label=ease((v-.08)/.22)
    g.globalAlpha=label*exit;g.fillStyle='#091311';g.textAlign='left';g.textBaseline='middle'
    if(s.total){
        g.fillStyle='#eef9ef';font(g,u*.21)
        g.textAlign='right';g.fillText(String(s.number).padStart(2,'0')+'  /  '+String(s.total).padStart(2,'0'),w*.946,h*.102)
        g.fillStyle='#091311';g.textAlign='left'
    }
    g.translate(.086*w,.53*h+u*.26*(1-label))
    font(g,u*1.98);g.fillText(String(s.number||1).padStart(2,'0'),0,-u*.24)
    font(g,.54*u)
    const lines=wrap(g,s.text,w*.478)
    for(const [i,line] of lines.slice(0,3).entries())g.fillText(line,0,u*(1.18+i*.66),w*.49)
}


function passage(g,w,h,s,v){
    // Reproduce only actual speech. No fabricated surrounding article, byline or date.
    const tall=h>w,u=Math.min(w/16,h/9)*(tall?1.42:1)
    g.fillStyle='#f8f8f4';g.fillRect(0,0,w,h)
    const left=w*(tall?.078:.133),width=w*(tall?.8:.69)
    let size=u*.69
    font(g,size,'Georgia, serif',400)
    let lines=wrap(g,s.text,width)
    while(lines.length*size*1.26>h*.56&&size>u*.31){
        size*=.94;font(g,size,'Georgia, serif',400);lines=wrap(g,s.text,width)
    }
    const y0=h*.46-(lines.length-1)*size*.64
    g.textAlign='left';g.textBaseline='middle'
    const count=lines.length
    for(const [i,line] of lines.entries()){
        let y=y0+i*size*1.28
        g.fillStyle='#161b1b';g.fillText(line,left,y,width)
        const fill=Math.min(width,g.measureText(line).width)
        highlight(g,left-.045*size,y-size*.585,fill+.1*size,size*1.16,(v-.11-i*Math.min(.21,.68/count))/.52)
    }
    badge(g,w,h,s.label)
}
export function atScene(o,t){
    return o.scenes?.find(s=>t>=s.start&&t<s.end)
}
export function drawScene(g,src,m,o,t,assets={}){
    const s=atScene(o,t)
    if(!s)return
    const {width:w,height:h}=g.canvas,v=t-s.start,left=s.end-t
    g.save()
    if(s.kind==='chapter'){
        chapter(g,w,h,s,v,left)
    }else if(s.kind==='stat'){
        darkGrid(g,w,h,v)
        const u=Math.min(w/16,h/9),p=ease(v/.38)
        g.globalAlpha=Math.min(p,ease(left/.24))
        g.textAlign='left';g.textBaseline='middle'
        g.fillStyle='#f7faf8'
        font(g,.245*u)
        g.fillText((s.label||'').toUpperCase().split('').join(' '),w*.086,h*.32,w*.78)
        font(g,1.74*u);g.fillStyle='#37bf90'
        g.fillText(s.text,w*.086,h*.51+.3*u*(1-p),w*.76)
        font(g,.39*u);g.fillStyle='#f2f6f7';g.fillText(s.subtitle||'',w*.086,h*.688,w*.68)
        if(o.speaker!=='off')circle(g,src,m,t,w,h,o.speaker,o.speaker==='right'||o.speaker==='left')
    }else if(s.kind==='title'){
        sting(g,w,h,s,v,left)
    }else if(s.kind==='quote'||s.kind==='source'){
        if(s.kind==='quote')passage(g,w,h,s,v)
        else {
            const a=o.sources?.find(r=>r.id===s.asset)
            const image=assets.images?.get(s.asset)
            if(!a||!image?.width){g.restore();return}
            sourceInsert(g,w,h,{...a,image},s,v)
        }
        if(!s.presentation&&o.speaker!=='off')circle(g,src,m,t,w,h,o.speaker,o.speaker==='right'||o.speaker==='left')
    }else if(['detail','focus'].includes(s.kind)){
        const amp=Math.min(ease(v/.42),ease(left/.31))
        const scale=1+((s.scale||1.37)-1)*amp
        const x=.5+(s.x-.5)*amp,y=.5+(s.y-.5)*amp
        crop(g,src,0,0,w,h,x,y,scale)
        if(s.kind==='focus'){
            const sw=src.videoWidth||src.width,sh=src.videoHeight||src.height
            const z=Math.max(w/sw,h/sh)*scale
            const cx=(s.x*sw-bound(x*sw-w/(2*z),0,sw-w/z))*z,cy=(s.y*sh-bound(y*sh-h/(2*z),0,sh-h/z))*z
            g.globalAlpha=amp
            const grad=g.createRadialGradient(cx,cy,0,cx,cy,Math.min(w,h)*.42)
            grad.addColorStop(0,'#050a1500');grad.addColorStop(.5,'#050a1500');grad.addColorStop(1,'#050a159b')
            g.fillStyle=grad;g.fillRect(0,0,w,h)
        }
    }
    g.restore()
}


function highlight(g,x,y,w,h,p){
    // Only the marker advances. Leave the actual text still so it remains readable.
    const span=w*ease(p)
    if(span<.2)return
    g.save()
    g.globalCompositeOperation='multiply'
    rect(g,x,y,span,h,Math.min(span*.45,h*.06),'#b3e4d6')
    rect(g,x,y+h*.922,span,h*.078,h*.04,'#2ca987')
    g.restore()
}
export function photoBox(w,h,image,s,v=1){
    if(s.presentation==='fill')return {x:0,y:0,w,h}
    const overlay=s.presentation==='overlay'
    const ratio=overlay?bound(s.photoScale??.43,.025,1):1
    const scale=Math.min(w/image.width,h/image.height)*ratio
    const iw=image.width*scale,ih=image.height*scale
    if(!overlay)return {x:(w-iw)/2,y:(h-ih)/2,w:iw,h:ih}
    const animated=s.photoScale===undefined,p=animated?ease(v/.23):1
    const r=animated?Math.min(w,h)*.022:0
    const dw=iw*(.95+.05*p),dh=ih*(.95+.05*p)
    return {x:bound(s.x*w,iw/2+r,w-iw/2-r)-dw/2,
        y:bound(s.y*h,ih/2+r,h-ih/2-r)+r*(1-p)-dh/2,w:dw,h:dh}
}
function sourceInsert(g,w,h,asset,s,v){
    const {image}=asset
    if(s.presentation==='fill'){
        crop(g,image,0,0,w,h,s.x,s.y,1+.035*bound(v/(s.end-s.start)))
        return
    }
    if(s.presentation==='overlay'){
        const {x,y,w:iw,h:ih}=photoBox(w,h,image,s,v)
        const r=Math.min(Math.min(w,h)*.022,iw*.15,ih*.15)
        g.save()
        g.translate(x+iw/2,y+ih/2)
        if(!asset.png){
            g.shadowBlur=r*1.8;g.shadowColor='#100e2370';g.shadowOffsetY=r*.65
            rect(g,-iw/2,-ih/2,iw,ih,r,'#121118')
            g.clip();g.shadowColor='transparent'
        }
        g.drawImage(image,-iw/2,-ih/2,iw,ih)
        if(s.mark){
            const [l,t,r,b]=s.mark
            highlight(g,iw*(l-.5),ih*(t-.5),(r-l)*iw,(b-t)*ih,(v-.15)/.67)
        }
        g.restore()
        return
    }
    const scale=Math.min(w/image.width,h/image.height)
    const width=image.width*scale,height=image.height*scale
    const x=(w-width)*.5,y=(h-height)*.5
    if(!asset.png||s.presentation!=='fit'){
        g.fillStyle=asset.dark||s.presentation==='fit'?'#141419':'#f7f7f3';g.fillRect(0,0,w,h)
    }
    g.drawImage(image,x,y,width,height)
    if(s.mark){
        const [l,t,r,b]=s.mark
        highlight(g,x+width*l,y+height*t,(r-l)*width,(b-t)*height,(v-.15)/.67)
    }
    badge(g,w,h,asset.label)
}
function wrap(g,text,width){
    let row='',lines=[]
    for(const word of text.trim().split(/\s+/u)){
        if(row&&g.measureText(row+' '+word).width>width){lines.push(row);row=''}
        row=row?row+' '+word:word
    }
    if(row)lines.push(row)
    return lines
}
export function subjectAt(m,t){
    const list=m.faces
    if(!list?.length)return null
    let l=0,r=list.length
    while(l<r){const mid=(l+r)>>>1;if(list[mid][0]<t)l=mid+1;else r=mid}
    const active=list.slice(Math.max(0,l-3),l+3).filter(p=>Math.abs(p[0]-t)<1.25)
    if(!active.length)return null
    const nearest=active.reduce((a,b)=>Math.abs(b[0]-t)<Math.abs(a[0]-t)?b:a)
    let total=0,x=0,y=0,width=0
    for(const p of active){
        if(Math.abs(p[1]-nearest[1])>.28)continue
        const k=Math.exp(-3.4*(p[0]-t)**2)
        total+=k;x+=k*p[1];y+=k*p[2];width+=k*p[3]
    }
    return {x:x/total,y:y/total,width:width/total,count:nearest[4]}
}
function crop(g,src,x,y,w,h,fx=.5,fy=.5,scale=1){
    const sw=src.videoWidth||src.width,sh=src.videoHeight||src.height
    const zoom=Math.max(w/sw,h/sh)*scale
    const width=w/zoom,height=h/zoom
    g.drawImage(src,bound(fx*sw-width/2,0,sw-width),bound(fy*sh-height/2,0,sh-height),width,height,x,y,w,h)
}
function circle(g,src,m,t,w,h,side,force){
    const face=subjectAt(m,t)
    if(!face&&!force)return
    const r=Math.min(w*.09,h*.17),x=side==='left'?w*.035+r:w*.965-r,y=h*.94-r
    g.save()
    g.shadowBlur=r*.18;g.shadowOffsetY=r*.04;g.shadowColor='#0a162340'
    g.beginPath();g.arc(x,y,r,0,2*Math.PI);g.fillStyle='#fbfbf6';g.fill();g.clip();g.shadowBlur=0
    const scale=face?bound(.54/(face.width*m.w/Math.min(m.w,m.h)),1,3.8):1
    crop(g,src,x-r,y-r,r*2,r*2,face?.x??.5,(face?.y??.4)+.055/scale,scale)
    g.restore()
}
function badge(g,w,h,name){
    if(!name)return
    const u=Math.min(w/16,h/9)
    font(g,u*.17)
    const text=name.trim().toUpperCase(),width=Math.min(w*.54,g.measureText(text).width)+u*.24
    rect(g,w*.97-width,h*.05,width,u*.36,u*.042,'rgba(25,31,31,.74)')
    g.textAlign='center';g.textBaseline='middle';g.fillStyle='#fefefb'
    g.fillText(text,w*.97-width/2,h*.05+u*.185,width-u*.18)
}
function sting(g,w,h,s,v,left){
    const progress=ease(v/.35),u=Math.min(w/16,h/9)
    const fade=bound(left/.14)
    g.globalAlpha=fade
    g.fillStyle='#090e0e';g.fillRect(0,0,w,h)
    g.strokeStyle='#52977d20';g.lineWidth=.034*u
    for(let i=-1;i<10;i++)for(let j=-2;j<17;j++){
        const x=((j+.5*(i%2))*.116+v*.006)*w,y=h*.18*i
        g.beginPath()
        g.moveTo(x-u*.175,y-.135*u);g.lineTo(x-.025*u,y+.13*u);g.lineTo(x+.08*u,y-.08*u)
        g.moveTo(x+.04*u,y+.13*u);g.lineTo(x+.175*u,y-.135*u);g.stroke()
    }
    const grad=g.createRadialGradient(w/2,h/2,u*1.9,w/2,h/2,w*.59)
    grad.addColorStop(0,'#090e0ee5');grad.addColorStop(1,'#07101106')
    g.fillStyle=grad;g.fillRect(0,0,w,h)
    g.globalAlpha=fade*progress;g.translate(w/2,h*.48+u*.22*(1-progress))
    const title=s.text.trim().toUpperCase().split(/\s+/).slice(0,14)
    let sz=1.19*u
    font(g,sz)
    const width=g.measureText(title.join(' ')).width
    if(width>w*.83)sz*=Math.max(.5,w*.83/width)
    font(g,sz)
    const lines=wrap(g,title.join(' '),w*.87)
    g.textBaseline='middle';g.textAlign='left'
    for(const [i,line] of lines.entries()){
        const words=line.split(' '),green=i===lines.length-1?words.pop():''
        const white=words.join(' ')+(words.length&&green?' ':'')
        const y=(i-(lines.length-1)/2)*sz*1.08-(s.subtitle?u*.31:0)
        const x=-Math.min(w*.9,g.measureText(line).width)/2
        g.fillStyle='#f7fbf8';if(white)g.fillText(white,x,y,w*.9)
        g.fillStyle='#2cb38b';if(green)g.fillText(green,x+g.measureText(white).width,y,w*.9)
    }
    const bar=u*4.2*ease((v-.07)/.45),y=(lines.length-1)*sz*.54+sz*.62
    if(bar)rect(g,-bar/2,y,bar,u*.026,0,'#2caf89')
    if(s.subtitle){
        const spaced=s.subtitle.toUpperCase().split('').join(' ')
        font(g,.32*u);g.fillStyle='#f5fbfa';g.textAlign='center'
        g.fillText(spaced,0,y+u*.53,w*.78)
    }
}
