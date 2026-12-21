// In-editor approximation. Export previews always use the generated composition.
const ease=t=>1-Math.pow(1-Math.min(1,Math.max(0,t)),3)
export function speechFrame(g,o,t){
    const c=o.speech?.graphics?.find(x=>t>=x.at&&t<x.until)
    if(!c)return null
    const {width:w,height:h}=g.canvas,tall=w<h,side=c.side==='right'?1:-1
    const span=c.end-c.start,enter=Math.min(.34,.23*span),exit=Math.min(.19,span*.16)
    const progress=Math.min(ease((t-c.at)/enter),ease((c.until-t)/exit))
    const unit=Math.min(w/16,h/9),panel=c.kind==='panel',impact=c.kind==='impact'
    const accent=o.speech.settings.accent||'#c8623c'
    if(panel){
        g.save()
        g.fillStyle='#edeae4';g.fillRect(0,0,w,h)
        g.translate(w*.5-(tall?0:w*.24*progress*side),h*.5-(tall?h*.185*progress:0))
        const scale=1-(tall?.5:.58)*progress
        g.scale(scale,scale);g.translate(-w*.5,-h*.5)
        g.beginPath();g.rect(0,0,w,h);g.clip()
    }
    return ()=>{
        if(panel)g.restore()
        const bw=panel?w*(tall?.88:.426):impact?w:w*.84,bh=panel?h*(tall?.34:.61):impact?h:h*.2
        const cx=w*.5+(panel&&!tall?w*.232*side:0),cy=h*(panel?tall?.725:.5:impact?.5:.767)
        const x=cx-bw/2+(panel?side*bw*.55*(1-progress):0),y=cy-bh/2+(impact?h*(1-progress):0)
        const pad=unit*(panel?.57:impact?1.15:.35)
        g.save()
        g.globalAlpha=progress
        g.shadowColor='#19111729';g.shadowOffsetY=unit*.18;g.shadowBlur=unit*.6
        g.fillStyle=impact?accent:'#fcfbf8';g.beginPath();g.roundRect(x,y,bw,bh,impact?0:unit*.18);g.fill()
        g.shadowColor='transparent'
        g.clip()
        const bright=parseInt(accent.slice(1,3),16)*.299+parseInt(accent.slice(3,5),16)*.587+parseInt(accent.slice(5,7),16)*.114>135
        const fg=impact&&!bright?'#fff':'#14161a'
        if(!panel&&!impact){g.fillStyle=accent;g.fillRect(x,y+bh-.07*unit,bw,unit*.07)}
        const wrap=(label,max)=>{
            const rows=[]
            for(const txt of label.trim().split(/\s+/u)){
                const next=(rows.at(-1)||'')+' '+txt
                if(rows.length&&g.measureText(next).width<max)rows[rows.length-1]=next
                else rows.push(txt)
            }
            return rows
        }
        const max=bw-pad*2
        let size=unit*(panel?.713:impact?.99:.56),rows,detail,dh,space
        const badge=panel||impact?unit*1.07:0
        for(let i=0;i<40;i++){
            g.font='650 '+size+'px Inter, Arial'
            rows=wrap(c.headline,max)
            dh=Math.min(unit*.33,size*.59)
            g.font='450 '+dh+'px Inter, Arial'
            detail=c.detail?wrap(c.detail,max):[]
            space=rows.length*size*1.06+detail.length*dh*1.25+badge+(detail.length?dh*.65:0)
            if(space<=bh-pad*1.6)break
            size*=.93
        }
        let top=y+(bh-space)/2
        const tx=panel?x+pad:cx
        if(badge){
            const ix=panel?tx+unit*.395:cx,iy=top+unit*.395
            g.fillStyle=impact?fg:accent;g.beginPath();g.arc(ix,iy,unit*.395,0,Math.PI*2);g.fill()
            g.strokeStyle=impact?accent:bright?'#101216':'white';g.lineWidth=unit*.055;g.lineCap='round';g.lineJoin='round'
            g.beginPath();g.moveTo(ix-unit*.16,iy);g.lineTo(ix-unit*.056,iy+.106*unit);g.lineTo(ix+.16*unit,iy-.117*unit);g.stroke()
            top+=badge
        }
        g.textAlign=panel?'left':'center';g.textBaseline='middle';g.fillStyle=fg
        g.font='650 '+size+'px Inter, Arial'
        for(const row of rows){g.fillText(row,tx,top+size*.53,max);top+=size*1.06}
        g.font='450 '+dh+'px Inter, Arial'
        top+=dh*.65
        for(const row of detail){g.fillText(row,tx,top+dh*.63,max);top+=dh*1.25}
        g.restore()
    }
}
