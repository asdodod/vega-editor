import {effectBox,fxPanel,bindFx} from './effects-ui.mjs'
import {sourceBox} from './effects.mjs'
import {geometry} from './motion.mjs'
import {cropFocus} from './scenes.mjs'
import {transformBox} from './transform.mjs'
import {photoBox} from './scenes.mjs'
import {sourceURL,sourceAt} from './editing.mjs'
import {lengthOf,clockAt,clamp} from './engine.mjs'
import {drawLayers,titles} from './titles.mjs'

const bound=(x,a,b)=>clamp(x,a,Math.max(a,b))
const round=t=>+t.toFixed(3)
const typeName=l=>l.kind==='source'?'Photo':l.kind==='text'?'Text':l.kind==='box'?'Rectangle':l.kind==='dot'?'Circle':l.kind.charAt(0).toUpperCase()+l.kind.slice(1)
const mark=l=>l.kind==='effect'?'sparkles':l.kind==='source'?'image':l.kind==='text'?'type':l.kind==='box'?'square':l.kind==='dot'?'circle':'layers'
function bounds(o,group,i){
    let min=0,max=lengthOf(o.cuts)
    const obj=o[group][i]
    if(group==='scenes')for(const other of o.scenes){
        if(other===obj)continue
        if(other.end<=obj.start)min=Math.max(min,clockAt(o.cuts,other.end))
        if(other.start>=obj.end)max=Math.min(max,clockAt(o.cuts,other.start))
    }
    return {min,max}
}
export function adjustPiece(o,group,index,start,end){
    const {min,max}=bounds(o,group,index)
    if(max-min<.011)return o
    const length=Math.min(.05,max-min)
    const a=bound(start,min,max-length),b=bound(end,a+length,max)
    const next={...o,[group]:o[group].slice()}
    next[group][index]={...o[group][index],start:sourceAt(o.cuts,a,false),end:sourceAt(o.cuts,b,true)}
    if(group==='effects'&&Math.abs(clockAt(o.cuts,o[group][index].end)-b)<.0001)
        next[group][index].offset=Math.max(0,(o[group][index].offset||0)+next[group][index].start-o[group][index].start)
    return next
}
export function layerStudio(ui){
    const {$,on,icon,button,select:menu,esc,context,seek,pause,paint,change,time,inspect,notify}=ui
    const controls={$,on,icon,button,menu,esc,notify,context,addEffect:ui.addEffect,makeEffect:ui.makeEffect}
    const host=$('layerRows'),main=document.querySelector('main'),stage=$('canvas')
    let active=null,original=null,draft=null,drag=null,dirty=false
    const selected=()=>!!active&&active.index>=0&&original===context()?.o
    function clear(){
        transform.hide()
        active=null;original=null;draft=null;dirty=false
        stage.classList.remove('moveLayer')
    }
    const preview=()=>draft&&context()?.o===original?draft:null
    const item=()=>draft[active.group][active.index<0?draft.layers.length-1:active.index]
    function update(){
        dirty=true
        const l=item()
        if($('savePiece'))$('savePiece').disabled=l.kind==='text'&&!l.text.trim()
        paint()
    }
    function select(group,index,stay=false){
        clear()
        const {o}=context(),part=o[group]?.[index]
        if(!part)return
        pause()
        original=o;active={group,index}
        draft={...o,[group]:o[group].slice()};draft[group][index]=structuredClone(part)
        const a=clockAt(o.cuts,part.start),b=clockAt(o.cuts,part.end)
        if(!stay)seek(a+Math.min((b-a)*.5,.65))
        inspect()
    }
    function newTitle(){
        const view=context()
        if(!view)return
        if(view.o.layers?.length>=120)return notify('Up to 120 graphic layers per project.')
        pause();clear()
        const {o,position}=view,d=lengthOf(o.cuts)
        const start=bound(position,0,d-Math.min(.75,d)),end=Math.min(d,start+3)
        const layer={kind:'text',start:sourceAt(o.cuts,start),end:sourceAt(o.cuts,end,true),text:'Your text',style:'plain',x:.5,y:.5,size:9,color:'#ffffff'}
        original=o;active={group:'layers',index:-1}
        draft={...o,layers:[...o.layers||[],layer]}
        seek(start+Math.min(.65,(end-start)/2))
        inspect()
        $('layerText').focus();$('layerText').select()
    }
    function remove(){
        if(!selected())return
        const {group,index}=active,o=original
        change({...o,[group]:o[group].filter((_,i)=>i!==index)})
    }
    function apply(stay=false){
        if(!preview())return
        if(item().kind==='text'&&!item().text.trim())return notify('Enter some text or cancel.')
        const {group,index}=active,at=index<0?draft.layers.length-1:index
        change(draft)
        select(group,at,stay===true)
    }
    function photoRect(l){
        const image=ui.assets.images.get(l.asset)
        if(!image?.width||!image.height||!stage.width||!stage.height)return
        const w=stage.width,h=stage.height,k=Math.min(w/image.width,h/image.height)
        const rect=photoBox(w,h,image,l,ui.video.currentTime-l.start)
        return {x:rect.x/w,y:rect.y/h,w:rect.w/w,h:rect.h/h,baseW:image.width*k/w,baseH:image.height*k/h}
    }
    function fxBounds(l){
        const {width:w,height:h}=stage
        if(l.space!=='source')return effectBox(l,w,h)
        const {m,o}=context(),t=ui.video.currentTime
        return sourceBox(l,geometry(w,h,m,o,t,undefined,cropFocus(m,o,t)),w,h)
    }
    const transform=transformBox({
        stage:$('stage'),canvas:stage,
        read(){
            if(!preview()||!ui.editable()||ui.video.seeking)return null
            const l=item(),t=ui.video.currentTime
            if(t<l.start||t>=l.end)return null
            if(l.kind==='source')return photoRect(l)
            if(l.kind==='effect'&&(l.size<=100||l.space==='source'))return fxBounds(l)
        },
        write(rect,base){
            const l=item()
            if(base.source){
                const b=base.source
                l.x=bound(((rect.x+rect.w/2)*stage.width-b.xx)/b.ww,0,1)
                l.y=bound(((rect.y+rect.h/2)*stage.height-b.yy)/b.hh,0,1)
                l.size=bound(100*rect.w/base.baseW,2,250)
                if($('fxSize')){$('fxSize').value=l.size;$('fxSizeText').textContent=Math.round(l.size)+'%'}
                update();return
            }
            l.x=bound(rect.x+rect.w/2,0,1);l.y=bound(rect.y+rect.h/2,0,1)
            if(l.kind==='effect'){l.size=bound(100*rect.w/base.baseW,2,100);update();return}
            l.photoScale=bound(rect.w/base.baseW,.025,1)
            l.presentation='overlay'
            if($('pieceDisplay'))$('pieceDisplay').value='overlay'
            update()
        },
        commit:()=>apply(true),
        rollback(){if(active)select(active.group,active.index,true)}
    })
    function timeline(){
        const {o,m}=context(),total=lengthOf(o.cuts),rows=[]
        const add=(group,kind)=>{
            const pieces=(o[group]||[]).map((l,index)=>({l,index,a:clockAt(o.cuts,l.start),b:clockAt(o.cuts,l.end)}))
                .filter(({a,b})=>b-a>.009).sort((u,v)=>u.a-v.a)
            for(const piece of pieces){
                let row=rows.find(r=>r.group===group&&r.end<=piece.a+.0001)
                if(!row){row={group,kind,items:[]};rows.push(row)}
                row.items.push(piece);row.end=piece.b
            }
        }
        add('layers','type');add('effects','sparkles');add('scenes','image')
        const n=rows.length
        main.style.setProperty('--extra-lanes',String(Math.min(2,n)))
        main.classList.toggle('hasPieces',n>0)
        const icons=$('trackIcons')
        const shape=rows.map(r=>r.kind).join()
        if(icons.dataset.rows!==shape){
            icons.dataset.rows=shape
            icons.innerHTML=rows.map(r=>'<b class="pieceIcon">'+icon(r.kind)+'</b>').join('')+
                '<b class="filmIcon">'+icon('film')+'</b><b class="sourceIcon">'+icon('audio-lines')+'</b><b class="zoomIcon">'+icon('zoom-in')+'</b>'
        }
        host.innerHTML=rows.map(({group,items})=>'<div class="pieceRow">'+items.map(({l,index,a,b})=>{
            const title=(l.name||l.text||o.sources?.find(s=>s.id===l.asset)?.label||typeName(l)).slice(0,70)
            const isActive=selected()&&active.group===group&&active.index===index
            const art=l.kind==='source'?'<img draggable="false" alt="" src="'+sourceURL(m,o,l.asset)+'">':icon(mark(l))
            return '<button data-piece="'+group+'" data-index="'+index+'" class="piece '+(isActive?'chosen':'')+'" aria-pressed="'+isActive+'" aria-label="'+esc(typeName(l)+' · '+title)+'" title="'+esc(title)+' · '+time(a)+' – '+time(b)+'" style="left:'+100*a/total+'%;width:'+100*(b-a)/total+'%"><span data-edge="start"></span>'+art+'<span class="pieceName">'+esc(title)+'</span><span data-edge="end"></span></button>'
        }).join('')+'</div>').join('')
    }
    host.addEventListener('click',e=>{
        const b=e.target.closest('[data-piece]')
        if(b&&e.detail===0)select(b.dataset.piece,+b.dataset.index)
    })
    host.onpointerdown=e=>{
        const b=e.target.closest('[data-piece]')
        if(e.button!==0||!b)return
        e.stopPropagation();e.preventDefault()
        const group=b.dataset.piece,index=+b.dataset.index,edge=e.target.dataset.edge
        select(group,index)
        const l=original[group][index],cuts=original.cuts
        drag={x:e.clientX,a:clockAt(cuts,l.start),b:clockAt(cuts,l.end),edge,
            factor:lengthOf(cuts)/host.getBoundingClientRect().width,...bounds(original,group,index)}
        host.setPointerCapture(e.pointerId)
    }
    host.onpointermove=e=>{
        if(!drag||!active||!host.hasPointerCapture(e.pointerId)||!e.buttons)return
        if(Math.abs(e.clientX-drag.x)<3&&!drag.changed)return
        drag.changed=true
        const {a,b,min,max,factor,edge}=drag,{group,index}=active
        const delta=(e.clientX-drag.x)*factor,span=b-a,minimum=Math.min(.06,span)
        let left=a,right=b
        if(edge==='start')left=bound(a+delta,min,b-minimum)
        else if(edge==='end')right=bound(b+delta,a+minimum,max)
        else {left=bound(a+delta,min,max-span);right=left+span}
        draft=adjustPiece(original,group,index,left,right)
        const target=host.querySelector('.chosen'),total=lengthOf(original.cuts)
        if(target){target.style.left=left/total*100+'%';target.style.width=(right-left)/total*100+'%'}
        if($('pieceStart')){$('pieceStart').value=round(left);$('pieceLength').value=round(right-left)}
        seek(edge==='end'?Math.max(left,right-.08):left+Math.min(.32,(right-left)/2))
    }
    host.onpointercancel=()=>{
        drag=null
        if(active)select(active.group,active.index)
    }
    host.onlostpointercapture=()=>{
        if(drag?.changed&&active){
            const {group,index}=active
            const next=draft
            drag=null
            change(next);select(group,index)
        }
        drag=null
    }
    let moving=null
    stage.addEventListener('pointerdown',e=>{
        if(!stage.classList.contains('moveLayer')||!preview()||e.button!==0||item().space==='source')return
        pause()
        const {x,y}=item()
        moving={x,y,startX:e.clientX,startY:e.clientY,r:stage.getBoundingClientRect()}
        stage.setPointerCapture(e.pointerId)
    })
    stage.addEventListener('pointermove',e=>{
        if(!moving||!preview()||!stage.hasPointerCapture(e.pointerId))return
        const {x,y,startX,startY,r}=moving,l=item()
        const snap=f=>Math.abs(f-.5)<.014?.5:bound(f,0,1)
        l.x=snap(x+(e.clientX-startX)/r.width);l.y=snap(y+(e.clientY-startY)/r.height)
        update()
    })
    stage.addEventListener('lostpointercapture',()=>moving=null)
    stage.addEventListener('click',e=>{
        if(stage.classList.contains('moveLayer')){e.stopImmediatePropagation();return}
        if(e.shiftKey||preview()||!ui.clickable())return
        const {o}=context(),t=ui.video.currentTime
        const cr=stage.getBoundingClientRect()
        const fx=o.effects?.findLastIndex(l=>{
            if(t<l.start||t>=l.end)return false
            const box=fxBounds(l),x=(e.clientX-cr.left)/cr.width,y=(e.clientY-cr.top)/cr.height
            return x>=box.x&&x<=box.x+box.w&&y>=box.y&&y<=box.y+box.h
        })
        if(fx>=0){e.stopImmediatePropagation();select('effects',fx,true);return}
        const i=o.scenes?.findIndex(s=>s.kind==='source'&&t>=s.start&&t<s.end)
        if(i==null||i<0)return
        const b=photoRect(o.scenes[i]),r=stage.getBoundingClientRect()
        const x=(e.clientX-r.x)/r.width,y=(e.clientY-r.y)/r.height
        if(!b||x<b.x||x>b.x+b.w||y<b.y||y>b.y+b.h)return
        e.stopImmediatePropagation();select('scenes',i,true)
    },true)
    function inspector(el){
        const {o,m}=context()
        if(!preview()){
            el.innerHTML='<h2>Media</h2><p>Drop images or audio on the timeline. Paste a screenshot with Ctrl+V.</p>'+
                '<div class="mediaActions">'+button('pickPhotos','Add photos','image-plus','primary')+button('makeTitle','Add text','type')+'</div>'+
                button('mediaAudio','Import audio','music-2')+fxPanel(controls)+
                button('showPhotos','Project images'+(o.sources?.length?' · '+o.sources.length:''),'images')+
                '<hr><h3>Text styles</h3><div class="titleTiles" id="typeSamples"></div>'+
                '<small>Preview a style, type your words and add it at the playhead.</small>'+button('talkToAstra','Ask Astra','message-circle')
            bindFx(controls,null,null,()=>inspector(el))
            on('mediaAudio',()=>$('audioPick').click())
            on('pickPhotos',()=>$('addPhotos').click())
            on('showPhotos',ui.photos);on('makeTitle',newTitle);on('talkToAstra',()=>$('openChat').click())
            samples(null,(style,color)=>{newTitle();$('sampleText-'+style).click();$('layerText').select()})
            return
        }
        const {group,index}=active,l=item(),add=index<0,isPhoto=l.kind==='source',isFx=l.kind==='effect',text=l.kind==='text'
        const start=clockAt(o.cuts,l.start),end=clockAt(o.cuts,l.end)
        const field=(id,label,value)=>'<label class="shortField">'+label+'<input id="'+id+'" type="number" min="0" max="'+lengthOf(o.cuts)+'" step=".05" value="'+round(value)+'"></label>'
        el.innerHTML='<div class="line"><h2>'+(add?'Add text':esc(typeName(l)))+'</h2><button id="leavePiece" class="round" title="Cancel changes" aria-label="Cancel changes">'+icon('x')+'</button></div>'+
            (isFx?fxPanel(controls,l,o):'')+
            (text?'<textarea id="layerText" aria-label="Title text" maxlength="300" rows="2">'+esc(l.text)+'</textarea>':'')+
            (isPhoto?'<img class="pieceThumb" alt="Selected photo" src="'+sourceURL(m,o,l.asset)+'">'+
                menu('pieceDisplay','Display',[['fit','Fit photo'],['fill','Fill frame'],['overlay','Inset'],['document','Document']],l.presentation||'document'):'')+
            (text?'<div class="titleTiles" id="typeSamples"></div>':'')+
            (group==='layers'?'<div class="line"><label for="pieceColor">Color</label><input type="color" id="pieceColor" value="'+esc(l.color)+'"><label for="pieceSize">Size</label><input type="range" id="pieceSize" min="1" max="'+(text?Math.max(36,l.size):100)+'" step=".5" value="'+l.size+'"></div>':'')+
            '<div class="workPair">'+field('pieceStart','Start (s)',start)+field('pieceLength','Duration (s)',end-start)+'</div>'+
            '<small id="moveHint"></small>'+
            (group==='scenes'?button('editDetails','Scene details','sliders-horizontal'):'')+
            (add?'':button('deletePiece','Remove from timeline','trash-2'))
        const actions=document.createElement('div')
        actions.id='actionDock'
        actions.innerHTML=button('savePiece',add?'Add to timeline':'Save changes',add?'plus':'check','primary')
        el.after(actions)
        const layout=()=>{
            const movable=group==='layers'
            stage.classList.toggle('moveLayer',movable)
            $('moveHint').textContent=isFx?'Drag in the preview to position. Save changes after adjusting the controls.':isPhoto?'Drag a corner to resize or drag the photo to move. Changes save on release.':movable?'Drag in the preview to position. Save to keep your changes.':'Drag the ends of the clip on the timeline to trim.'
        }
        layout()
        $('savePiece').disabled=!add&&!dirty||text&&!l.text.trim()
        if(text){
            onInput('layerText',el=>{item().text=el.value;update()})
            samples(l.style||'plain',(style,color)=>{
                item().style=style;item().color=color;$('pieceColor').value=color
                update()
            })
        }
        function onInput(id,fn){$(id).oninput=e=>fn(e.currentTarget)}
        if(isFx)bindFx(controls,item,update)
        if(isPhoto)$('pieceDisplay').onchange=e=>{
            delete item().photoScale
            if(e.target.value==='document')delete item().presentation
            else item().presentation=e.target.value
            layout();update()
        }
        if(group==='layers'){
            onInput('pieceColor',el=>{item().color=el.value;update()})
            onInput('pieceSize',el=>{item().size=+el.value;update()})
        }
        function timing(){
            const a=+$('pieceStart').value,b=a+ +$('pieceLength').value
            const i=add?draft.layers.length-1:index
            draft=adjustPiece(draft,group,i,a,b)
            const left=clockAt(o.cuts,item().start),right=clockAt(o.cuts,item().end)
            $('pieceStart').value=round(left);$('pieceLength').value=round(right-left)
            seek(left+Math.min(.65,(right-left)/2));update()
        }
        $('pieceStart').onchange=$('pieceLength').onchange=timing
        on('savePiece',apply)
        on('leavePiece',()=>{clear();inspect()})
        if(!add)on('deletePiece',remove)
        if(group==='scenes')on('editDetails',()=>{
            if(dirty)apply()
            clear();inspect();ui.details(index)
        })
    }
    function samples(activeStyle,pick){
        const host=$('typeSamples')
        host.innerHTML=titles.map(([id,name])=>'<button id="sampleText-'+id+'" aria-label="'+name+'" aria-pressed="'+(activeStyle===id)+'" data-letter="'+id+'"><canvas width="324" height="122"></canvas></button>').join('')
        for(const [style,label,color] of titles){
            const el=$('sampleText-'+style),g=el.firstChild.getContext('2d')
            const layer={kind:'text',text:label,style,color,start:0,end:2,x:.5,y:.5,size:style==='signal'?39:42}
            const render=t=>{g.clearRect(0,0,324,122);drawLayers(g,[layer],t)}
            render(.84)
            el.onclick=()=>{
                host.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false')
                el.setAttribute('aria-pressed','true');pick(style,color)
            }
            let tick
            el.onpointerenter=()=>{
                if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
                const start=performance.now()
                const frame=now=>{
                    if(!el.isConnected)return
                    const t=Math.max(.07,(now-start)/1000)
                    render(t);if(t<1)tick=requestAnimationFrame(frame)
                }
                tick=requestAnimationFrame(frame)
            }
            el.onpointerleave=()=>{cancelAnimationFrame(tick);render(.84)}
        }
    }
    return {redraw:transform.redraw,clear,selected,selection:()=>selected()?{...active}:null,preview,inspector,newTitle,remove,select,timeline}
}
