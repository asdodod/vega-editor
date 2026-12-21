// Used by the template gallery, preview, chat samples and the MP4 renderer.
export const titles=[
    ['plain','Clean','#ffffff'],['impact','Impact','#dbff54'],['ribbon','Label','#ffd481'],
    ['pulse','Pulse','#ff896c'],['ink','Editorial','#ffffff'],['glow','Light','#c5a6ff'],
    ['signal','Terminal','#71f6c7'],['cutout','Cutout','#ffefda']
]
const clamp=n=>Math.max(0,Math.min(1,n))
function lines(g,text,width){
    const result=[]
    for(const part of text.split('\n')){
        let line=''
        for(const word of part.trim().split(/\s+/)){
            const next=line?line+' '+word:word
            if(line&&g.measureText(next).width>width){result.push(line);line=word}
            else line=next
        }
        result.push(line)
    }
    return result.slice(0,10)
}
function plate(g,x,y,w,h,r,color){
    g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=color;g.fill()
}
function onColor(hex){
    const [r,g,b]=hex.match(/\w\w/g).map(x=>parseInt(x,16))
    return .299*r+.587*g+.114*b>152?'#181723':'#ffffff'
}
export function drawLayers(g,layers,t){
    const {width:w,height:h}=g.canvas,base=Math.min(w,h)
    for(const l of layers){
        if(t<l.start||t>=l.end)continue
        const fade=Math.min(.32,(l.end-l.start)*.28)
        const v=clamp((t-l.start)/fade),p=1-(1-v)**3
        g.save()
        g.globalAlpha=Math.min(p,clamp((l.end-t)/fade))
        g.translate(l.x*w,l.y*h+base*.03*(1-p));g.scale(.94+.06*p,.94+.06*p)
        const size=l.size*.01*base
        g.fillStyle=l.color
        if(l.kind==='dot'){
            g.beginPath();g.arc(0,0,size/2,0,Math.PI*2);g.fill()
        }else if(l.kind==='box'){
            plate(g,-size*.96,-size*.5,size*1.92,size,.085*size,l.color)
        }else{
            const style=l.style||'plain',age=t-l.start
            g.textAlign='center';g.textBaseline='middle';g.lineJoin='round'
            g.font=style==='ink'?'italic bold '+size+'px Georgia, serif':style==='signal'?'bold '+size+'px monospace':'800 '+size+'px VegaMont, Arial'
            const safe=style==='ribbon'||style==='cutout'?.80:.9
            const max=w*Math.max(.25,Math.min(safe,2*Math.min(l.x,1-l.x)-.035))
            const rows=lines(g,l.text,max),step=style==='ribbon'||style==='cutout'?1.24:1.13
            const scale=Math.min(1,.88*h/Math.max(1,size*step*rows.length))
            g.scale(scale,scale)
            if(style==='impact'){
                const punch=1+.12*Math.sin(Math.PI*clamp(age/.235))
                g.scale(punch,punch);g.transform(1,0,-.12,1,0,0)
            }
            for(const [i,row] of rows.entries()){
                const y=(i-(rows.length-1)/2)*size*step
                const width=Math.min(max,g.measureText(row).width)
                g.save();g.translate(0,y)
                g.shadowBlur=.12*size;g.shadowColor='#06031065';g.shadowOffsetY=.035*size
                if(style==='impact'||style==='pulse'){
                    g.lineWidth=.14*size;g.strokeStyle='#101017';g.strokeText(row,0,0,max)
                }
                if(style==='pulse'){
                    const distance=Math.min((l.end-l.start)*.65,Math.max(.6,l.text.length*.055))
                    const phase=clamp(age/distance)
                    g.fillStyle='#fff';g.fillText(row,0,0,max)
                    g.beginPath();g.rect(-width/2,-size*.7,width*phase,size*1.4);g.clip()
                    g.fillStyle=l.color
                }
                if(style==='ribbon'||style==='cutout'){
                    const cut=style==='cutout'
                    if(cut)g.rotate((i%2?1:-1)*.032)
                    g.translate((cut?-1:1)*size*.33*(1-p),0)
                    plate(g,-width*.5-size*.22,-size*.56,width+size*.44,size*1.12,size*(cut?.04:.19),l.color)
                    g.fillStyle=onColor(l.color);g.shadowColor='transparent'
                }
                if(style==='glow'){
                    g.shadowColor=l.color;g.shadowBlur=size*.39;g.fillText(row,0,0,max)
                    g.shadowBlur=size*.12;g.fillStyle='#fff'
                }
                if(style==='ink'){
                    const line=width*(1-(1-clamp(age/.6))**3)
                    if(i===rows.length-1&&line){
                        plate(g,-width*.5,size*.55,line,size*.049,0,l.accent||l.color)
                        g.fillStyle=l.color
                    }
                }
                if(style==='signal'){
                    const n=Math.ceil(row.length*clamp(age/Math.min(.9,(l.end-l.start)*.55)))
                    const visible=row.slice(0,n)
                    g.textAlign='left';g.fillText(visible,-width*.5,0,max)
                    if(n<row.length)g.fillRect(Math.min(width*.5,g.measureText(visible).width-width*.5),-size*.43,size*.064,size*.87)
                }else g.fillText(row,0,0,max)
                g.restore()
            }
        }
        g.restore()
    }
}
