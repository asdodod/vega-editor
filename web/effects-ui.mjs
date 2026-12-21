import {createEffect,effectRecipe,videoLayers,overlaySeconds,webcamRecipe,validateEffects} from './effects.mjs'
import {clamp,lengthOf,locate} from './engine.mjs'

const shelfName='vega.savedEffects.1'
export function savedEffects(){
    try{const list=JSON.parse(localStorage.getItem(shelfName));if(Array.isArray(list))return list.filter(v=>typeof v?.name==='string'&&Array.isArray(v.nodes)).slice(0,40)}catch{}
    return []
}
export function saveFunction(recipe){
    const list=[recipe,...savedEffects().filter(v=>v.name!==recipe.name)]
    localStorage.setItem(shelfName,JSON.stringify(list.slice(0,40)))
}
export function removeFunction(index){
    const list=savedEffects()
    list.splice(index,1)
    localStorage.setItem(shelfName,JSON.stringify(list))
}

export function overlayPlayer(assets,paint,notify){
    const players=assets.videos=new Map()
    let project,feeds=new Map(),running=false
    function clear(key){
        const v=players.get(key)
        if(!v)return
        v.pause();v.onseeked=v.onloadeddata=v.onerror=null
        v.removeAttribute('src');v.load();players.delete(key)
    }
    function stop(){
        running=false
        for(const v of players.values())v.pause()
    }
    function dispose(){stop();for(const k of players.keys())clear(k);feeds.clear();project=null}
    function configure(m,o){
        if(project!==m.id)dispose()
        project=m.id
        feeds=videoLayers(o)
        for(const k of players.keys())if(!feeds.has(k))clear(k)
        for(const [k,{ref}] of feeds){
            if(players.has(k))continue
            const v=document.createElement('video')
            v.muted=true;v.playsInline=true;v.preload='metadata'
            v.src='/file/'+project+'/overlay-'+ref.id+'.mp4'
            v.onloadeddata=v.onseeked=()=>{if(!running)paint()}
            v.onerror=()=>notify('A video layer could not be opened.')
            players.set(k,v)
        }
    }
    function sync(t,playing,rate=1){
        running=playing
        for(const [key,{effect:e,ref}] of feeds){
            const v=players.get(key),at=overlaySeconds(e,t)
            const active=t>=e.start&&t<e.end&&at<ref.duration
            if(!active){if(!v.paused)v.pause();continue}
            if(v.preload==='metadata')v.preload='auto'
            if(Math.abs(v.currentTime-at)>(playing?.09:.016)&&(!playing||!v.seeking))v.currentTime=at
            if(v.playbackRate!==rate)v.playbackRate=rate
            if(playing&&v.paused)v.play().catch(()=>{})
            else if(!playing&&!v.paused)v.pause()
        }
    }
    return {sync,configure,dispose,stop}
}
export function effectBox(l,w,h){
    const side=Math.min(w,h),r=side*l.size/100
    return {x:l.x-r/2/w,y:l.y-r/2/h,w:r/w,h:r/h,baseW:side/w,baseH:side/h,limit:1}
}
export function fxPanel({$,on,esc,button,icon,menu,notify},l,o){
    if(!l){
        const list=savedEffects()
        return button('addOverlay','Video overlay','picture-in-picture-2')+
            '<div class="line"><h3>Effects</h3>'+button('createFx','Create with Astra','wand-sparkles')+'</div>'+
            (list.length?'<div class="functionShelf">'+list.map((v,i)=>'<div class="line"><button class="soft applyFx" data-fx="'+i+'">'+icon('sparkles')+'<span>'+esc(v.name)+'</span></button><button class="round forgetFx" data-forget="'+i+'" title="Remove from saved effects" aria-label="Remove saved effect">'+icon('x')+'</button></div>').join('')+'</div>':'<small>Describe a new effect in chat. Astra saves new designs here for reuse.</small>')
    }
    const n=l.nodes[0]
    const editable=['source','video','photo'].includes(n.kind)
    return '<input type="text" aria-label="Effect name" maxlength="64" id="fxName" value="'+esc(l.name)+'">'+
        '<label class="line">Size <span id="fxSizeText">'+Math.round(l.size)+'%</span></label><input id="fxSize" type="range" min="2" max="'+(editable?100:250)+'" value="'+l.size+'" step=".5">'+
        (editable?menu('fxMask','Shape',[['circle','Circle'],['rect','Rectangle'],['pill','Pill'],['diamond','Diamond'],['star','Star']],n.shape||'rect')+
        '<label class="line">Outline <input id="fxOutline" type="color" value="'+esc((n.outline||'#ffffff').slice(0,7))+'"></label>'+
        '<input id="fxStroke" aria-label="Outline width" type="range" min="0" max="30" value="'+(n.stroke??0)+'">'+
        '<details class="fxDetails"><summary>Framing</summary>'+[['focusX','Horizontal',.5,0,1],['focusY','Vertical',.5,0,1],['crop','Magnification',1,1,5]].map(([k,label,initial,a,b])=>'<label>'+label+'<input type="range" data-fx-value="'+k+'" step=".01" min="'+a+'" max="'+b+'" value="'+(n[k]??initial)+'"></label>').join('')+'</details>':'')+
        (n.kind==='video'?'<small>Video only · '+esc(o.videos?.find(v=>v.id===n.asset)?.name||'Overlay')+'</small>':'')+
        button('saveFx','Save as reusable effect','bookmark')
}
export function bindFx(ui,item,update,inspector){
    const {$,on,notify,context}=ui
    const current=item?.()
    if(current?.kind==='effect'){
        const prop=(id,fn)=>$(id).oninput=e=>{fn(e.target.value,item(),item().nodes[0]);update()}
        prop('fxName',(v,l)=>l.name=v.trim()||'Effect')
        prop('fxSize',(v,l)=>{l.size=+v;$('fxSizeText').textContent=v+'%'})
        if($('fxMask')){
            prop('fxMask',(v,l,n)=>n.shape=v)
            prop('fxOutline',(v,l,n)=>n.outline=v)
            prop('fxStroke',(v,l,n)=>n.stroke=+v)
            for(const input of document.querySelectorAll('[data-fx-value]'))input.oninput=()=>{item().nodes[0][input.dataset.fxValue]=+input.value;update()}
        }
        on('saveFx',()=>{try{saveFunction(effectRecipe(item(),context().o));notify('Saved in Media · Effects')}catch{notify('Could not save this effect.')}})
    }else{
        on('addOverlay',()=>$('overlayPick').click())
        on('createFx',()=>ui.makeEffect())
        for(const b of document.querySelectorAll('[data-fx]'))b.onclick=()=>ui.addEffect(savedEffects()[+b.dataset.fx])
        for(const b of document.querySelectorAll('[data-forget]'))b.onclick=()=>{removeFunction(+b.dataset.forget);inspector()}
    }
}
export function placeEffect(view,recipe,ref){
    const {m,o,position}=view
    const next=structuredClone(o)
    const d=lengthOf(o.cuts)
    const start=locate(o.cuts,clamp(position,0,Math.max(0,d-.25)))
    if(ref){
        next.videos=[...o.videos||[],ref]
        if(!recipe)recipe=webcamRecipe(next.videos.length)
        else recipe={...recipe,nodes:recipe.nodes.map(n=>n.kind==='video'?{...n,slot:next.videos.length}:n)}
    }
    const node=recipe.nodes.find(n=>n.kind==='video')
    const duration=node?next.videos?.[(node.slot||1)-1]?.duration??4:4
    const end=Math.min(o.cuts.at(-1)[1],start+duration)
    next.effects=[...next.effects||[],createEffect(next,recipe,start,end)]
    validateEffects(m,next)
    return next
}
