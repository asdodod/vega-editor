import {audioItems,editDuration,withAudio,fadeGain} from './mixer.mjs'
import {clamp,lengthOf,clockAt} from './engine.mjs'
import {findAsset} from './assets.mjs'
export const isAudio=file=>file?.type?.startsWith('audio/')||/\.(?:mp3|wav|m4a|flac|ogg|oga|opus|aac|aiff?|wma|weba)$/i.test(file?.name||'')
export function trimAudio(c,edge,t){
    const end=c.at+c.length
    if(edge==='start'){
        const start=clamp(t,Math.max(0,c.at-c.offset),end-Math.min(.03,c.length))
        return {...c,at:start,offset:Math.max(0,c.offset+start-c.at),length:end-start}
    }
    if(edge==='end')return {...c,length:clamp(t-c.at,Math.min(.03,c.length),c.loop?86400:c.duration-c.offset)}
    return {...c,at:clamp(t,0,86400)}
}
export function splitTracks(o,t,index=null){
    const clips=audioItems(o)
    const pieces=clips.flatMap((c,i)=>{
        const delta=t-c.at
        if(index!==null&&i!==index||delta<.025||c.length-delta<.025)return [c]
        return [{...c,length:delta,fadeOut:0},{...c,at:t,length:c.length-delta,offset:(c.offset+delta)%c.duration,fadeIn:0}]
    })
    return pieces.length===clips.length||pieces.length>64?o:withAudio(o,pieces)
}
// Non-overlapping parts occupy the same lane, including after a split.
function pack(items){
    const rows=[]
    for(const piece of items.sort((a,b)=>a.c.at-b.c.at)){
        let row=rows.find(r=>r.end<=piece.c.at+.00001)
        if(!row){row={end:0,pieces:[]};rows.push(row)}
        row.pieces.push(piece);row.end=piece.c.at+piece.c.length
    }
    return rows
}
export function audioTracks(ui){
    const {$,icon,button,on,time,esc,context,notify,change,inspect,pause,seek,stock,toggle}=ui
    const host=$('musicRows')
    let selected=null,drag=null
    const current=()=>context()?.o
    const items=()=>audioItems(current())
    const sel=()=>selected?.edit===current()?selected:null
    const clear=()=>{selected=null}
    function select(index,kind='music',reveal=false){
        const o=current()
        if(!o)return
        pause();selected={edit:o,index,kind}
        inspect()
        if(reveal){
            const el=host.querySelector('.chosen')
            if(el){
                const r=el.getBoundingClientRect(),s=$('scroll'),b=s.getBoundingClientRect()
                if(r.bottom>b.bottom-8)s.scrollTop+=r.bottom-b.bottom+9
                if(r.top<b.top+4)s.scrollTop-=b.top+4-r.top
                if(r.right<b.left+16||r.left>b.right-16)s.scrollLeft+=r.left-b.left-18
            }
        }
    }
    function commit(next,index,kind='music'){
        change(next,true)
        if(index>=0)select(index,kind,true)
    }
    function update(i,c){
        commit(withAudio(current(),items().map((v,j)=>j===i?c:v)),i)
    }
    function remove(){
        const hit=sel(),o=current()
        if(!hit)return
        if(hit.kind==='sound')return change({...o,sounds:o.sounds.filter((_,i)=>i!==hit.index)})
        change(withAudio(o,items().filter((_,i)=>i!==hit.index)))
    }
    function mute(){
        const hit=sel()
        if(hit?.kind!=='music')return
        const c=items()[hit.index];update(hit.index,{...c,muted:!c.muted})
    }
    function drawWave(canvas,c,scale){
        const peaks=c.peaks||findAsset(c.id)?.peaks||[]
        const w=Math.max(1,Math.min(8192,Math.round(c.length*scale)))
        canvas.width=w*2;canvas.height=44
        const g=canvas.getContext('2d');g.scale(2,2)
        let peak=1
        for(const n of peaks)peak=Math.max(peak,n)
        g.fillStyle=c.muted?'#a8afc0':'#89ebff'
        const step=peaks.length/c.duration/scale
        for(let x=0;x<w;x+=2){
            const local=x/w*c.length,t=c.offset+local
            const p=Math.floor((t%c.duration)/c.duration*peaks.length)
            let level=peaks[p]||0
            for(let j=1;j<Math.min(peaks.length,step*2);j++)level=Math.max(level,peaks[(j+p)%peaks.length]||0)
            const f=c.muted?.09:fadeGain(c,c.at+local)
            const height=clamp(Math.sqrt(level/peak*f)*20,1,21)
            g.fillRect(x,22-height,1.25,height)
        }
        if(c.beatTimes?.length&&c.duration>=.1){
            g.fillStyle='#ffd681'
            for(let start=-c.offset;start<c.length;start+=c.duration){
                for(const beat of c.beatTimes){
                    const t=start+beat
                    if(t>=0&&t<c.length)g.fillRect(t/c.length*w,0,1.5,6)
                }
                if(!c.loop)break
            }
        }
    }
    function timeline(w,d){
        const {o}=context(),selection=sel()
        const itemsByTime=audioItems(o).map((c,index)=>({c,index,kind:'music'}))
        const effects=(o.sounds||[]).flatMap((cue,index)=>{
            const a=findAsset(cue.id)
            if(!a||!o.cuts.some(([l,r])=>cue.start>=l&&cue.start<r))return []
            return [{index,kind:'sound',c:{...cue,name:a.name,duration:a.duration,offset:cue.offset||0,at:clockAt(o.cuts,cue.start),length:Math.min(cue.length??a.duration,lengthOf(o.cuts)-clockAt(o.cuts,cue.start))}}]
        })
        const rows=[...pack(itemsByTime),...pack(effects)]
        const names=rows.map(r=>r.pieces[0].kind)
        const icons=$('trackIcons')
        if(icons.dataset.audio!==names.join(',')||icons.querySelectorAll('.audioIcon').length!==names.length){
            icons.dataset.audio=names.join(',')
            icons.querySelectorAll('.audioIcon').forEach(n=>n.remove())
            icons.insertAdjacentHTML('beforeend',names.map(k=>'<b class="audioIcon" title="'+(k==='music'?'Audio':'Effects')+'">'+icon(k==='music'?'music-2':'audio-waveform')+'</b>').join(''))
        }
        const main=document.querySelector('main')
        main.classList.toggle('hasAudioLanes',!!rows.length)
        main.style.setProperty('--music-space',Math.min(rows.length,2)*49+'px')
        host.innerHTML=rows.map(({pieces})=>'<div class="musicLane">'+pieces.map(({c,index,kind})=>{
            const active=selection?.index===index&&selection.kind===kind,edge=kind==='music'
            const label=esc(c.name)+' · '+time(c.length)
            return '<button type="button" data-audio="'+index+'" data-kind="'+kind+'" class="audioPiece '+(active?'chosen ':'')+(c.muted?'silenced':'')+'" style="left:'+c.at/d*100+'%;width:'+Math.max(.001,c.length/d*100)+'%" title="'+label+'" aria-pressed="'+active+'" aria-label="'+label+'">'+
                '<span data-edge="start" title="Trim start"></span><strong>'+icon(c.muted?'volume-x':edge?'music-2':'audio-waveform')+'<em>'+esc(c.name)+'</em><small>'+time(c.length)+'</small></strong><canvas></canvas><span data-edge="end" title="Trim end"></span></button>'
        }).join('')+'</div>').join('')
        const canvases=host.querySelectorAll('canvas')
        let j=0
        for(const r of rows)for(const p of r.pieces)drawWave(canvases[j++],p.c,w/d)
    }
    function readTarget(e){
        const b=e.target.closest('[data-audio]')
        return b&&{i:+b.dataset.audio,kind:b.dataset.kind,edge:e.target.dataset.edge}
    }
    host.addEventListener('click',e=>{
        const x=readTarget(e)
        if(x&&e.detail===0)select(x.i,x.kind)
    })
    host.onpointerdown=e=>{
        const hit=readTarget(e)
        if(!hit||e.button!==0)return
        e.preventDefault();e.stopPropagation()
        const {i,edge,kind}=hit
        select(i,kind)
        const o=current(),d=editDuration(o),factor=d/host.getBoundingClientRect().width
        if(kind==='sound'){
            const cue=o.sounds[i],at=clockAt(o.cuts,cue.start),duration=findAsset(cue.id).duration
            const c={...cue,at,duration,offset:cue.offset||0,length:Math.min(cue.length??duration,lengthOf(o.cuts)-at)}
            drag={kind,i,factor,x:e.clientX,at,c,d,edge}
        }else{
            const c=items()[i]
            drag={kind,i,edge,factor,x:e.clientX,at:c.at,c,d}
        }
        host.setPointerCapture(e.pointerId)
    }
    host.onpointermove=e=>{
        if(!drag||!host.hasPointerCapture(e.pointerId)||!e.buttons)return
        const {x,at,factor,edge,c,d}=drag
        if(Math.abs(e.clientX-x)<3&&!drag.moved)return
        drag.moved=true
        const proposed=at+(e.clientX-x)*factor+(edge==='end'?c.length:0)
        const {o,position}=context(),video=lengthOf(o.cuts)
        const points=[0,video,position,...items().flatMap((a,i)=>i===drag.i?[]:[a.at,a.at+a.length])]
        const target=(!e.shiftKey&&ui.snapping()?points.find(p=>Math.abs(p-proposed)<factor*7):undefined)??proposed
        const el=host.querySelector('.chosen')
        if(!el)return
        if(drag.kind==='sound'&&!edge){
            drag.next=clamp(target,0,video-.01)
            el.style.left=drag.next/d*100+'%'
        }else{
            const next=drag.next=trimAudio(c,edge,drag.kind==='sound'?Math.min(video,target):target)
            el.style.left=next.at/d*100+'%';el.style.width=next.length/d*100+'%'
            el.querySelector('small').textContent=time(next.length)
            if(edge)drawWave(el.querySelector('canvas'),next,1/factor)
        }
    }
    host.onpointercancel=()=>{drag=null;inspect()}
    host.onlostpointercapture=()=>{
        const drop=drag;drag=null
        if(!drop?.moved||drop.next==null||!sel())return
        const o=current()
        if(drop.kind==='sound'){
            const change=drop.edge?{start:ui.locate(o.cuts,drop.next.at),offset:drop.next.offset,length:drop.next.length}:{start:ui.locate(o.cuts,drop.next)}
            commit({...o,sounds:o.sounds.map((v,i)=>i===drop.i?{...v,...change}:v)},drop.i,'sound')
        }
        else update(drop.i,drop.next)
    }
    function panel(el){
        const {o,m,position}=context(),picked=sel(),all=items()
        const idx=picked?.kind==='music'?picked.index:all.length-1
        const c=all[idx],video=lengthOf(o.cuts)
        const slider=(key,label,max,step,unit)=>'<label class="slider"><div class="line">'+label+'<span id="audioValue-'+key+'">'+(c[key]??0)+unit+'</span></div><input type="range" aria-label="'+label+'" min="0" max="'+max+'" step="'+step+'" value="'+(c[key]??0)+'" data-mix="'+key+'" data-unit="'+unit+'"></label>'
        const chooser='<div class="audioChooser">'+button('uploadTrack','Import audio','file-audio','primary')+button('newMusic','Free music','music-2')+'</div>'
        let details=''
        if(c&&picked?.kind!=='sound'){
            const over=c.at+c.length-video>.02
            details='<div class="clipAudioEdit col"><div class="line"><h3 title="'+esc(c.name)+'">'+esc(c.name)+'</h3>'+
                button('silenceTrack','',c.muted?'volume-x':'volume-2','round')+button('noMusic','','trash-2','round')+'</div>'+
                '<small>Starts at '+time(c.at)+' · Length '+time(c.length)+(c.bpm?' · '+c.bpm+' BPM':'')+'</small>'+
                '<div class="audioChooser">'+button('clipCaptions','Auto captions','captions')+button('clipBeat','Beat sync','audio-lines')+'</div>'+
                slider('volume','Volume',200,1,'%')+'<div class="audioChooser">'+slider('fadeIn','Fade in',Math.min(10,c.length).toFixed(2),.1,' s')+slider('fadeOut','Fade out',Math.min(10,c.length).toFixed(2),.1,' s')+'</div>'+
                (m.sound?toggle('clipDuck','Lower under speech',!!c.duck):'')+
                (over?'<small class="trackTail">Music plays over black for '+time(c.at+c.length-video)+' after the video.</small>':'')+
                button('fitTrack',over?'Trim to video end':'Loop to video end',over?'scissors':'repeat')+
                '<div class="audioChooser">'+button('trackStart','Start at 0','skip-back')+button('trackFull','Full length','move-horizontal')+'</div></div>'
        }
        el.insertAdjacentHTML('afterbegin','<h2>'+icon('audio-lines')+'Audio</h2>'+chooser+
            (details||'<small>Drop audio onto the timeline, or import a video here to extract its sound.</small>')+
            (all.length>1?'<div class="audioList">'+all.map((v,i)=>'<button data-jumptrack="'+i+'" class="'+(i===idx?'current':'')+'">'+icon(v.muted?'volume-x':'music-2')+'<span>'+esc(v.name)+'</span><small>'+time(v.length)+'</small></button>').join('')+'</div>':''))
        on('uploadTrack',()=>$('audioPick').click())
        on('newMusic',()=>stock.open('music'))
        for(const row of el.querySelectorAll('[data-jumptrack]'))row.onclick=()=>{const i=+row.dataset.jumptrack;select(i,'music',true);seek(all[i].at)}
        if(!details)return
        on('clipCaptions',()=>ui.audioEdit(idx))
        on('clipBeat',()=>ui.audioEdit(idx,true))
        const set=fields=>update(idx,{...c,...fields})
        on('trackStart',()=>set({at:0}))
        on('trackFull',()=>set({offset:0,length:c.duration,loop:false}))
        on('fitTrack',()=>{
            const at=c.at>=video-.03?0:c.at
            set({at,length:video-at,loop:c.offset+video-at>c.duration})
        })
        $('silenceTrack').ariaLabel=$('silenceTrack').title=c.muted?'Unmute track':'Mute track'
        on('silenceTrack',()=>set({muted:!c.muted}))
        $('noMusic').ariaLabel=$('noMusic').title='Remove audio clip'
        on('noMusic',()=>change(withAudio(o,all.filter((_,i)=>i!==idx))))
        if($('clipDuck'))$('clipDuck').onchange=()=>set({duck:$('clipDuck').checked})
        for(const input of el.querySelectorAll('[data-mix]')){
            const key=input.dataset.mix
            input.oninput=()=>{
                $('audioValue-'+key).textContent=input.value+input.dataset.unit
                const next={...c,[key]:+input.value}
                ui.listen(withAudio(o,all.map((v,i)=>i===idx?next:v)))
                const canvas=host.querySelector('[data-kind="music"][data-audio="'+idx+'"] canvas')
                if(canvas)drawWave(canvas,next,host.clientWidth/editDuration(o))
            }
            input.onchange=()=>set({[key]:+input.value})
        }
    }
    const menu=$('audioMenu')
    host.oncontextmenu=e=>{
        const hit=readTarget(e)
        if(!hit)return
        e.preventDefault();select(hit.i,hit.kind)
        const commands=hit.kind==='sound'?[]:[
            ['Split','Ctrl+B','scissors',ui.split],['Copy','Ctrl+C','copy',ui.copy],
            ['Duplicate','Ctrl+D','copy-plus',ui.duplicate],
            ['Fit to video','','align-horizontal-justify-end',()=>$('fitTrack').click()],
            [items()[hit.i].muted?'Unmute':'Mute','V','volume-2',mute]]
        commands.push(['Remove','Del','trash-2',remove])
        menu.innerHTML=commands.map(([label,key,i])=>'<button>'+icon(i)+label+'<small>'+key+'</small></button>').join('')
        menu.showPopover()
        menu.style.left=clamp(e.clientX,4,innerWidth-menu.offsetWidth-6)+'px';menu.style.top=clamp(e.clientY,4,innerHeight-menu.offsetHeight-6)+'px'
        Array.from(menu.children).forEach((b,i)=>b.onclick=()=>{menu.hidePopover();commands[i][3]()})
    }
    return {select,clear,selected:sel,timeline,panel,update,remove,mute,commit}
}
