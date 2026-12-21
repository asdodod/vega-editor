import {edit,draw,clockAt,lengthOf,locate,clamp,screenDemo} from './engine.mjs'
import {cleanScreen,withMotionBlur,blurEnabled} from './motion.mjs'
import {templates,templateById} from './shorts.mjs'
import {wordsFor,popDefaults,drawPopWord,cues} from './transcript.mjs'
import {dismiss} from './spring.mjs'
import {previewMixer} from './mixer.mjs'
import {cutBuffer} from './cut-buffer.mjs'
import {keepPhotos} from './editing.mjs'
import {drawLayers} from './titles.mjs'
const names=p=>p.id==='steps'?['Step 1','Step 2','Step 3']:p.id==='reveal'?['Before','After']:['Opening line','Last line']
const artwork=['#bc91ff','#63d6af','#dcff69','#ff81a3','#ff8054','#f5ba62','#c4acff','#f9d758']
const covers={experiment:['TRY 01','signal'],stream:['Full HUD','plain'],clutch:['CLUTCH','impact'],rhythm:['On beat','pulse'],story:['Show & Tell','plain'],reveal:['Match cut','ink'],take:['Soundbite','ribbon']}
function strip(canvas,m,cuts,img){
    if(!img?.naturalWidth)return
    const g=canvas.getContext('2d'),sw=img.naturalWidth/18,sh=img.naturalHeight
    const d=lengthOf(cuts),n=Math.max(4,Math.round(canvas.width/(canvas.height*sw/sh)))
    for(let i=0;i<n;i++){
        const source=locate(cuts,d*(i+.5)/n)
        const frame=clamp(Math.floor(18*source/m.duration),0,17)
        g.drawImage(img,frame*sw,0,sw,sh,canvas.width*i/n,0,canvas.width/n+1,canvas.height)
    }
}
function labelTime(o,i){
    const d=lengthOf(o.cuts)
    if(o.short.id==='steps')return d*(i+.45)/3
    if(o.short.id==='reveal')return d*(i+.54)/2
    return i?d-Math.min(.86,d*.12):Math.min(1.1,d*.17)
}
function posterTime(o){
    const scene=o.scenes?.find(s=>['cards','game'].includes(s.kind))
    if(scene)return clockAt(o.cuts,(scene.start+scene.end)/2)
    const d=lengthOf(o.cuts),move=o.zooms[0]
    if(o.short?.id==='reveal')return d*.74
    if(o.short?.id==='rhythm')return d*.62
    return move?clockAt(o.cuts,(move[0]+move[1])/2):Math.min(.68,d*.37)
}
export function shortStudio(ui){
    const {$,icon,esc,button,on,toggle,context,popup,change,pause,time,notify}=ui
    let cache=null,filter='All',activeId='',closeVideo
    function plans(){
        const {m,o}=context()
        if(cache?.m===m&&cache?.o===o&&cache.words===m.words&&cache.faces===m.faces)return cache.list
        const list=new Map(),inputs=ui.preserve(),source={...m,...inputs},profile=ui.profile()
        for(const p of templates){
            const options=edit(source,'short',p.id,null,profile)
            Object.assign(options,inputs,{editMode:'short'})
            if(p.id==='popup'&&o.short?.id!=='popup')Object.assign(options,popDefaults,{captions:!!wordsFor(m,o).length})
            if(o.short){
                options.short.focus=o.short.focus
                if(p.id===o.short.id){
                    const sampleText=p.id==='reveal'&&o.short.version!==2&&o.short.labels.join('|').toLowerCase()==='before|after'
                    if(!sampleText)options.short.labels=[...o.short.labels]
                    if(o.short.accent)options.short.accent=o.short.accent
                }
            }
            list.set(p.id,keepPhotos(options,o))
        }
        cache={list,m,o,words:m.words,faces:m.faces}
        return list
    }
    function poster(canvas,o,at){
        const {assets,m}=context(),img=assets.cards?.naturalWidth?assets.cards:assets.thumb
        if(!img.naturalWidth)return
        const t=locate(o.cuts,at??posterTime(o)),frame=clamp(Math.floor(18*t/m.duration),0,17)
        const sample=document.createElement('canvas')
        const sw=img.naturalWidth/18,sh=img.naturalHeight
        const iw=Math.min(sw,sh*m.w/m.h),ih=Math.min(sh,sw*m.h/m.w)
        sample.width=Math.max(1,Math.round(iw));sample.height=Math.max(1,Math.round(ih))
        sample.getContext('2d').drawImage(img,frame*sw+(sw-iw)/2,(sh-ih)/2,iw,ih,0,0,sample.width,sample.height)
        const g=canvas.getContext('2d')
        if(o.short?.id==='popup'&&canvas.id==='sample-popup'){
            draw(g,sample,m,{...o,captions:false},t,assets)
            const clock=at??.18
            drawPopWord(g,['Pop-up','one','word','at','a','time'][Math.floor(clock/.36)%6],clock%.36,.36)
            return
        }
        draw(g,sample,m,o,t,assets)
        // Typography samples live only on the gallery covers.
        const p=templateById(o.short?.id),cover=covers[p?.id]
        if(canvas.id.startsWith('sample-')&&cover&&!o.short.labels.some(Boolean)){
            const [text,style]=cover
            const color=o.short.accent||p.accent
            drawLayers(g,[{kind:'text',style,text,x:.5,y:p.id==='story'?.63:.34,size:p.id==='clutch'?18:14,
                start:0,end:4,color,accent:color}],at===undefined?1.1:.25+at%2.4)
        }
    }
    function samples(){
        if(!$('presets')||!context())return
        const list=plans()
        for(const el of $('presets').querySelectorAll('[data-preset]'))poster(el.querySelector('canvas'),list.get(el.dataset.preset))
    }
    function sampleButton(p,current){
        const d=lengthOf(plans().get(p.id).cuts),selected=p.id===current
        return '<button class="shortCard" data-preset="'+p.id+'" data-group="'+p.group+'" aria-pressed="'+selected+'" title="'+esc(p.note)+'">'+
            '<canvas width="162" height="288" style="--cover:'+p.accent+'" id="sample-'+p.id+'"></canvas>'+
            '<span class="shortName">'+esc(p.name)+'</span><small>'+esc(p.summary)+'</small><b>'+time(d,false)+'</b><i>'+icon('play')+'</i></button>'
    }
    function inspector(el){
        const {m,o}=context()
        if(m.blank){
            el.innerHTML='<h2>Shorts</h2><p>Use a recording for automatic cuts. This canvas supports photos, animated text and music.</p>'+
            button('blankText','Add text','type')+button('blankPhotos','Add photos','image-plus')+button('blankVideo','Import a video','folder-open','primary')
            on('blankText',()=>$('addTitle').click());on('blankPhotos',()=>$('addPhotos').click());on('blankVideo',()=>$('import').click())
            return
        }
        const current=templateById(o.short?.id)
        if(activeId!==m.id){activeId=m.id;filter='All'}
        el.innerHTML='<div class="line shortHead"><h2>Shorts</h2><small>9:16</small></div>'+
            '<p>Preview a style. New Shorts start with Clean motion and blur off.</p>'+
            '<div class="shortTabs">'+['All','Gaming','Story','Screen'].map(name=>'<button data-filter="'+name+'" aria-pressed="'+(name===filter)+'">'+name+'</button>').join('')+'</div>'+
            '<div id="presets">'+templates.map(p=>sampleButton(p,current?.id)).join('')+'</div>'+
            (current?'<div class="line"><h3>'+esc(current.name)+'</h3>'+button('adjustShort','Customize','sliders-horizontal')+'</div>'+
                button('editCaptions','Edit captions','captions')+button('shortExport','Export Short','upload','primary'):'')+
            button('simpleShort','No template','film')+
            '<small>Keep the current timing or try a new cut. You can undo an applied style.</small>'
        function update(){
            for(const b of el.querySelectorAll('[data-filter]'))b.setAttribute('aria-pressed',String(b.dataset.filter===filter))
            for(const b of el.querySelectorAll('[data-preset]'))b.hidden=filter!=='All'&&b.dataset.group!==filter
        }
        for(const b of el.querySelectorAll('[data-filter]'))b.onclick=()=>{filter=b.dataset.filter;update()}
        update();samples()
        for(const b of el.querySelectorAll('[data-preset]')){
            const id=b.dataset.preset,canvas=b.querySelector('canvas'),opts=plans().get(id)
            b.onclick=()=>open(id)
            let tick
            b.onpointerenter=()=>{
                if(matchMedia('(prefers-reduced-motion: reduce)').matches)return
                const from=performance.now(),d=lengthOf(opts.cuts)
                let prev=0
                const loop=now=>{
                    if(!b.isConnected||$('dialog').open)return
                    if(now-prev>85){poster(canvas,opts,(posterTime(opts)+(now-from)/1000)%d);prev=now}
                    tick=requestAnimationFrame(loop)
                }
                tick=requestAnimationFrame(loop)
            }
            b.onpointerleave=()=>{cancelAnimationFrame(tick);if(b.isConnected)poster(canvas,opts)}
        }
        on('simpleShort',()=>open(''))
        if(current){
            on('adjustShort',()=>open(current.id,true));on('shortExport',()=>$('export').click())
            on('editCaptions',ui.captions)
        }
    }
    function open(id,customize=false){
        closeVideo?.()
        pause()
        const {m,o,assets,video}=context()
        const drafts=new Map()
        const options=key=>{
            if(!drafts.has(key)){
                let opt
                if(!key){
                    opt=cleanScreen({...o,ratio:'portrait',fit:'cover',editMode:'short'},m)
                    delete opt.short
                    opt.scenes=o.scenes?.filter(s=>!['cards','game'].includes(s.kind))
                }else if(customize&&key===o.short?.id)opt=structuredClone(o)
                else opt=structuredClone(plans().get(key))
                drafts.set(key,opt)
            }
            return drafts.get(key)
        }
        let selected=id,base=options(id),draft=base,keep=customize||!id,muted=true
        let at=0,raf=0,part=0,playing=false,disposed=false,inFlight=false,last=-1
        popup('Preview Short','<div class="shortWorkspace">'+
            '<div class="shortPlayer"><div class="shortStage"><canvas id="cutScreen" width="450" height="800"></canvas><span id="cutStatus" role="status">Loading preview…</span></div>'+
            '<div class="cutControls"><button id="cutPlay" title="Play or pause · Space">'+icon('play')+'</button><input type="range" aria-label="Short preview time" id="cutScrub" min="0" step=".01"><small id="cutTime"></small><button id="cutMute" title="Unmute source audio">'+icon('volume-x')+'</button></div></div>'+
            '<div class="shortRight"><div id="shortSettings">'+
            '<div class="changeStyle">'+button('prevStyle','','chevron-left')+'<select aria-label="Shorts style" id="trialStyle">'+templates.map(p=>'<option value="'+p.id+'">'+esc(p.name)+'</option>').join('')+'<option value="">No template</option></select>'+button('nextStyle','','chevron-right')+'</div>'+
            '<p id="trialNote"></p><div id="trialTiming"></div><div id="draftOptions"></div></div>'+
            '<div id="cutAction">'+button('cancelCut','Cancel','x')+button('commitCut','Apply to timeline','check','primary')+'</div></div></div>')
        const dialog=$('dialog'),screen=$('cutScreen'),scrub=$('cutScrub'),status=$('cutStatus')
        dialog.className='shortDialog'
        $('prevStyle').ariaLabel='Previous style';$('nextStyle').ariaLabel='Next style'
        let src=document.createElement('video')
        const mix=previewMixer(src,message=>{status.hidden=false;status.textContent=message})
        const buffer=cutBuffer(mix)
        src.playsInline=true;src.muted=true;src.preload='auto'
        const duration=()=>lengthOf(draft.cuts)
        const alive=()=>dialog.open&&screen.isConnected&&!disposed
        function stop(){
            playing=false;cancelAnimationFrame(raf);src.pause();mix.stop()
            if(alive())$('cutPlay').innerHTML=icon('play')
        }
        const destroy=closeVideo=()=>{
            if(disposed)return
            disposed=true;stop();buffer.release();mix.close()
            src.onloadedmetadata=src.onloadeddata=src.onseeked=src.onended=src.onerror=null
            src.removeAttribute('src');src.load()
        }
        const onClose=()=>{
            if(alive())return
            dialog.removeEventListener('close',onClose);destroy()
        }
        dialog.addEventListener('close',onClose)
        const clock=()=>{
            scrub.value=at
            $('cutTime').textContent=time(at)+' / '+time(duration(),false)
            $('trialTiming').style.setProperty('--cursor',100*at/duration()+'%')
        }
        function paint(){
            if(!alive()||src.readyState<2||src.seeking)return
            const t=locate(draft.cuts,Math.min(at,duration()-.001))
            draw(screen.getContext('2d'),src,m,draft,t,assets)
            status.hidden=true;last=t
            clock()
        }
        function jump(t){
            at=clamp(t,0,duration())
            const source=locate(draft.cuts,Math.min(at,duration()-.001))
            part=draft.cuts.findIndex(([a,b])=>source>=a&&source<b)
            if(part<0)part=draft.cuts.length-1
            if(playing)mix.stop()
            if(src.readyState>0)src.currentTime=clamp(source,0,Math.max(0,m.duration-.012))
            clock();paint()
        }
        function tick(){
            if(!playing||!alive())return
            if(!src.seeking&&src.readyState>1){
                if(src.currentTime>=draft.cuts[part][1]-.007||src.ended){
                    if(part===draft.cuts.length-1){stop();jump(duration());return}
                    src=buffer.advance(src,draft.cuts,part,stop)
                    part++
                    at=clockAt(draft.cuts,Math.max(src.currentTime,draft.cuts[part][0]))
                    buffer.prepare(src,draft.cuts,part)
                }else at=clockAt(draft.cuts,src.currentTime)
                if(!src.seeking&&!muted)mix.sync(at)
                const next=locate(draft.cuts,at)
                if(Math.abs(next-last)>.029)paint()
            }
            raf=requestAnimationFrame(tick)
        }
        function play(){
            if(playing)return stop()
            if(at>=duration()-.04)jump(0)
            playing=true;$('cutPlay').innerHTML=icon('pause')
            if(!muted)mix.sync(at,true)
            src.play().catch(()=>{if(alive())stop()})
            buffer.prepare(src,draft.cuts,part)
            raf=requestAnimationFrame(tick)
        }
        function timing(){
            if(keep&&selected){
                const photos=o.scenes?.filter(s=>s.kind==='source')||[]
                const zooms=base.screenStyle==='clean'?o.zooms.filter(z=>z[5]!=='auto'):base.screenStyle==='studio'?screenDemo(m,o).zooms:o.zooms
                draft={...base,cuts:o.cuts,zooms,scenes:[...photos,...(base.scenes||[]).filter(s=>s.kind!=='source'&&o.cuts.some(([a,b])=>s.start>=a&&s.end<=b))]}
            }else draft=base
            scrub.max=duration();mix.configure(m,draft)
            $('cutMute').disabled=!m.sound&&!draft.music&&!draft.sounds?.length&&!draft.soundFx
            const count=draft.cuts.length
            $('trialTiming').innerHTML='<div class="line"><b>'+time(duration())+' · '+count+(count>1?' clips':' clip')+'</b><small>From '+time(m.duration,false)+'</small></div>'+
                '<div class="cutMap"><canvas id="cutStrip" width="820" height="76" aria-hidden="true"></canvas>'+draft.cuts.map(([a,b],i)=>'<button data-slice="'+i+'" title="Source '+time(a)+' to '+time(b)+'" aria-label="Preview clip '+(i+1)+'" style="flex-grow:'+(b-a)+'"></button>').join('')+'</div>'
            strip($('cutStrip'),m,draft.cuts,assets.cards?.naturalWidth?assets.cards:assets.thumb)
            for(const b of $('trialTiming').querySelectorAll('button'))b.onclick=()=>{stop();jump(clockAt(draft.cuts,draft.cuts[+b.dataset.slice][0]))}
        }
        function settings(key,resumeAt=null){
            stop();selected=key;base=options(key)
            const p=templateById(key),right=$('draftOptions')
            $('trialStyle').value=key
            $('trialNote').textContent=p?p.note:'Keep the current cuts in a vertical frame. Remove template titles and framing effects.'
            if(!p)keep=true
            timing()
            const canCrop=!!p&&m.w/m.h>9/16&&(key!=='steps'||base.short.version===2&&m.w/m.h>1.12)
            const follows=key==='steps'?m.clicks.length&&base.autoFace!==false:!!base.autoFace
            const canFollow=key==='steps'?m.clicks.length:key!=='stream'&&(m.faces?.length||m.track.length&&base.show)
            right.innerHTML=((m.recorded||m.track.length)?'<div class="segment screenChoice" role="group" aria-label="Screen motion">'+
                button('shortClean','Clean','video',base.screenStyle==='clean'?'active':'')+
                button('shortStudio','Screen demo','monitor-play',base.screenStyle==='studio'?'active':'')+'</div>':'')+
                toggle('shortMotionBlur','Motion blur',blurEnabled(base))+
                (p?toggle('keepTiming','Keep my current cuts',keep):'')+
                (canCrop?'<label class="slider"><div class="line">Horizontal focus<span id="focusValue">'+base.short.focus+'%</span></div><input type="range" id="focus" min="0" max="100" value="'+base.short.focus+'"></label>':'')+
                (canCrop&&canFollow?toggle('followSpeaker',key==='steps'?'Follow recorded clicks':'Follow speaker or clicks',!!follows):'')+
                (p?base.short.labels.map((label,i)=>'<label class="shortField">'+names(p)[i]+'<input type="text" maxlength="72" data-label="'+i+'" placeholder="Optional" value="'+esc(label)+'"></label>').join(''):'')+
                (wordsFor(m,base).length?toggle('sampleCaptions',key==='popup'?'Pop-up captions':'Captions',!!base.captions):
                    key==='popup'?'<div class="popNotice">'+(m.sound?button('popAnalyze','Generate captions','audio-lines')+'<small>Uses speech recognition on this PC.</small>':'<small>No audio. Import subtitles for this video.</small>')+button('popImport','Import SRT or VTT','captions')+'</div>':'')+
                (p?'<div class="line shortPalette">Accent<div>'+[...new Set([p.accent,...artwork])].slice(0,7).map(color=>'<button data-tint="'+color+'" aria-label="Accent '+color+'" aria-pressed="'+((base.short.accent||p.accent)===color)+'" style="background:'+color+'"></button>').join('')+'</div></div>':'')+
                '<small>Preview only. Apply to save a version and update the timeline.</small>'
            if($('shortClean')){
                for(const id of ['shortClean','shortStudio'])$(id).setAttribute('aria-pressed',String($(id).classList.contains('active')))
                const choose=opt=>{drafts.set(key,opt);settings(key,at)}
                on('shortClean',()=>choose(cleanScreen(base,m)))
                on('shortStudio',()=>choose(screenDemo(m,base)))
            }
            $('shortMotionBlur').onchange=e=>{
                base=withMotionBlur(base,e.target.checked)
                drafts.set(key,base);timing();paint()
            }
            if($('keepTiming'))$('keepTiming').onchange=e=>{keep=e.target.checked;stop();timing();jump(0)}
            if($('popAnalyze'))on('popAnalyze',async()=>{
                stop();destroy()
                try{
                    await ui.analyze({speech:true,force:true})
                    if(context()?.m!==m)return
                    cache=null
                    if(!wordsFor(m,o).length){ui.captions(true);notify('No speech found. Try importing an SRT or VTT file.');return}
                    open('popup')
                }catch(e){ui.fail(e)}
            })
            if($('popImport'))on('popImport',()=>{destroy();ui.captions(true);$('subImport')?.click()})
            if($('focus'))$('focus').oninput=e=>{
                base.short.focus=+e.target.value;draft.autoFace=base.autoFace=false
                $('focusValue').textContent=base.short.focus+'%'
                if($('followSpeaker'))$('followSpeaker').checked=false
                paint()
            }
            if($('followSpeaker'))$('followSpeaker').onchange=e=>{draft.autoFace=base.autoFace=e.target.checked;paint()}
            function palette(){
                const el=right.querySelector('.shortPalette')
                if(el)el.hidden=!base.captions&&!base.short.labels.some(s=>s.trim())&&
                    !['steps','reveal','story'].includes(key)&&!(key==='stream'&&m.w>m.h)
            }
            palette()
            if($('sampleCaptions'))$('sampleCaptions').onchange=e=>{draft.captions=base.captions=e.target.checked;palette();paint()}
            for(const el of right.querySelectorAll('[data-label]')){
                const index=+el.dataset.label
                el.onfocus=()=>{stop();jump(labelTime(draft,index))}
                el.oninput=()=>{base.short.labels[index]=el.value;palette();paint()}
            }
            for(const el of right.querySelectorAll('[data-tint]'))el.onclick=()=>{
                const color=el.dataset.tint
                base.short.accent=color;draft.captionColor=base.captionColor=color
                for(const b of right.querySelectorAll('[data-tint]'))b.setAttribute('aria-pressed',String(el===b))
                const line=base.short.labels.findIndex(s=>s.trim())
                if(!playing&&line!==-1)jump(labelTime(draft,line))
                else if(!playing&&key==='reveal')jump(Math.max(0,duration()*.5-.07))
                else if(!playing&&key==='story')jump(posterTime(draft))
                else paint()
            }
            $('shortSettings').scrollTop=0
            const cue=key==='popup'&&draft.captions?cues(m,draft)[0]:null
            const start=resumeAt??(cue?Math.min(cue.start+.105,(cue.start+cue.end)/2):0)
            at=start
            poster(screen,draft,start)
            jump(start)
        }
        on('cutPlay',play);screen.onclick=play
        scrub.oninput=()=>{stop();jump(+scrub.value)}
        on('cutMute',()=>{
            muted=!muted;src.muted=muted
            mix.stop()
            if(!muted&&playing)mix.sync(at,true)
            $('cutMute').title=muted?'Unmute preview':'Mute preview'
            $('cutMute').innerHTML=icon(muted?'volume-x':'volume-2')
        })
        $('cutMute').title='Unmute preview'
        const cycle=dir=>{
            const all=Array.from($('trialStyle').options).map(el=>el.value)
            if(!selected)keep=false
            settings(all[(all.indexOf(selected)+dir+all.length)%all.length])
        }
        on('prevStyle',()=>cycle(-1));on('nextStyle',()=>cycle(1))
        $('trialStyle').onchange=e=>{if(!selected)keep=false;settings(e.target.value)}
        dialog.querySelector('.shortWorkspace').onkeydown=e=>{
            if(e.code==='Space'&&!e.target.closest('input,button,select,textarea')){e.preventDefault();play()}
        }
        on('cancelCut',()=>dismiss(dialog))
        on('commitCut',async()=>{
            if(inFlight)return
            inFlight=true;stop()
            const next=draft,chosen=selected
            $('commitCut').disabled=true
            try{
                if(context()?.o!==o)throw Error('The project changed. Reopen the preview.')
                await ui.snapshot()
                if(!alive()||context()?.o!==o)return
                destroy();dialog.close()
                ui.commit(next,chosen)
            }catch(e){
                if(alive()){
                    status.hidden=false;status.textContent=e.message
                    $('commitCut').disabled=false
                }
            }finally{inFlight=false}
        })
        src.onloadedmetadata=()=>jump(at)
        src.onloadeddata=paint;src.onseeked=paint
        src.onended=()=>{if(alive()){stop();jump(duration())}}
        src.onerror=()=>{if(alive()){stop();status.textContent='Could not play the source.';status.hidden=false;$('commitCut').disabled=true}}
        settings(id)
        src.src=video.currentSrc||video.src
        screen.tabIndex=0;screen.ariaLabel='Short preview. Space to play or pause.'
        screen.focus({preventScroll:true})
    }
    return {inspector,samples}
}
