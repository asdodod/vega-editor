import {modelPicker} from './picker.mjs'
import {templates} from './shorts.mjs'

const setupKey='vega.setup.v1'
const pages=['Video type','Editing','Appearance & recording']
const languages=[['auto','From profile'],['en','English'],['ru','Russian'],['uk','Ukrainian'],['es','Spanish'],['de','German'],['fr','French'],['pt','Portuguese']]
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
const keys=['profile','template','ai','auto','model','effort','theme','system','mic','recFPS','language','frames','sendSpeech','shareProfile','shareSources','quality']
const themes=[['system','System'],['light','Light'],['dark','Dark']]
const modesInOrder=['auto','short','game','lesson','talk','long','journal','raw']

export function firstRun(ui){
    const {$,icon,esc,api,prefs,remember,modes,glass,toggle,select}=ui
    const host=$('setupVega')
    let running=false
    const isNew=()=>!['done','skipped'].includes(localStorage.getItem(setupKey))
    function open(){
        if(running)return
        running=true
        const initial=isNew()
        ui.pause()
        const draft={...prefs,theme:prefs.theme||'system',recFPS:prefs.recFPS||60,system:prefs.system??true,mic:prefs.mic??false}
        const picker=modelPicker({prefs:draft,remember:()=>{},api,esc,icon})
        let step=0,connection='',checking=false,autoChoice=draft.profile==='raw'?true:draft.auto
        const mode=()=>modes.find(m=>m[0]===draft.profile)||modes[0]
        const listen=new AbortController()
        document.body.classList.add('settingUp')
        host.hidden=false
        host.innerHTML='<div class="setupLayout">'+
            '<div class="setupArt" aria-hidden="true"><div class="setupAura"></div>'+
                '<img class="setupObject setupMark" src="/vega.png" alt="" draggable="false">'+
                '<img class="setupObject setupSlate" src="/art/slate-14.png" alt="" draggable="false">'+
                '<div class="setupObject setupDemo"><div class="demoBar"><i></i><i></i><i></i></div><div class="demoScreen"><img src="/vega.png" alt=""></div><div class="demoTracks"><div></div><i></i><i></i></div></div>'+
                '<div id="setupCaption"></div></div>'+
            '<div class="setupRight">'+
                '<div class="setupNav"><div id="setupSteps" role="group" aria-label="Setup progress"></div><button id="setupSkip">'+(initial?'Skip setup':'Cancel')+'</button></div>'+
                '<div id="setupBody"></div>'+
                '<div class="setupBottom"><button id="setupBack">'+icon('chevron-left')+'Back</button><div class="grow"></div><button id="setupNext" class="primary"></button></div>'+
            '</div></div>'
        const body=$('setupBody'),back=$('setupBack'),next=$('setupNext')
        const alive=()=>running&&!listen.signal.aborted
        const caption=()=>{
            const [id,name]=mode()
            const label=step===0?name:step===1?(draft.auto?(draft.ai?'Codex':'Local editing'):'Manual editing'):themes.find(t=>t[0]===draft.theme)?.[1]+' theme'
            const detail=step===0?(id==='short'?'9:16 portrait':'Original aspect ratio'):step===1?(draft.auto?'After import or recording':'Edit when you choose'):draft.recFPS+' fps recording · '+draft.quality+'p export'
            $('setupCaption').innerHTML='<strong>'+esc(label)+'</strong><span>'+esc(detail)+'</span>'
        }
        function finish(save){
            if(!alive())return
            if(save){
                for(const key of keys)if(draft[key]!==undefined)prefs[key]=draft[key]
                if(draft.profile==='raw')prefs.auto=false
                remember()
            }
            if(initial||save)localStorage.setItem(setupKey,save?'done':'skipped')
            glass.previewTheme(null)
            running=false
            listen.abort()
            host.hidden=true;host.replaceChildren()
            document.body.classList.remove('settingUp')
            ui.done(save,initial)
        }
        function pressed(key,value){
            for(const b of body.querySelectorAll('[data-'+key+']'))b.setAttribute('aria-pressed',String(b.dataset[key]===value))
        }
        function header(title,description){
            return '<h1 id="setupTitle" tabindex="-1">'+title+'</h1><p class="setupIntro">'+description+'</p>'
        }
        function row(id,key,cb){
            const el=$(id)
            if(!el)return
            el.onchange=()=>{
                draft[key]=el.type==='checkbox'?el.checked:typeof draft[key]==='number'?+el.value:el.value
                cb?.();caption()
            }
        }
        function first(){
            body.innerHTML=header(initial?'Welcome to Vega':'Set up Vega','What do you usually make? You can change this for each video.')+
                '<div class="setupModes" role="group" aria-label="Default video type">'+modesInOrder.map(key=>{
                    const [id,name,symbol]=modes.find(m=>m[0]===key)
                    return '<button data-type="'+id+'">'+icon(symbol)+'<span>'+esc(name)+'</span>'+icon('check')+'</button>'
                }).join('')+'</div><div id="setupTypeNote" aria-live="polite"></div>'
            const update=()=>{
                const [id,,,note]=mode()
                pressed('type',id)
                $('setupTypeNote').innerHTML=id==='short'?
                    select('setupTemplate','Shorts style',[['','No template'],...templates.map(p=>[p.id,p.name])],draft.template):
                    '<p>'+esc(note)+'</p>'
                row('setupTemplate','template')
                caption()
            }
            for(const b of body.querySelectorAll('[data-type]'))b.onclick=()=>{
                if(draft.profile!=='raw')autoChoice=draft.auto
                draft.profile=b.dataset.type
                draft.auto=draft.profile==='raw'?false:autoChoice
                update()
            }
            update()
        }
        function editing(){
            const raw=draft.profile==='raw'
            body.innerHTML=header('How should Vega edit?',raw?'Original keeps the full video. You can still use Astra.':'Astra chat is available with either editor.')+
                '<div class="setupProviders" role="group" aria-label="Default editor">'+
                '<button data-editor="local">'+icon('cpu')+'Local</button><button data-editor="codex">'+icon('bot')+'Codex</button></div>'+
                '<div id="setupEngine"></div>'+
                '<div class="setupRows">'+toggle('setupAuto','Auto edit on import',!raw&&draft.auto)+select('setupSpeech','Spoken language',languages,draft.language)+'</div>'
            const auto=$('setupAuto')
            auto.disabled=raw
            row('setupAuto','auto',()=>{autoChoice=draft.auto;engine()})
            row('setupSpeech','language')
            function updateStatus(){
                const label=$('setupLink')
                if(!alive()||!label)return
                label.disabled=checking
                label.textContent=checking?'Checking…':connection||'Check sign-in'
            }
            function engine(){
                pressed('editor',draft.ai?'codex':'local')
                caption()
                const panel=$('setupEngine')
                if(!draft.ai){
                    panel.innerHTML='<p>Vega analyzes movement, clicks and audio on this PC. Local edits use no Codex requests.</p>'
                    return
                }
                const shared=[draft.frames?'video frames':'',draft.sendSpeech?'transcript':'',draft.shareProfile?'creator brief':'',draft.shareSources&&draft.profile==='journal'?'source notes':''].filter(Boolean)
                panel.innerHTML='<div class="setupLinkRow"><strong>Codex account</strong><button id="setupLink"></button></div>'+
                    '<p class="setupShare">'+(auto.checked?'Each import or recording sends':'Generate edit sends')+' a request with your instructions, timing and activity data'+(shared.length?', plus '+shared.join(', '):'')+'.</p>'+
                    '<details><summary>Model and optional sharing</summary>'+picker.html()+toggle('setupFrames','Include up to 12 frames',draft.frames)+toggle('setupTranscript','Include transcript',draft.sendSpeech)+toggle('setupBrief','Include creator brief',draft.shareProfile)+(draft.profile==='journal'?toggle('setupNotes','Include source notes',draft.shareSources):'')+'</details>'
                const details=panel.querySelector('details')
                details.ontoggle=()=>{if(details.open&&!details.querySelector('.modelRow'))picker.mount(panel)}
                for(const [id,key] of [['setupFrames','frames'],['setupTranscript','sendSpeech'],['setupBrief','shareProfile'],['setupNotes','shareSources']]){
                    row(id,key,()=>{engine();panel.querySelector('details').open=true;$(id).focus({preventScroll:true})})
                }
                updateStatus()
                $('setupLink').onclick=async()=>{
                    if(checking)return
                    checking=true;updateStatus()
                    try{
                        const r=await api('connection',{refresh:true})
                        connection=r.signedIn?'Signed in':'Sign in to Codex, then retry'
                    }catch{connection='Unavailable · Retry'}
                    finally{checking=false;updateStatus()}
                }
            }
            for(const el of body.querySelectorAll('[data-editor]'))el.onclick=()=>{draft.ai=el.dataset.editor==='codex';engine()}
            engine()
        }
        function last(){
            body.innerHTML=header('Make it yours','Preview a theme and set your recording defaults.')+
                '<div class="setupThemes" role="group" aria-label="Theme">'+themes.map(([key,name])=>
                    '<button data-theme-choice="'+key+'"><span><i></i><i></i><i></i></span>'+name+'</button>').join('')+'</div>'+
                '<div class="setupRows">'+toggle('setupSystem','System audio',draft.system)+toggle('setupMic','Microphone',draft.mic)+
                select('setupFps','Recording frame rate',[[30,'30 fps'],[60,'60 fps']],draft.recFPS)+
                select('setupQuality','Export resolution',[[720,'720p'],[1080,'1080p']],draft.quality)+'</div>'
            function preview(){
                for(const b of body.querySelectorAll('[data-theme-choice]'))b.setAttribute('aria-pressed',String(b.dataset.themeChoice===draft.theme))
                glass.previewTheme(draft.theme);caption()
            }
            for(const b of body.querySelectorAll('[data-theme-choice]'))b.onclick=()=>{draft.theme=b.dataset.themeChoice;preview()}
            row('setupSystem','system');row('setupMic','mic');row('setupFps','recFPS');row('setupQuality','quality')
            preview()
        }
        function show(n){
            const direction=Math.sign(n-step)
            step=n;host.dataset.step=step
            back.hidden=step===0
            next.innerHTML=step===2?'Finish setup'+icon('check'):'Continue'+icon('arrow-right')
            $('setupSteps').innerHTML=pages.map((page,i)=>'<button aria-label="Step '+(i+1)+' of 3, '+page+'" title="'+page+'" '+(i===step?'aria-current="step"':i>step?'disabled':'')+'></button>').join('')+'<span>'+(step+1)+' of 3</span>'
            Array.from($('setupSteps').querySelectorAll('button')).forEach((b,i)=>b.onclick=()=>{if(i<step)show(i)})
            ;[first,editing,last][step]()
            body.scrollTop=0
            $('setupTitle').focus({preventScroll:true})
            if(!reduced.matches)body.animate([{opacity:.12,translate:direction*24+'px 0'},{opacity:1,translate:'0 0'}],{duration:285,easing:'cubic-bezier(.2,.8,.14,1)'})
        }
        $('setupSkip').onclick=()=>finish(false)
        back.onclick=()=>{if(step>0)show(step-1)}
        next.onclick=()=>step===2?finish(true):show(step+1)
        window.addEventListener('keydown',e=>{
            if(e.defaultPrevented||document.querySelector(':popover-open')||e.target.closest('select,input,textarea'))return
            if(e.key==='Escape'){e.preventDefault();finish(false)}
            if(e.key==='Enter'&&!e.repeat&&!e.target.closest('button,summary')){e.preventDefault();next.click()}
        },{signal:listen.signal})
        show(0)
    }
    return {open,isNew,visible:()=>running}
}
