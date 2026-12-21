import {overlayPlayer,placeEffect} from './effects-ui.mjs'
import {astraChat} from './chat.mjs'
import {firstRun} from './setup.mjs'
import {imageDataURL,isPhoto,keepPhotos,sourceFile} from './editing.mjs'
import {layerStudio} from './layers.mjs'
import {retentionTools} from './review.mjs'
import {writing} from './writing.mjs'
import {workshop} from './workshop.mjs'
import {previewMixer,audioItems,editDuration,newAudio,withAudio} from './mixer.mjs'
import {audioTracks,isAudio,trimAudio,splitTracks} from './audio-tracks.mjs'
import {applySoundCommand,effectInventory} from './sound-edits.mjs'
import {bindShortcuts} from './shortcuts.mjs'
import {assetLibrary} from './library.mjs'
import {projects} from './home.mjs'
import {findAsset} from './assets.mjs'
import {appear,dismiss,refreshPanel,oldTiles,popGlyph,openView,windowMotion} from './spring.mjs'
import {liquidGlass} from './glass.mjs'
import {modelPicker} from './picker.mjs'
import {createProfiles,applyLook,editorBrief} from './creator.mjs'
import {motionDefaults,automaticZooms,cleanScreen,blurEnabled,withMotionBlur} from './motion.mjs'
import {zoomPointPicker,zoomInterval,previewPoint} from './screen-edit.mjs'
import {edit,defaults,screenDemo,draw,clockAt,locate,clamp,dimensions,lengthOf,colors} from './engine.mjs'
import {templates,templateById,capCuts} from './shorts.mjs'
import {popDefaults,wordsFor,syncVoice} from './transcript.mjs'
import {shortStudio} from './shorts-preview.mjs'
import {cutBuffer} from './cut-buffer.mjs'
import {speechStudio,speechPrompt,parseSpeech} from './speech-ui.mjs'
const $=id=>document.getElementById(id)
let video=$('video')
const canvas=$('canvas'),dialog=$('dialog'),ctx=canvas.getContext('2d',{alpha:false}),thumb=new Image()
const icon=name=>'<svg aria-hidden="true"><use href="/icons.svg#'+name+'"/></svg>'
document.querySelectorAll('[data-i]').forEach(b=>b.innerHTML=icon(b.dataset.i))
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const on=(id,fn)=>$(id).onclick=fn
const text=(id,s)=>{const el=$(id);if(el.textContent!==String(s))el.textContent=s}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
let tracksWidth=0,viewportWidth=0,tickFrame=0,trackScroll=0
let direct=false,lastPreview=-1,adaptiveQuality=800,qualityWindow=0,previewFrames=0
let m,o,panel='auto',undo=[],redo=[],selection=0,zoom=-1,position=0,part=0,busy=false,toast,comment='',playing=false
const assets={thumb,cards:null,images:new Map()};let versions=[]
const native=window.__VEGA_RUST__?window.ipc:window.chrome?.webview
const windowCommand=message=>native?.postMessage(message)
if(native){
    document.documentElement.classList.add('desktop')
    const prepareResize=windowMotion()
    const toggleMaximize=()=>{prepareResize();windowCommand('maximize')}
    for(const [id,cmd] of [['minWindow','minimize'],['maxWindow','maximize'],['closeWindow','close']]){
        $(id).onmousedown=e=>{if(e.button===0)e.preventDefault()}
        on(id,()=>cmd==='maximize'?toggleMaximize():windowCommand(cmd))
    }
    const root=document.documentElement
    const showCaptionState=()=>{
        if(!window.__VEGA_RUST__)root.classList.toggle('maximized',Math.abs(window.outerWidth-screen.availWidth)<4&&Math.abs(window.outerHeight-screen.availHeight)<4)
        const desc=root.classList.contains('maximized')?'Restore down':'Maximize'
        $('maxWindow').title=desc;$('maxWindow').ariaLabel=desc
    }
    addEventListener('resize',showCaptionState);showCaptionState()
    new MutationObserver(showCaptionState).observe(root,{attributes:true,attributeFilter:['class']})
    const bar=document.querySelector('header')
    bar.onmousedown=e=>{
        if(e.button!==0||e.target.closest('button,select,input,textarea'))return
        const end=()=>{window.removeEventListener('mousemove',move);window.removeEventListener('mouseup',end);window.removeEventListener('blur',end)}
        const move=evt=>{
            if(!(evt.buttons&1))return end()
            if(Math.hypot(evt.screenX-e.screenX,evt.screenY-e.screenY)<3)return
            end();windowCommand('drag')
        }
        window.addEventListener('mousemove',move);window.addEventListener('mouseup',end);window.addEventListener('blur',end)
    }
    bar.ondblclick=e=>{if(!e.target.closest('button,select,input,textarea'))toggleMaximize()}
    for(const edge of ['w','e','n','nw','ne','s','sw','se']){
        const n=$('windowEdges').childElementCount+1
        const handle=document.createElement('div')
        handle.className='edge '+edge;handle.onmousedown=()=>windowCommand('edge-'+n)
        $('windowEdges').append(handle)
    }
    native.addEventListener?.('message',e=>{if(e.data==='stop')api('stop').catch(fail)})
    window.addEventListener('vega-stop',()=>api('stop').catch(fail))
    window.addEventListener('vega-busy-close',()=>{if($('progress'))text('progress','Finish or cancel this task before closing Vega.')})
}
const prefs={profile:'auto',template:'story',ai:false,model:'codex',frames:false,sendSpeech:false,shareSources:false,transcribe:true,faceCrop:true,language:'auto',auto:true,export:false,quality:1080,fps:60,request:'',...JSON.parse(localStorage.vega||'{}')}
const remember=()=>localStorage.vega=JSON.stringify(prefs)
const glass=liquidGlass({prefs,remember})
const mixer=previewMixer(video,notify)
const buffer=cutBuffer(mixer)
const overlays=overlayPlayer(assets,()=>{paint();window.dispatchEvent(new Event('vega-overlay-frame'))},notify)
const picker=modelPicker({prefs,remember,api,esc:escape,icon})
function notify(s){
    text('notice',s);$('notice').hidden=false;clearTimeout(toast)
    toast=setTimeout(()=>$('notice').hidden=true,5200)
}
function popup(title,content,lock=false){
    const wasOpen=dialog.open
    dialog.className=''
    dialog.innerHTML='<div class="col"><div class="line"><h2>'+title+'</h2>'+(lock?'':'<button id="close">'+icon('x')+'</button>')+'</div>'+content+'</div>'
    dialog.oncancel=e=>{e.preventDefault();if(!lock)dismiss(dialog)}
    if(!lock)on('close',()=>dismiss(dialog))
    if(!dialog.open)dialog.showModal()
    appear(dialog,wasOpen)
}
function fail(err){
    busy=false
    popup('Something went wrong', '<p>'+escape(err.message||err)+'</p><button id="ok" class="soft">Close</button>')
    on('ok',()=>dialog.close())
}
async function api(route,body={},file){
    const res=await fetch('/'+route,{method:'POST',headers:{'X-Vega':'1'},body:file||JSON.stringify(body)})
    const result=await res.json()
    if(!res.ok)throw Error(result.error||'Server error')
    return result
}
async function task(route,body,label,file){
    busy=true;pause();windowCommand('busy')
    const recorder=route==='record'||route==='resume'
    const stopOnExit=()=>fetch('/stop',{method:'POST',headers:{'X-Vega':'1'},keepalive:true}).catch(()=>{})
    if(route==='record'||route==='resume')window.addEventListener('pagehide',stopOnExit)
    popup(label,'<div class="taskMeter pending" id="taskMeter" role="progressbar" aria-label="Progress" aria-valuemin="0" aria-valuemax="100"><span aria-hidden="true"></span></div><div class="line taskStatus"><p id="progress" role="status">Starting…</p><b id="jobPercent"></b></div><div class="row taskActions"><button hidden id="cancelJob" class="soft">Cancel</button><button id="pauseRec" class="soft">Pause • F10</button><button id="stop" class="soft">Stop • F8</button></div>',true)
    if(recorder&&native){
        document.documentElement.classList.add('mini')
        dialog.className='miniBar'
        dialog.onmousedown=e=>{if(!e.button&&!e.target.closest('button'))windowCommand('drag')}
        windowCommand('mini')
    }
    $('stop').style.display=$('pauseRec').style.display='none'
    const begun=performance.now()
    const setMeter=value=>{
        const el=$('taskMeter')
        if(!el)return
        const valid=Number.isFinite(value)
        el.classList.toggle('pending',!valid)
        if(valid){el.style.setProperty('--fraction',clamp(value,0,1));el.setAttribute('aria-valuenow',Math.floor(value*100))}
        else el.removeAttribute('aria-valuenow')
        text('jobPercent',valid?Math.min(100,Math.floor(value*100))+'%':time((performance.now()-begun)/1000,false))
    }
    if(!recorder)dialog.className='taskDialog'
    let paused=false
    on('pauseRec',()=>api(paused?'resume':'pause').catch(fail))
    on('stop',()=>api('stop'))
    try{
        let {job}=route==='resume'?body:await api(route,body,file)
        while(true){
            await sleep(recorder?350:230)
            const s=await api('status',{job})
            if(s.error)throw Error(s.error)
            if(s.done)return s.value
            $('cancelJob').hidden=!s.cancellable
            on('cancelJob',()=>{api('cancel',{job}).catch(fail);$('cancelJob').disabled=true})
            dialog.querySelector('h2').textContent=s.title
            setMeter(s.progress>0?s.progress:null)
            paused=!!s.paused
            text('progress',s.started?time((s.elapsed||0)+(Date.now()-s.started)/1000)+'   ·   F9 — mark highlight':paused?time(s.elapsed)+'  ·  Restore a minimized window before resuming.':s.detail||(route.startsWith('upload')?'Reading the recording on this PC…':route==='export'?'Encoding video…':'Working…'))
            text('pauseRec',paused?'Resume':'Pause • F10')
            text('stop',paused?'Finish':'Stop • F8')
            $('stop').style.display=$('pauseRec').style.display=s.started||paused?'flex':'none'
        }
    }finally{
        if(recorder&&native){
            windowCommand('restore');dialog.onmousedown=null
            document.documentElement.classList.remove('mini')
        }
        window.removeEventListener('pagehide',stopOnExit);busy=false;windowCommand('ready');dialog.close()
    }
}
const time=(s,decimal=true)=>{
    let n=Math.max(0,Math.floor((s||0)*10))
    return String(Math.floor(n/600)).padStart(2,'0')+':'+String(Math.floor(n/10)%60).padStart(2,'0')+(decimal?'.'+n%10:'')
}
const duration=()=>editDuration(o)
let tailAt=null,reverseFrame=0,blade=false,magnet=true,clipboard=null
const range=(k,name,min,max,step=1,unit='')=>`<label class="slider"><div class="line">${name}<span id="val-${k}">${o[k]??(k==='clickVolume'?30:14)}${unit}</span></div><input type="range" min="${min}" max="${max}" step="${step}" data-range="${k}" data-unit="${unit}" value="${o[k]??(k==='clickVolume'?30:14)}"></label>`
const toggle=(id,title,value)=>`<label class="check">${title}<input type="checkbox" id="${id}" ${value?'checked':''}></label>`
const button=(id,label,i,cls='soft')=>`<button id="${id}" class="${cls}">${icon(i)}${label}</button>`
const title=(name,i)=>'<h2>'+icon(i)+name+'</h2>'
const select=(id,name,entries,v)=>'<label class="line">'+name+'<select id="'+id+'">'+entries.map(([k,t])=>'<option value="'+k+'" '+(k==v?'selected':'')+'>'+t+'</option>').join('')+'</select></label>'
const tabs=[['auto','Edit','wand-sparkles'],['media','Media','folder-open'],['cursor','Motion','mouse-pointer-2'],['style','Canvas','palette'],['sound','Audio','audio-lines'],['blender','Blender','box'],['settings','Settings','settings-2']]
tabs.splice(1,0,['shorts','Shorts','clapperboard'])
const modes=[['auto','Auto','sparkles','Vega picks an editing style based on motion, audio and clicks.'],['game','Gaming','gamepad-2','Keep action highlights and F9 markers without zooming.'],['lesson','Tutorial','monitor-play','Keep each step, trim idle time and zoom in on clicks.'],['talk','Talking head','mic','Shorten quiet sections using audio levels.'],['short','Shorts','smartphone','Cut highlights into a vertical video with a center crop.'],['long','Long video','list-video','Keep the full story, trim idle time and mark changes of topic.'],['journal','Journal','newspaper','An editorial cut with a cold open, highlighted quotes, source images and a round presenter.'],['raw','Original','film','Keep the entire video in its original aspect ratio.']]
const profiles=createProfiles({$,api,button,icon,esc:escape,popup,toggle,select,notify,context:()=>activeView()||{},modeList:modes,fail,time,pause,review:data=>reviews.open(data),
    onSelect:p=>{
        prefs.profile=p.mode||'auto';prefs.shareProfile=false
        if(p.mode==='short')prefs.template=p.examples.find(e=>e.template)?.template||'story'
        remember();inspector()
    }
})
const activeView=()=>!document.body.classList.contains('atHome')&&m&&o?{m,o,position}:null
const watchOptions={model:prefs.reviewModel||'gpt-6.3-astra',effort:prefs.reviewEffort||'default'}
const watcher=modelPicker({prefs:watchOptions,remember:()=>{prefs.reviewModel=watchOptions.model;prefs.reviewEffort=watchOptions.effort;remember()},api,esc:escape,icon})
const reviews=retentionTools({$,on,watcher,runAnalysis,prefs,profiles,popup,task,esc:escape,button,picker,select,toggle,icon,pause,seek,time,notify,snapshot,fail,change,
    context:()=>activeView()?{...activeView(),assets,video}:null})
const stock=assetLibrary({$,icon,esc:escape,popup,fail,notify,pause,frame:()=>activeView()&&video.readyState>=2?video:null,context:activeView,
    apply:item=>attach(item),saveAsset:async item=>{
        const r=await task('asset-save',{key:item.id},'Saving '+item.name)
        popup('Asset saved','<p>'+escape(r.file)+'</p>'+button('assetFolder','Open folder','folder-open'))
        on('assetFolder',folder)
    }
})
const speech=speechStudio({$,task,popup,esc:escape,button,on,select,toggle,pause,notify,time,snapshot,fail,
    context:activeView,effort:()=>prefs.effort||'default',folder:()=>folder(),captions:()=>work.open('text'),exported:()=>profiles.afterExport(),
    accept:result=>{
        position=0;panel='auto';comment='';prefs.profile='talk';remember()
        if(!o.importedWords&&!m.words?.length)m.words=result.words
        change(result.edit)
    }})
const chatOptions={model:'gpt-6.3-astra',effort:prefs.chatEffort||prefs.effort||'default'}
const chatPicker=modelPicker({prefs:chatOptions,remember:()=>{prefs.chatEffort=chatOptions.effort;remember()},api,esc:escape,icon,effortOnly:true})
const astra=astraChat({$,api,task,attachOverlay,popup,esc:escape,button,icon,on,select,toggle,pause,play,seek,time,snapshot,change,notify,save,
    chatPicker,prefs,remember,
    speechEdit:settings=>speech.open(settings),
    analyze:runAnalysis,context:()=>activeView()?{...activeView(),video,assets,playing}:null,
    effort:()=>chatPicker.body().effort,newProject:openProject,undo:()=>historyStep(undo,redo)})
on('openChat',()=>astra.open(false))
const home=projects({$,api,fromScratch:()=>astra.open(true),icon,button,popup,esc:escape,notify,fail,prefs,remember,modes,stock,open:load,pick,pause:()=>{pause();buffer.release()},current:()=>m,configure:quickConfig,
    release:async id=>{
        if(m?.id!==id)return
        pause();overlays.dispose();buffer.release();video.removeAttribute('src');video.load()
        assets.images.clear();assets.cards=null;m=null;o=null;undo=[];redo=[]
    },
    modeText:()=>(prefs.auto?modes.find(r=>r[0]===prefs.profile)?.[1]||'Auto':'Original')+' · '+(prefs.ai&&prefs.auto?'Codex':'Local')+(prefs.export?' · Auto export':'')})
async function snapshot(){
    const id=m.id
    const edit=o.importedWords||!m.words?.length?o:{...o,importedWords:m.words}
    const result=await api('snapshot',{id,edit})
    if(m.id===id)versions=result.versions
    return result
}
async function audioEdit(index,beat=false){
    const before=o
    pause()
    try{
        const result=await task('chat',{id:m.id,edit:o,audioIndex:index,localAudio:true,lang:prefs.language||'auto',
            message:beat?'Beat sync':'Pop-up captions'},beat?'Finding beats':'Transcribing audio')
        if(o!==before)throw Error('The project changed. Try again.')
        await snapshot()
        change(result.edit)
        if(Number.isFinite(result.position))seek(result.position+.03)
        notify(result.reply)
        return true
    }catch(e){fail(e);return false}
}
const work=workshop({$,change,seek,pause,play,button,api,time,esc:escape,select,toggle,icon,popup,on,fail,snapshot,stock,audioEdit,
    folder:()=>folder(),freshScene,withScene,analyze:runAnalysis,
    context:()=>({m,o,versions,position,video,assets,playing})})
const layers=layerStudio({$,on,icon,button,select,esc:escape,context:activeView,paint,pause,seek,change,time,notify,
    assets,get video(){return video},makeEffect:()=>astra.open(false,[],{draft:'Create a reusable effect that '}),addEffect,
    editable:()=>!playing&&!reverseFrame&&panel==='media'&&!dialog.open,clickable:()=>!playing&&!reverseFrame&&zoom<0&&!!activeView(),
    inspect:()=>{tracks.clear();panel='media';zoom=-1;inspector();timeline();paint()},
    details:i=>work.open('scenes',i),photos:()=>work.open('sources')})
const tracks=audioTracks({$,on,icon,button,esc:escape,toggle,time,context:activeView,notify,change,seek,pause,stock,locate,audioEdit,
    inspect:()=>{layers.clear();zoom=-1;panel='sound';inspector();timeline();paint();$('panel').scrollTop=0},
    snapping:()=>magnet,listen:next=>{if(playing){mixer.configure(m,next);mixer.sync(position,true)}},
    split,copy:()=>copySelection(),duplicate:()=>copySelection('duplicate')})
const focusTool=zoomPointPicker({$,icon,context:()=>activeView()?{m,o,position,panel,zoom,playing}:null,apply:putZoom,begin:pickZoom})
on('addAudio',()=>$('audioPick').click())
on('addTitle',()=>layers.newTitle())
on('addPhotos',()=>$('photoPick').click())
on('workScenes',()=>work.open('scenes'))
on('workText',()=>work.open('text'))
const scripts=writing({$,api,task,popup,button,esc:escape,select,toggle,picker,on,profiles,notify,folder:()=>folder(),context:activeView,pause,icon,
    use:(request,d)=>{
        prefs.request=request
        prefs.profile=d.format==='short'?'short':d.style==='journal'?'journal':'long'
        if(prefs.profile==='short')prefs.template='story'
        remember()
        if(activeView()){panel='auto';inspector()}else home.refresh()
    }})
on('ideas',scripts.open)
const setup=firstRun({$,icon,esc:escape,api,prefs,remember,modes,glass,toggle,select,pause,
    done:(saved,initial)=>{
        if(activeView()){inspector();timeline();paint()}
        else home.refresh()
        if(saved&&!initial)notify('Setup saved')
        const focus=activeView()?$('tab-settings'):$('loadVideo')||$('quickPrefs')
        focus?.focus({preventScroll:true})
    }})
const launchSetup=()=>{if(dialog.open)dialog.close();setup.open()}
function quickConfig(){
    popup('Edit defaults',select('afterImport','Video type',modes.map(([id,name])=>[id,name]),prefs.profile)+
        (prefs.profile==='short'?select('nextTemplate','Shorts style',[['','No template'],...templates.map(p=>[p.id,p.name])],prefs.template):'')+
        '<div class="segment">'+button('useLocal','Local','cpu',prefs.ai?'':'active')+button('useCodex','Codex','bot',prefs.ai?'active':'')+'</div>'+
        (prefs.ai?picker.html()+'<textarea id="autoBrief" rows="2" placeholder="Editing instructions">'+escape(prefs.request)+'</textarea>'+toggle('incFiles','Include 12 frames',prefs.frames)+toggle('incSpeech','Include transcript',prefs.sendSpeech)+toggle('incProfile','Include creator brief',prefs.shareProfile)+'<small>'+shareNotice()+'</small>':'')+
        toggle('autoImport','Auto edit on import',prefs.auto)+toggle('exportImport','Auto export MP4',prefs.export)+
        (prefs.nextAssets?.length?button('clearAssets','Clear queued assets ('+prefs.nextAssets.length+')','x'):'')+glass.settings(toggle,select)+button('setupAgain','Run setup again','sparkles')+button('doneDefaults','Done','check','primary'))
    on('setupAgain',launchSetup)
    glass.bind()
    const updated=()=>{remember();home.refresh()}
    $('afterImport').onchange=()=>{prefs.profile=$('afterImport').value;prefs.auto=prefs.profile!=='raw';if(prefs.profile==='short')prefs.template??='story';updated();quickConfig()}
    if($('nextTemplate'))$('nextTemplate').onchange=()=>{prefs.template=$('nextTemplate').value;updated()}
    for(const id of ['useLocal','useCodex'])on(id,()=>{prefs.ai=id==='useCodex';updated();quickConfig()})
    for(const [id,k] of [['incFiles','frames'],['incSpeech','sendSpeech'],['incProfile','shareProfile'],['autoImport','auto'],['exportImport','export']])if($(id))$(id).onchange=()=>{prefs[k]=$(id).checked;updated();if(prefs.ai)quickConfig()}
    if($('clearAssets'))on('clearAssets',()=>{prefs.nextAssets=[];updated();quickConfig()})
    if(prefs.ai){picker.mount(dialog,updated);$('autoBrief').oninput=()=>{prefs.request=$('autoBrief').value;remember()}}
    on('doneDefaults',()=>dismiss(dialog))
}
function freshScene(opt,kind,at,text=''){
    const t=locate(opt.cuts,Math.min(Math.max(0,at),Math.max(0,lengthOf(opt.cuts)-.3)))
    const clip=opt.cuts.find(([a,b])=>t>=a&&t<b)||opt.cuts.at(-1)
    const start=clamp(t,clip[0],Math.max(clip[0],clip[1]-.45))
    return {start,end:Math.min(clip[1],start+(kind==='chapter'?1.7:kind==='title'?2.2:3.25)),kind,text,x:.5,y:.5}
}
function withScene(opt,scene){
    const scenes=(opt.scenes||[]).filter(s=>s.end<=scene.start||s.start>=scene.end)
    scenes.push(scene);scenes.sort((a,b)=>a.start-b.start)
    return {...opt,scenes}
}
function applyAsset(opt,item,at,copy=''){
    if(item.type==='background')return {...opt,wallpaper:item.id,pad:opt.pad||8,radius:opt.radius||20}
    if(item.type==='music'){
        if(audioItems(opt).length>=64){notify('This project already has 64 audio clips.');return opt}
        return withAudio(opt,[...audioItems(opt),newAudio(item,at,m.sound?24:70)])
    }
    if(item.type==='sound'){
        const t=locate(opt.cuts,Math.max(0,Math.min(at,lengthOf(opt.cuts)-.05)))
        return {...opt,sounds:[...(opt.sounds||[]),{id:item.id,start:t,volume:52}]}
    }
    return withScene(opt,freshScene(opt,item.id,at,copy))
}
function attach(item,copy){
    const view=activeView()
    if(item.type==='motion'&&!['focus','detail'].includes(item.id)&&copy===undefined){
        popup(item.name,'<label class="shortField">Text<input type="text" id="insertText" maxlength="130" placeholder="Your own words"></label>'+button('useText',view?'Add to edit':'Use on next import','plus','primary'))
        $('insertText').focus()
        on('useText',()=>{const value=$('insertText').value.trim();if(value){dialog.close();attach(item,value)}})
        return
    }
    if(!view){
        let list=prefs.nextAssets||[]
        if(item.type!=='sound')list=list.filter(a=>findAsset(a.id)?.type!==item.type)
        if(list.length>=12)return notify('Clear queued assets in Edit defaults first.')
        prefs.nextAssets=[...list,{id:item.id,copy}];remember();notify(item.name+' · Queued for the next recording or import')
        return
    }
    if(dialog.open)dialog.close()
    const next=applyAsset(o,item,position,copy)
    if(item.type==='sound'||item.type==='music')panel='sound'
    if(item.type==='background')panel='style'
    if(next===o)return
    change(next)
    if(item.type==='music')tracks.select(audioItems(o).length-1,'music',true)
    if(item.type==='sound')tracks.select(o.sounds.length-1,'sound',true)
    notify(item.name+' added · Ctrl+Z to undo')
}
function queuedAssets(opt){
    if(!prefs.nextAssets?.length)return opt
    for(const a of prefs.nextAssets){
        const item=findAsset(a.id)
        if(item)opt=applyAsset(opt,item,0,a.copy)
    }
    prefs.nextAssets=[];remember()
    return opt
}
function nav(){
    $('actionDock')?.remove()
    if(!$('tab-auto'))$('nav').innerHTML=tabs.map(([id,label,i])=>
        '<button id="tab-'+id+'" title="'+label+'" aria-label="'+label+'" aria-pressed="'+(id===panel)+'" class="'+(id===panel?'active':'')+'">'+icon(i)+'<span>'+label+'</span></button>').join('')
    for(const [id] of tabs){
        const n=$('tab-'+id)
        if(n){n.classList.toggle('active',id===panel);n.setAttribute('aria-pressed',String(id===panel))}
    }
    glass.tabs()
    elScroll()
    function elScroll(){if($('panel').dataset.mode!==panel)$('panel').scrollTop=0;$('panel').dataset.mode=panel}
    for(let [id] of tabs)if($('tab-'+id))on('tab-'+id,()=>{layers.clear();tracks.clear();panel=id;inspector();timeline();paint()})
}
const shorts=shortStudio({$,icon,button,toggle,on,time,esc:escape,popup,pause,snapshot,
    context:()=>activeView()?{...activeView(),assets,video}:null,
    preserve:keepInputs,profile:profiles.active,captions:popup=>work.open('text',undefined,popup===true),analyze:runAnalysis,fail,
    commit:(next,key)=>{
        position=0;comment=''
        prefs.profile='short';prefs.template=key;remember()
        change(next)
        notify((templateById(key)?.name||'No template')+' · '+time(duration())+' · Ctrl+Z to undo')
    }})
function drawSamples(){shorts.samples()}
function screenControls(){
    const studio=o.screenStyle==='studio'||(!o.screenStyle&&o.zooms.some(z=>z[5]==='auto'))
    const clean=o.screenStyle==='clean'
    return '<div class="col screenOptions">'+
        ((m.recorded||m.track.length)&&!m.blank?'<div class="segment" role="group" aria-label="Screen motion">'+
            button('cleanScreen','Clean','video',clean?'active':'')+button('screenDemo','Screen demo','monitor-play',studio?'active':'')+'</div>':'')+
        toggle('motionBlur','Motion blur',blurEnabled(o))+
        (clean?'<small>No click zooms, frame or cursor effects. Manual zooms stay.</small>':
            studio?'<small>'+cursorNote()+'</small>':'')+'</div>'
}
function bindScreenControls(){
    if($('motionBlur'))$('motionBlur').onchange=e=>change(withMotionBlur(o,e.target.checked),true)
    if(!$('cleanScreen'))return
    for(const id of ['screenDemo','cleanScreen'])$(id).setAttribute('aria-pressed',String($(id).classList.contains('active')))
    $('cleanScreen').title='Turn off screen effects and automatic click zooms. Keep manual zooms and the cursor.'
    on('cleanScreen',()=>{
        const next=cleanScreen(o,m)
        change(next)
        notify('Clean · Kept your cuts, manual zooms and layers. Ctrl+Z to undo.')
    })
    on('screenDemo',()=>applyScreen().catch(fail))
}
function motionInspector(el){
    const z=o.zooms[zoom],canAuto=z&&m.clicks.some(([t])=>t>=z[0]&&t<=z[1])
    const opts=(k,label,list)=>select(k,label,list,o[k])
    const point=(id,t,label)=>'<label class="shortField">'+label+' (s)<input type="number" id="'+id+'" min="0" max="'+m.duration+'" step=".05" value="'+(+t.toFixed(3))+'"></label>'
    el.innerHTML=title('Camera & cursor','mouse-pointer-2')+screenControls()+
        (z?'<div class="col block"><div class="line"><h3>Selected zoom</h3>'+toggle('activeZoom','Enabled',!z[6])+'</div>'+
            (m.clicks.length?'<div class="segment">'+button('autoTarget','Auto','mouse-pointer-click',z[5]==='auto'?'active':'')+button('manualTarget','Manual','crosshair',z[5]!=='auto'?'active':'')+'</div>':'')+
            button('setFocus','Set zoom point','crosshair','primary')+
            '<div class="line">Scale <span id="mag">'+Number(z[4].toFixed(2))+'×</span></div><input type="range" id="strength" min="1.05" max="3" step=".05" value="'+z[4]+'">'+
            '<small>'+(z[5]==='auto'?canAuto?'Follows recorded clicks. Pick a point to override.':'Choose a point to focus this zoom.':'Drag the dot to move the focus. Trim the zoom on the timeline.')+'</small>'+
            '<details class="zoomTiming"><summary>Timing <span>'+time(z[0])+' – '+time(z[1])+'</span></summary><div class="row">'+point('zoomFrom',z[0],'In')+point('zoomTo',z[1],'Out')+'</div></details>'+
            button('deleteZoom','Remove zoom','trash-2')+'</div>':'')+
        '<div class="col"><h3>Camera</h3>'+opts('zoomStyle','Movement',[['focused','Focused'],['smooth','Smooth']])+
        range('zoomSpeed','Camera speed',45,190,5,'%')+
        (m.clicks.length?range('zoomScale','Auto zoom',1.05,3,.05,'×')+toggle('follow','Follow pointer between clicks',o.follow)+button('rebuild','Rebuild from clicks','mouse-pointer-click'):'')+
        button('insert','Zoom to a point','zoom-in')+'<small>Press Z, then click a point in the video.</small></div>'+
        (blurEnabled(o)?'<hr><div class="col"><h3>Blur amount</h3>'+range('zoomBlur','Zoom',0,100,1,'%')+range('panBlur','Pan',0,100,1,'%')+
        (m.track.length&&!m.cursorEmbedded?range('blur','Cursor',0,100,1,'%'):'')+'</div>':'')+'<hr>'+
        (m.cursorEmbedded?'<p>The Windows cursor is part of this recording. Choose Smooth in the recording settings to edit it separately.</p>':m.track.length?'<div class="col"><div class="line"><h3>Cursor</h3>'+toggle('show','Visible',o.show)+'</div>'+
        opts('pointer','Shape',[['system','Adaptive'],['arrow','Dark arrow'],['light','Light arrow'],['touch','Touch']])+
        range('smooth','Smoothing',0,100,1,'%')+range('size','Size',60,220,5,'%')+
        toggle('tilt','Rotate with movement',o.tilt)+toggle('rings','Click highlights',o.rings)+
        (o.rings?opts('clickStyle','On click',[['pulse','Pulse'],['ring','Ring'],['press','Press only']]):'')+
        opts('idle','Hide when idle',[[0,'Never'],[.5,'0.5 s'],[1,'1 s'],[2,'2 s'],[3,'3 s']])+
        opts('tail','At the end',[['still','Hold still'],['loop','Loop to start'],['normal','As recorded']])+'</div>':
        '<p>This import has no cursor data. Use manual zooms here, or record with Vega to edit the pointer separately.</p>')
    bindScreenControls()
    for(const id of ['show','follow','tilt','rings'])if($(id))$(id).onchange=()=>{
        const next={...o,[id]:$(id).checked}
        if(id==='rings'&&next.rings&&next.clickStyle==='none')next.clickStyle='pulse'
        if(next[id]&&id!=='show'&&next.screenStyle==='clean')delete next.screenStyle
        change(next,true)
    }
    for(const id of ['pointer','idle','tail','clickStyle','zoomStyle'])if($(id))$(id).onchange=()=>change({...o,[id]:id==='idle'?+$(id).value:$(id).value},true)
    if($('rebuild'))on('rebuild',()=>change({...o,screenStyle:undefined,zooms:automaticZooms(m,o.zoomScale)}))
    on('insert',addZoom)
    if(!z)return
    function updateZoom(set){
        const next=structuredClone(o)
        const target=next.zooms[zoom]
        target[5]||='manual'
        set(target)
        if(!validZoomTimes(next,zoom)){
            inspector()
            return notify('Use a positive time range with no overlapping zooms')
        }
        change(next,true)
    }
    on('setFocus',()=>pickZoom(zoom))
    if($('autoTarget')){
        on('autoTarget',()=>updateZoom(a=>a[5]='auto'))
        on('manualTarget',()=>pickZoom(zoom))
    }
    $('activeZoom').onchange=()=>updateZoom(a=>a[6]=!$('activeZoom').checked)
    $('zoomFrom').onchange=()=>updateZoom(a=>a[0]=+$('zoomFrom').value)
    $('zoomTo').onchange=()=>updateZoom(a=>a[1]=+$('zoomTo').value)
    const old=z[4]
    $('strength').oninput=()=>{z[4]=+$('strength').value;text('mag',z[4]+'×');paint()}
    $('strength').onchange=()=>{z[4]=old;updateZoom(a=>a[4]=+$('strength').value)}
    on('deleteZoom',remove)
}
function validZoomTimes(opt,index){
    const [a,b]=opt.zooms[index]
    return a>=0&&b<=m.duration+.0001&&b-a>=.075&&!opt.zooms.some(([l,r],i)=>index!==i&&a<r-.00001&&b>l+.00001)
}
function shareNotice(){
    const extras=[prefs.frames?'12 frames':'',prefs.sendSpeech?'spoken text':'',prefs.shareProfile?'creator brief':'',prefs.shareSources&&prefs.profile==='journal'?'source notes':''].filter(Boolean)
    return ('Codex')+' receives your prompt, timing, levels, motion and clicks'+(extras.length?' plus '+extras.join(', '):'')+'. This applies to automatic edits too.'
}
function soundInspector(el){
    const voices=o.sounds||[]
    const visible=effectInventory(o).filter(c=>c.visible).length
    const list=voices.map((cue,index)=>{
        const included=o.cuts.some(([a,b])=>cue.start>=a&&cue.start<b)
        const at=clockAt(o.cuts,cue.start)
        return '<div class="effectLine"><button data-hit="'+index+'" '+(included?'':'disabled')+'>'+icon('audio-waveform')+'<span>'+escape(findAsset(cue.id)?.name||'Effect')+'<small>'+(included?time(at):'Outside edit')+'</small></span></button><input aria-label="Effect level" type="range" min="0" max="100" data-level="'+index+'" title="'+cue.volume+'%" value="'+cue.volume+'"><button data-removehit="'+index+'" aria-label="Remove effect">'+icon('x')+'</button></div>'
    }).join('')
    el.innerHTML='<hr><h3>Recording</h3>'+(m.sound?range('volume','Source level',0,100,1,'%')+toggle('level','Balance volume',!!o.level)+button('silent',o.volume?'Mute recording':'Unmute recording',o.volume?'volume-x':'volume-2'):'<small>This recording has no audio track.</small>')+
        '<hr><div class="line"><h3>Sound effects</h3>'+(visible?'<button id="clearSounds" class="soft" title="Remove visible effects and keep music and recorded audio">'+icon('trash-2')+'Remove all ('+visible+')</button>':'')+'</div>'+
        (m.clicks?.length?toggle('soundFx','Add a sound to clicks',o.soundFx)+(o.soundFx?range('clickVolume','Click level',0,100,1,'%'):''):'')+
        list+button('newSound','Add sound at '+time(position),'plus')+
        '<small>Effects stay with the source clip when you trim. Muting the player only affects playback.</small>'
    if(m.sound)on('silent',()=>change({...o,volume:o.volume?0:100},true))
    for(const id of ['duck','level','soundFx'])if($(id))$(id).onchange=()=>change({...o,[id]:$(id).checked},true)
    tracks.panel(el);on('newSound',()=>stock.open('sound'))
    if($('clearSounds'))on('clearSounds',()=>{
        const result=applySoundCommand(o,{scope:'visible'})
        if(!result.edit)return
        change(result.edit,true)
        notify('Removed '+visible+' sound effect'+(visible===1?'':'s')+'. Music kept. Ctrl+Z to undo.')
    })
    for(const b of el.querySelectorAll('[data-hit]'))b.onclick=()=>{pause();seek(clockAt(o.cuts,voices[+b.dataset.hit].start));play()}
    for(const b of el.querySelectorAll('[data-removehit]'))b.onclick=()=>change({...o,sounds:voices.filter((_,i)=>i!==+b.dataset.removehit)},true)
    for(const b of el.querySelectorAll('[data-level]')){
        b.oninput=()=>b.title=b.value+'%'
        b.onchange=()=>change({...o,sounds:voices.map((v,i)=>i===+b.dataset.level?{...v,volume:+b.value}:v)},true)
    }
}
function inspector(){
    if(!o)return
    const el=$('panel'),was=el.dataset.mode
    const prev=oldTiles(el)
    nav()
    if(panel==='shorts'){
        shorts.inspector(el)
        if(!m.blank&&(o.short||o.editMode==='short')){
            el.querySelector('.shortHead').insertAdjacentHTML('afterend',screenControls())
            bindScreenControls()
        }
    }
    if(panel==='auto'){
        el.innerHTML=title('Auto edit','wand-sparkles')+
        (m.sound&&!m.blank?'<div class="row voiceEntry">'+button('takeStudio',o.speech?'Review takes':'Speech edit','audio-lines')+
            (o.speech?button('speechPreview','Preview','play','primary'):'')+'</div>':'')+
        (!m.blank?screenControls():'')+
        '<hr><div class="col"><h3>Video type</h3><div class="tiles">'+modes.map(([id,t,i])=>button('mode-'+id,t,i,id===prefs.profile?'active':'' )).join('')+'</div><p>'+modes.find(x=>x[0]===prefs.profile)[3]+'</p></div><hr>'+
        '<div class="col"><h3>Editor</h3><div class="segment">'+button('local','Local','cpu',!prefs.ai?'active':'')+button('ai','Codex','bot',prefs.ai?'active':'')+'</div>'+
        (prefs.ai?picker.html()+'<textarea rows="3" id="request" placeholder="Describe the edit you want…">'+escape(prefs.request)+'</textarea>'+toggle('frames','Include 12 frames',prefs.frames)+toggle('sendSpeech','Include transcript',prefs.sendSpeech)+toggle('shareProfile','Include creator brief',prefs.shareProfile)+(prefs.profile==='journal'?toggle('shareSources','Include source notes',prefs.shareSources):'')+'<small>'+shareNotice()+'</small>':'')+'</div>'+
        '<div class="col">'+toggle('auto','Auto edit on import',prefs.auto)+toggle('autoexport','Auto export MP4',prefs.export)+'</div>'+
        button('apply',m.blank?'Open Astra':'Generate edit','sparkles','primary')+(comment?'<p>'+escape(comment)+'</p>':'')+
        '<button id="dropzone" class="dropbox">'+icon('cloud-upload')+'Drop video, audio or photos<small>Browse files</small></button>'
        bindScreenControls()
        if($('takeStudio'))on('takeStudio',()=>speech.open())
        if($('speechPreview'))on('speechPreview',()=>speech.preview().catch(fail))
        for(let [id] of modes)on('mode-'+id,()=>{
            if(id==='short')panel='shorts'
            else{prefs.profile=id;remember()}
            inspector()
        })
        if(prefs.profile==='short'){
            const p=templateById(prefs.template)
            const note=el.querySelector('.tiles+p')
            note.textContent=p?p.name+' · '+p.note:'Basic vertical highlights'
            note.insertAdjacentHTML('afterend',button('browseTemplates','Choose template','clapperboard'))
            on('browseTemplates',()=>{panel='shorts';inspector()})
        }
        for(let id of ['local','ai'])on(id,()=>{prefs.ai=id==='ai';remember();inspector()})
        if(prefs.ai){
            picker.mount(el,()=>inspector())
            $('request').oninput=()=>{prefs.request=$('request').value;remember()}
            for(const id of ['shareProfile','frames','shareSources','sendSpeech'])if($(id))$(id).onchange=()=>{prefs[id]=$(id).checked;remember();inspector()}
        }
        $('auto').onchange=()=>{prefs.auto=$('auto').checked;remember()}
        $('autoexport').onchange=()=>{prefs.export=$('autoexport').checked;remember()}
        const footer=document.createElement('div')
        footer.id='actionDock'
        footer.innerHTML=button('assess','Review video','scan-eye','soft')
        footer.querySelector('#assess').onclick=()=>reviews.video()
        footer.append($('apply'))
        el.after(footer)
        on('apply',()=>apply().catch(fail))
        on('dropzone',pick)
    }
    if(panel==='cursor')motionInspector(el)
    if(panel==='style'){
        el.innerHTML=title('Appearance','palette')+'<hr>'+select('ratio','Aspect ratio',[['source','Original'],['wide','16:9'],['portrait','9:16'],['square','1:1']],o.ratio)+select('fit','Scaling',[['contain','Fit'],['cover','Fill']],o.fit)+range('pad','Padding',0,25,1,'%')+range('radius','Corner radius',0,60)+range('shadow','Shadow',0,85)+'<hr><h3>Background</h3><div class="swatches" aria-label="Solid and gradient backgrounds">'+colors.map((c,i)=>'<button aria-label="Background '+(i+1)+'" class="'+(o.bg===i&&!o.wallpaper?'active':'')+'" id="color'+i+'" style="background:linear-gradient(125deg,'+c[0]+','+c.at(-1)+')"></button>').join('')+'</div>'+button('moreBg',o.wallpaper?'Background · '+escape(findAsset(o.wallpaper)?.name):'Animated backgrounds','gallery-horizontal')+'<hr><h3>Caption</h3><input type="text" id="caption" maxlength="120" placeholder="Overlay text" value="'+escape(o.title)+'">'
        for(let id of ['ratio','fit'])$(id).onchange=()=>change({...o,[id]:$(id).value})
        colors.forEach((_,i)=>on('color'+i,()=>change({...o,bg:i,wallpaper:null,pad:o.pad||8})))
        on('moreBg',()=>stock.open('background'))
        $('caption').onchange=()=>change({...o,title:$('caption').value})
    }
    if(panel==='sound')soundInspector(el)
    if(panel==='blender'){
        el.innerHTML=title('Blender 3D','box')+'<p>Play the first six seconds of your edit on a 3D display. Adjust the lighting, camera and motion in Blender.</p><hr>'+select('scene','Scene',[['orbit','Orbit'],['stack','Layers'],['studio','Studio']],'orbit')+toggle('animate','Render animation to MP4',false)+'<small>Rendering can take a long time. Leave this off to preview the first frame and save an editable scene.</small>'+button('make','Create scene','box','primary')+button('out','Open exports','folder-open')
        on('out',folder)
        on('make',async()=>{
            try{
                const result=await task('blender',{id:m.id,edit:o,style:$('scene').value,animate:$('animate').checked},'Starting Blender')
                popup('Scene ready','<img src="/preview/'+result.key+'"><p>'+escape(result.file)+'</p>'+button('open3','Open in Blender','box','primary')+button('out','Open folder','folder-open'))
                on('open3',()=>api('blender-open',{key:result.key}));on('out',folder)
            }catch(e){fail(e)}
        })
    }
    if(panel==='media')layers.inspector(el)
    if(panel==='settings'){
        el.innerHTML=title('Settings','settings-2')+glass.settings(toggle,select)+'<h3>Local analysis</h3>'+toggle('speechLocal','Transcribe speech',prefs.transcribe)+toggle('faceLocal','Frame the speaker',prefs.faceCrop)+select('language','Speech',[['auto','From profile'],['en','English'],['ru','Russian'],['uk','Ukrainian'],['es','Spanish'],['de','German'],['fr','French'],['pt','Portuguese']],prefs.language)+'<small>Spoken videos, Journal and Shorts use local analysis. No face identities are stored.</small><hr><h3>Export defaults</h3>'+outputOptions()+button('out','Open exports','folder-open')+'<hr><h3>Keyboard shortcuts</h3><p>Space — play or pause<br>← / → — step one frame<br>S — split<br>T — add text<br>Ctrl + V — paste a photo<br>Delete — remove clip or layer<br>Ctrl + Z — undo<br>F8 — stop recording<br>F9 — mark highlight</p>'
        glass.bind()
        el.querySelector('h2').insertAdjacentHTML('afterend',button('settingsSetup','Run setup again','sparkles'))
        on('settingsSetup',launchSetup)
        $('speechLocal').onchange=()=>{prefs.transcribe=$('speechLocal').checked;remember()}
        $('faceLocal').onchange=()=>{prefs.faceCrop=$('faceLocal').checked;remember()}
        $('language').onchange=()=>{prefs.language=$('language').value;remember()}
        outputBindings();on('out',folder)
    }
    refreshPanel(el,prev,was&&was!==panel?tabs.findIndex(t=>t[0]===panel)-tabs.findIndex(t=>t[0]===was):0)
    el.querySelectorAll('[data-range]').forEach(input=>{
        const k=input.dataset.range,previous=structuredClone(o)
        input.oninput=()=>{
            o[k]=+input.value
            if(k==='zoomScale')for(let z of o.zooms)if(z[5]==='auto')z[4]=o[k]
            text('val-'+k,input.value+input.dataset.unit);paint()}
        input.onchange=()=>{const next=o;o=previous;change(next,true)}
    })
}
function syncAssets(){
    if(!m||!o)return
    mixer.configure(m,o)
    overlays.configure(m,o)
    for(const ref of o.sources||[]){
        if(assets.images.has(ref.id))continue
        const img=new Image();assets.images.set(ref.id,img);img.onload=()=>{paint();drawSamples()}
        img.src='/file/'+m.id+'/'+sourceFile(ref)
    }
}
function paint(){
    if(!o||video.readyState<2||document.body.classList.contains('atHome'))return
    const draft=layers.preview()
    if(o.effects?.length)overlays.sync(video.currentTime,playing&&!video.seeking&&!video.paused,video.playbackRate)
    const black=position>=lengthOf(o.cuts)&&duration()>lengthOf(o.cuts)
    const nativeFrame=(!black&&!draft&&!m.blank&&!o.speech?.graphics?.length&&!o.effects?.length&&!o.layers?.length&&!o.short&&!o.wallpaper&&!o.pad&&!o.radius&&!o.title&&!o.captions&&!o.scenes?.length&&!o.zooms.length&&(!o.show||!m.track.length)&&!o.webcam&&
        (o.ratio==='source'||o.ratio==='wide'&&Math.abs(m.w/m.h-16/9)<.001))
    if(direct!==nativeFrame||video.hidden===nativeFrame){
        direct=nativeFrame;video.hidden=!direct;canvas.hidden=direct
    }
    if(direct){focusTool.marker();work.update();return}
    const [w,h]=dimensions(m,o,playing?adaptiveQuality:900)
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    if(black){ctx.fillStyle='#000';ctx.fillRect(0,0,w,h)}
    else draw(ctx,video,m,draft||o,video.currentTime,assets)
    lastPreview=video.currentTime
    if(!playing){focusTool.marker();layers.redraw()}
    work.update()
}
let lastClock=-1
function indicator(){
    const stamp=Math.floor(position*10)
    if(stamp!==lastClock){lastClock=stamp;text('now',time(position))}
    const x=position/Math.max(.001,duration())*tracksWidth
    $('head').style.transform='translate3d('+x+'px,0,0)'
    return x
}
function timeline(){
    if(!o||document.body.classList.contains('atHome'))return
    const pct=+$('scale').value*100+'%'
    if($('tracks').style.width!==pct)$('tracks').style.width=pct
    const w=tracksWidth=$('tracks').clientWidth,d=duration()
    viewportWidth=$('scroll').clientWidth
    trackScroll=$('scroll').scrollLeft
    if(!w||!d)return
    text('duration',time(d))
    const included=lengthOf(o.cuts),ratio=included/d
    $('videoSpan').style.width=ratio*100+'%'
    layers.timeline()
    tracks.timeline(w,d)
    indicator()
    const setup=(id,h)=>{
        const c=$(id),scale=Math.min(2,16320/w)
        const px=Math.ceil(w*scale)
        if(c.width!==px||c.height!==h*2){c.width=px;c.height=h*2}
        const g=c.getContext('2d');g.setTransform(px/w,0,0,2,0,0);g.clearRect(0,0,w,h);return g
    }
    let g=setup('ruler',29)
    g.fillStyle='#83808d';g.font='10.5px Inter'
    const step=[.1,.2,.5,1,2,5,10,15,30,60,120,300,600,1200,1800,3600].find(k=>k*w/d>=62)||7200
    for(let i=0;i*step<=d;i++){
        let x=i*step*w/d
        if(x<w-36)g.fillText(time(i*step,step<1),x||8,18)
        for(let j=1;j<5;j++){let xx=x+j*step*w/d/5;if(xx>x+38)g.fillRect(xx,14,1,3)}
    }
    for(const s of o.scenes||[]){
        const x=clockAt(o.cuts,s.start)/d*w,r=clockAt(o.cuts,s.end)/d*w
        g.fillStyle='#875cf6';if(r>x)g.fillRect(x,25,Math.max(1,r-x-1),3)
    }
    for(const c of o.chapters||[])if(o.cuts.some(([a,b])=>c.start>=a&&c.start<b)){
        const x=clockAt(o.cuts,c.start)/d*w
        g.fillStyle='#139365';g.beginPath();g.moveTo(x-4,1);g.lineTo(x+4,1);g.lineTo(x,7);g.fill()
    }
    $('clips').innerHTML=o.cuts.map(([a,b],i)=>'<div data-clip="'+i+'" class="clip '+(selection===i&&zoom<0&&!layers.selected()&&!tracks.selected()?'chosen':'')+'" style="width:'+((b-a)/included*100)+'%"><canvas></canvas><span data-edge="start"></span><span data-edge="end"></span></div>').join('')
    if(thumb.naturalWidth)document.querySelectorAll('.clip canvas').forEach((c,i)=>{
        const [a,b]=o.cuts[i]
        const width=Math.max(1,Math.round((b-a)/d*w))
        c.width=Math.min(16320,width*2);c.height=104
        const cover=c.getContext('2d');cover.scale(c.width/(width*2),1)
        for(let x=0;x<width;x+=92){
            const idx=Math.floor((a+(b-a)*x/width)/m.duration*18)
            cover.drawImage(thumb,idx*160,0,160,90,x*2,0,184,104)
        }
    })
    g=setup('wave',34);g.scale(1/ratio,1);g.fillStyle='#6397dd'
    const peak=m.audio.reduce((n,v)=>Math.max(n,v),.001)
    for(let x=1;x<w*ratio;x+=3){
        const idx=Math.floor(locate(o.cuts,d*x/w)*4)
        let h=1+(m.audio[idx]||0)/peak*29
        g.fillRect(x,17-h/2,1.6,h)
    }
    $('wave').hidden=!m.sound||peak<=.001
    const sourceIcon=$('trackIcons').querySelector('.sourceIcon')
    if(sourceIcon)sourceIcon.hidden=$('wave').hidden
    $('zooms').innerHTML=o.zooms.map(([a,b,x,y,z],i)=>{
        let l=clockAt(o.cuts,a),r=clockAt(o.cuts,b),zData=o.zooms[i]
        if(r-l<.05)return ''
        return '<button data-zoom="'+i+'" title="Drag to move or resize • Right-click to disable" class="'+(zoom===i?'chosen ':'')+(zData[6]?'inactive':'')+'" style="left:'+(l/included*100)+'%;width:'+((r-l)/included*100)+'%"><span data-edge="start"></span>'+icon(zData[5]==='auto'?'mouse-pointer-click':'zoom-in')+Number(z.toFixed(2))+'×<span data-edge="end"></span></button>'
    }).join('')
    $('undo').disabled=!undo.length;$('redo').disabled=!redo.length
    $('undoTrack').disabled=!undo.length;$('redoTrack').disabled=!redo.length
    $('remove').disabled=!tracks.selected()&&!layers.selected()&&zoom<0&&o.cuts.length<=1
}
function pause(){
    cancelAnimationFrame(reverseFrame);reverseFrame=0;tailAt=null
    const wasPlaying=playing
    playing=false;cancelAnimationFrame(tickFrame);tickFrame=0
    mixer.stop();overlays.stop();video.pause()
    if(wasPlaying){$('play').innerHTML=icon('play');popGlyph($('play').firstElementChild);paint()}
}
function seek(t){
    const fromTail=position>=lengthOf(o.cuts)
    position=clamp(t,0,duration())
    let source=locate(o.cuts,position)
    part=o.cuts.findIndex(([a,b])=>source>=a&&source<b)
    if(part<0)part=o.cuts.length-1
    if(playing)mixer.stop()
    overlays.stop()
    const at=clamp(source,0,Math.max(0,m.duration-.01))
    if(Math.abs(video.currentTime-at)>.0001)video.currentTime=at
    if(playing)buffer.prepare(video,o.cuts,part)
    tailAt=null
    if(position>=lengthOf(o.cuts)&&duration()>lengthOf(o.cuts)){
        video.pause();paint()
        if(playing)tailAt=performance.now()
    }else if(fromTail&&playing)video.play().catch(()=>pause())
    indicator()
}
function play(){
    cancelAnimationFrame(reverseFrame);reverseFrame=0
    if(playing){pause();return}
    if(position>=duration()-.03)seek(0)
    lastPreview=-1;qualityWindow=performance.now();previewFrames=0
    playing=true;focusTool.close();focusTool.marker();layers.redraw();$('play').innerHTML=icon('pause');popGlyph($('play').firstElementChild)
    mixer.sync(position,true)
    tickFrame=requestAnimationFrame(tick)
    if(position>=lengthOf(o.cuts)&&duration()>lengthOf(o.cuts)){tailAt=performance.now();paint()}
    else{
        video.play().catch(()=>pause())
        buffer.prepare(video,o.cuts,part)
    }
}
function finishFilm(){
    position=lengthOf(o.cuts)
    if(duration()<=position){pause();indicator();return}
    video.pause();tailAt=performance.now();paint()
}
function tick(){
    if(playing&&tailAt!=null){
        const now=performance.now()
        position=Math.min(duration(),position+(now-tailAt)*video.playbackRate/1000)
        tailAt=now
        if(position>=duration())pause()
        else mixer.sync(position)
        const x=indicator()
        if(viewportWidth&&x>trackScroll+viewportWidth)$('scroll').scrollLeft=x
        tickFrame=playing?requestAnimationFrame(tick):0
        return
    }
    if(playing&&!video.seeking&&video.readyState>=2){
        if(video.currentTime>=o.cuts[part][1]-.006){
            if(part===o.cuts.length-1)finishFilm()
            else{
                video=buffer.advance(video,o.cuts,part,pause)
                part++
                position=clockAt(o.cuts,Math.max(video.currentTime,o.cuts[part][0]))
                buffer.prepare(video,o.cuts,part)
            }
        }else position=clockAt(o.cuts,video.currentTime)
        if(playing&&!video.seeking)mixer.sync(position)
        if(!direct&&!video.seeking&&Math.abs(video.currentTime-lastPreview)>=.75/Math.min(m.fps||30,60)){
            paint()
            previewFrames++
            const delta=performance.now()-qualityWindow
            if(delta>1550){
                if(previewFrames*1000/delta<Math.min(38,m.fps*.73)&&adaptiveQuality>480)adaptiveQuality=Math.max(480,adaptiveQuality-160)
                qualityWindow=performance.now();previewFrames=0
            }
        }else if(direct)work.update()
        const x=indicator()
        if(viewportWidth&&(x<trackScroll-.5||x>trackScroll+viewportWidth))$('scroll').scrollLeft=x
    }
    tickFrame=playing?requestAnimationFrame(tick):0
}
function save(){
    const data={id:m.id,edit:o}
    return api('save',data).catch(e=>notify(e.message))
}
function refresh(keep=false){
    pause();syncAssets();if(!keep||selection>=o.cuts.length||zoom>=o.zooms.length){selection=0;zoom=-1}
    seek(position);paint();timeline();inspector();save()
}
function commitEdit(next){
    focusTool.close()
    layers.clear();tracks.clear()
    undo.push(structuredClone(o));if(undo.length>50)undo.shift()
    redo=[];o=syncVoice(next)
}
function change(next,keep=false){
    commitEdit(next)
    refresh(keep)
}
function historyStep(a,b){
    if(!a.length)return
    layers.clear()
    tracks.clear();b.push(o);o=a.pop();comment='';refresh()
}
function remove(){
    if(tracks.selected())return tracks.remove()
    if(layers.selected())return layers.remove()
    const next=structuredClone(o)
    if(zoom>=0)next.zooms.splice(zoom,1)
    else if(next.cuts.length>1)next.cuts.splice(selection,1)
    else return notify('Split the clip first')
    change(next)
}
function selectZoom(i){
    layers.clear();tracks.clear()
    zoom=i;panel='cursor';pause()
    const [a,b]=o.zooms[i]
    seek((clockAt(o.cuts,a)+clockAt(o.cuts,b))*.5)
    timeline();inspector();$('panel').scrollTop=0
}
function zoomTarget(index=-1){
    if(!m||!o||busy||m.blank||position>=lengthOf(o.cuts)&&duration()>lengthOf(o.cuts)){
        notify('Choose a frame on the video track first.');return
    }
    const t=locate(o.cuts,position)
    const target=zoomInterval(m,o,t,index)
    if(!target){notify('Move the playhead to a longer section of the video.');return}
    return {...target,m,o,t}
}
function pickZoom(index=-1){
    if(focusTool.active())return focusTool.close()
    const target=zoomTarget(index)
    if(!target)return
    pause();layers.clear();tracks.clear();setBlade(false)
    const [a,b]=target.range
    if(target.t<a||target.t>b){
        seek((clockAt(o.cuts,a)+clockAt(o.cuts,b))*.5)
        target.t=locate(o.cuts,position)
    }
    focusTool.start(target)
}
function addZoom(){pickZoom()}
function putZoom(target){
    if(!target||target.o!==o||target.m!==m)return
    const next=structuredClone(o),[a,b,x,y,z]=target.range
    const row=[a,b,x,y,z,'manual']
    zoom=target.index
    if(zoom<0)zoom=next.zooms.push(row)-1
    else next.zooms[zoom]=row
    // Show the chosen point at full magnification, even at the very first frame.
    const left=clockAt(o.cuts,a),right=clockAt(o.cuts,b)
    const ease=Math.min(.48*(right-left),.64*100/(o.zoomSpeed||100))
    position=clamp(position,left+ease,right-ease)
    panel='cursor'
    change(next,true)
    $('panel').scrollTop=0
}
function scrub(e){
    const r=$('tracks').getBoundingClientRect()
    seek((e.clientX-r.x)/r.width*duration())
}
let drag
$('tracks').onpointerdown=e=>{
    if(e.button!==0||!o)return
    if(e.target.closest('[data-piece],[data-audio]'))return
    layers.clear();tracks.clear()
    pause()
    const z=e.target.closest('[data-zoom]'),c=e.target.closest('[data-clip]')
    if(c&&blade){scrub(e);zoom=-1;selection=+c.dataset.clip;split();return}
    if(z)selectZoom(+z.dataset.zoom)
    else{
        if(c)selection=+c.dataset.clip
        zoom=-1;scrub(e)
    }
    if(z||c&&e.target.dataset.edge){
        drag={start:e.clientX,prev:structuredClone(o),kind:z?'zooms':'cuts',idx:z?zoom:selection,
            edge:e.target.dataset.edge,seconds:duration()/$('tracks').clientWidth,changed:false}
    }
    $('tracks').setPointerCapture(e.pointerId)
    timeline();if(!z)inspector()
}
$('tracks').onpointermove=e=>{
    if(!$('tracks').hasPointerCapture(e.pointerId)||!e.buttons)return
    if(!drag)return scrub(e)
    const {prev,kind,idx,edge}=drag,orig=prev[kind][idx]
    if(Math.abs(e.clientX-drag.start)<3&&!drag.changed)return
    const dt=(e.clientX-drag.start)*drag.seconds
    const row=prev[kind],out=o[kind][idx]
    let before=0,after=m.duration
    for(const [j,[a,b]] of row.entries()){
        if(j===idx)continue
        if(b<=orig[0])before=Math.max(before,b)
        if(a>=orig[1])after=Math.min(after,a)
    }
    if(edge==='start')out[0]=clamp(orig[0]+dt,before,orig[1]-.08)
    else if(edge==='end')out[1]=clamp(orig[1]+dt,orig[0]+.08,after)
    else{
        const length=orig[1]-orig[0]
        out[0]=clamp(orig[0]+dt,before,after-length)
        out[1]=Math.min(after,out[0]+length)
    }
    drag.changed=true
    seek(clockAt(o.cuts,edge==='start'?out[0]:edge==='end'?out[1]-.035:(out[0]+out[1])*.5))
    timeline()
}
$('tracks').onpointercancel=()=>{if(drag?.changed){o=drag.prev;refresh(true)}drag=null}
$('tracks').onlostpointercapture=()=>{
    if(drag?.changed){const next=o;o=drag.prev;change(next,true)}
    drag=null
}
$('zooms').oncontextmenu=e=>{
    const z=e.target.closest('[data-zoom]')
    if(!z)return
    e.preventDefault();selectZoom(+z.dataset.zoom)
    const next=structuredClone(o);next.zooms[zoom][5]||='manual'
    next.zooms[zoom][6]=!next.zooms[zoom][6];change(next,true)
}
$('zooms').ondblclick=e=>{if(!e.target.closest('[data-zoom]')){scrub(e);addZoom()}}
function previewClick(e){
    const selected=zoom>=0&&panel==='cursor'&&!playing&&o.zooms[zoom]&&video.currentTime>=o.zooms[zoom][0]&&video.currentTime<=o.zooms[zoom][1]
    if(!e.shiftKey&&!selected)return play()
    pause()
    const point=previewPoint(m,o,video.currentTime,e.currentTarget,e)
    if(!point)return notify('Click inside the video to set the zoom point.')
    const target=zoomTarget(selected?zoom:-1)
    if(!target)return
    target.range[2]=point[0];target.range[3]=point[1]
    putZoom(target)
}
on('canvas',previewClick)
on('play',play);on('prev',()=>seek(position-5));on('next',()=>seek(position+5))
on('mute',()=>{video.muted=!video.muted;$('mute').innerHTML=icon(video.muted?'volume-x':'volume-2')})
on('speed',()=>{let a=[1,1.25,1.5,2,.5];video.playbackRate=a[(a.indexOf(video.playbackRate)+1)%a.length];text('speed',video.playbackRate+'×')})
on('full',()=>document.fullscreenElement?document.exitFullscreen():document.querySelector('.center').requestFullscreen())
on('undoTrack',()=>$('undo').click());on('redoTrack',()=>$('redo').click())
on('undo',()=>historyStep(undo,redo));on('redo',()=>historyStep(redo,undo))
on('split',()=>split());on('remove',remove);on('addZoom',addZoom)
on('restore',()=>{comment='';position=0;change(defaults(m))})
$('scale').oninput=timeline
on('smaller',()=>setScale('out'));on('larger',()=>setScale('in'))
video.onclick=previewClick
video.onseeked=()=>{paint();if(playing)mixer.sync(position,true)};video.onloadeddata=paint
video.onwaiting=()=>{mixer.stop();overlays.stop()}
video.onended=()=>{if(playing&&tailAt==null)finishFilm()}
video.onerror=()=>notify('Could not open the video track')
thumb.onload=()=>{timeline();drawSamples()}
$('scroll').addEventListener('scroll',e=>{
    trackScroll=e.currentTarget.scrollLeft
    $('trackIcons').style.transform='translateY('+(-e.currentTarget.scrollTop)+'px)'
},{passive:true})
let lastWidth=0
new ResizeObserver(([entry])=>{
    const next=Math.floor(entry.contentRect.width)
    if(next!==lastWidth){lastWidth=next;timeline()}
}).observe($('scroll'))
function setBlade(value){
    blade=value
    $('tracks').classList.toggle('blade',blade)
    $('split').classList.toggle('active',blade)
    $('split').title=blade?'Blade active · A to select':'Split selection · Ctrl+B or S'
}
function trimHere(side){
    const picked=tracks.selected(),layer=layers.selection()
    if(picked?.kind==='music'){
        const c=audioItems(o)[picked.index]
        if(position<c.at+.025||position>c.at+c.length-.025)return notify('Place the playhead inside the selected audio clip.')
        return tracks.update(picked.index,trimAudio(c,side,position))
    }
    if(picked)return notify('Select video, music or a layer to trim.')
    const source=locate(o.cuts,position),next=structuredClone(o)
    if(layer){
        const c=next[layer.group][layer.index]
        if(source<=c.start+.025||source>=c.end-.025)return notify('Move the playhead inside this layer.')
        if(layer.group==='effects'&&side==='start')c.offset=(c.offset||0)+source-c.start
        c[side]=source
        change(next);layers.select(layer.group,layer.index);return
    }
    const [a,b]=zoom>=0?next.zooms[zoom]:next.cuts[part]
    if(source<=a+.025||source>=b-.025)return notify('Move the playhead inside a clip.')
    const target=zoom>=0?next.zooms[zoom]:next.cuts[part]
    target[side==='start'?0:1]=source
    if(side==='start'&&zoom<0)position=clockAt(o.cuts,a)
    change(next,true)
}
function split(all=false){
    const t=locate(o.cuts,position),i=o.cuts.findIndex(([a,b])=>t>a+.025&&t<b-.025)
    const picked=tracks.selected(),layer=layers.selection()
    if(!all&&picked?.kind==='sound')return notify('Select music or a video to split.')
    let next=structuredClone(o),changed=false
    if(all||picked?.kind==='music'){
        const edited=splitTracks(next,position,all?null:picked.index)
        changed=edited!==next;next=edited
        if(!all)return changed?tracks.commit(next,picked.index+1):notify('Move the playhead inside the selected audio clip.')
    }
    if(all||layer){
        for(const group of ['layers','scenes','effects']){
            if(!next[group]?.length||!all&&layer.group!==group)continue
            const pieces=next[group].flatMap((c,index)=>((all||layer.index===index)&&t-c.start>.025&&c.end-t>.025)?
                [{...c,end:t},{...c,start:t,...(group==='effects'?{offset:(c.offset||0)+t-c.start}:{})}]:[c])
            if(pieces.length!==next[group].length&&pieces.length<=(group==='layers'?120:80)){
                next[group]=pieces;changed=true
            }
        }
        if(!all){
            if(!changed)return notify('Move the playhead inside the selected layer.')
            change(next);layers.select(layer.group,layer.index+1);return
        }
    }
    if((all||zoom>=0)&&next.zooms.length<1000){
        const z=next.zooms.findIndex(([a,b],j)=>(all||j===zoom)&&t>a+.05&&t<b-.05)
        if(z>=0){
            const a=next.zooms[z].slice(),b=a.slice()
            a[1]=t;b[0]=t;next.zooms.splice(z,1,a,b);changed=true
            if(!all){zoom=z+1;change(next,true);return}
        }else if(!all)return notify('Move the playhead inside the selected zoom.')
    }
    if(i>=0&&next.cuts.length<200){
        const [a,b]=next.cuts[i]
        next.cuts.splice(i,1,[a,t],[t,b]);selection=i+1;zoom=-1;changed=true
        // A blade cut alone changes no media, timing, or mix. Keep both
        // decoders and the audio clock rolling even when S is pressed live.
        if(!all){
            commitEdit(next)
            part=i+1
            timeline();inspector();save()
            return
        }
    }
    if(!changed)return notify('Move the playhead inside a clip.')
    change(next,true)
}
function copySelection(mode='copy'){
    const picked=tracks.selected(),layer=layers.selection()
    if(picked){
        const v=picked.kind==='music'?audioItems(o)[picked.index]:o.sounds[picked.index]
        clipboard={group:picked.kind,data:structuredClone(v)}
    }else if(layer){
        clipboard={group:layer.group,data:structuredClone(o[layer.group][layer.index])}
    }else if(zoom>=0)clipboard={group:'zooms',data:o.zooms[zoom].slice()}
    else return notify('Select audio, a zoom, text or a photo first.')
    if(mode==='duplicate')return pasteSelection(true)
    if(mode==='cut')remove()
    else notify('Copied · Ctrl+V to paste at the playhead')
}
function pasteSelection(duplicate=false){
    if(!clipboard)return
    const {group,data}=clipboard,c=structuredClone(data)
    if(group==='music'){
        const list=audioItems(o)
        if(list.length>=64)return notify('This edit has 64 audio clips.')
        c.at=duplicate?c.at+c.length:position
        tracks.commit(withAudio(o,[...list,c]),list.length);return
    }
    const at=duplicate?(group==='zooms'?c[1]:c.end??c.start+.15):locate(o.cuts,position)
    if(at>=m.duration-.02)return notify('Choose a point inside the video.')
    if(group==='sound'){
        const sounds=[...(o.sounds||[]),{...c,start:at}]
        tracks.commit({...o,sounds},sounds.length-1,'sound');return
    }
    const isZoom=group==='zooms'
    const end=Math.min(m.duration,at+(isZoom?c[1]-c[0]:c.end-c.start))
    const list=o[group]||[]
    if(list.length>=(isZoom?1000:group==='scenes'||group==='effects'?80:120))return notify('This track is full.')
    if(group!=='layers'&&group!=='effects'&&list.some(v=>at<(isZoom?v[1]:v.end)&&end>(isZoom?v[0]:v.start)))return notify('Place the playhead in a gap on this track.')
    if(isZoom){c[0]=at;c[1]=end}else{c.start=at;c.end=end}
    const entries=[...list,c]
    if(group!=='layers')entries.sort((a,b)=>isZoom?a[0]-b[0]:a.start-b.start)
    change({...o,[group]:entries})
    if(isZoom)selectZoom(entries.indexOf(c))
    else layers.select(group,entries.indexOf(c))
}
function reverse(){
    pause()
    let last=performance.now()
    const frame=now=>{
        if(!o||!activeView()||dialog.open)return pause()
        if(now-last>=32&&!video.seeking){seek(position-(now-last)/1000);last=now}
        if(position>0)reverseFrame=requestAnimationFrame(frame)
    }
    reverseFrame=requestAnimationFrame(frame)
}
function setScale(action){
    const scroll=$('scroll'),old=scroll.scrollLeft,anchor=position/duration()
    const x=anchor*tracksWidth-old
    if(action==='fit')$('scale').value=1
    else if(action==='in')$('scale').stepUp(2)
    else $('scale').stepDown(2)
    timeline();scroll.scrollLeft=anchor*tracksWidth-x
}
on('snapEnabled',()=>{magnet=!magnet;$('snapEnabled').setAttribute('aria-pressed',String(magnet))})
bindShortcuts({$,popup,pause,canPaste:()=>!!clipboard,
    enabled:()=>!busy&&!dialog.open&&!setup.visible()&&!!activeView()&&!document.querySelector(':popover-open')&&!drag,
    act(action){
        if(action==='projects')return $('projects').click()
        const buttonId={importAudio:'addAudio',export:'export',import:'import',text:'addTitle',full:'full',undo:'undo',redo:'redo',snap:'snapEnabled'}[action]
        if(buttonId)return $(buttonId).click()
        if(action==='split'||action==='splitAll')return split(action==='splitAll')
        if(action==='trimLeft'||action==='trimRight')return trimHere(action==='trimLeft'?'start':'end')
        if(action==='blade'||action==='select')return setBlade(action==='blade')
        if(action==='remove')return remove()
        if(action==='copy'||action==='cut'||action==='duplicate')return copySelection(action)
        if(action==='paste')return pasteSelection()
        if(action==='muteTrack')return tracks.selected()?.kind==='music'?tracks.mute():$('mute').click()
        if(action==='save')return api('save',{id:m.id,edit:o}).then(()=>notify('Project saved')).catch(fail)
        if(action==='play')return play()
        if(action==='pause')return pause()
        if(action==='reverse')return reverse()
        if(action==='forward'){if(!playing)play();return}
        if(action==='zoom')return addZoom()
        if(['fit','in','out'].includes(action))return setScale(action)
        if(action==='clear'){setBlade(false);tracks.clear();zoom=-1;layers.clear();timeline();inspector();paint();return}
        const boundaries=[0,...o.cuts.map(([,b])=>clockAt(o.cuts,b)),duration()]
        const at={start:0,end:duration(),back:position-1/(m.fps||30),next:position+1/(m.fps||30),
            jumpBack:position-5,jumpNext:position+5,prevCut:boundaries.filter(t=>t<position-.01).at(-1)??0,
            nextCut:boundaries.find(t=>t>position+.01)??duration()}[action]
        if(at!=null){pause();seek(at)}
    }
})
function openProject(meta,initial,history=[]){
    focusTool.close()
    layers.clear();tracks.clear();clipboard=null;setBlade(false)
    versions=history
    stock.stop();home.showEditor()
    assets.images.clear();assets.cards=null
    if(meta.hasCards){
        const img=new Image()
        img.onload=()=>{if(m.id===meta.id){assets.cards=img;paint();drawSamples()}}
        img.src='/file/'+meta.id+'/cards.jpg'
    }
    pause();buffer.release();direct=false;video.hidden=true;canvas.hidden=false;adaptiveQuality=800;m=meta;o={...motionDefaults,...(initial||edit(m))}
    syncAssets()
    position=0;part=0;selection=0;zoom=-1;lastClock=-1;$('scroll').scrollLeft=0
    undo=[];redo=[];comment='';panel=m.blank?'media':o.short?'shorts':'auto';$('scale').value=1
    localStorage.project=m.id;text('projectName',m.name)
    video.src='/file/'+m.id+'/source.mp4';thumb.src='/file/'+m.id+'/thumb.jpg'
    video.onloadedmetadata=()=>seek(0)
    inspector();timeline()
}
async function load(id,ready){
    let data=await api('load',{id})
    ready?.()
    openProject(data.m,data.edit,data.versions)
}
async function runAnalysis({speech=true,faces=false,lang=prefs.language,force=false}={}){
    const reqSpeech=speech&&m.sound&&(!m.words||force||lang!=='auto'&&m.request!==lang)&&!o.importedWords
    const reqFaces=faces&&(!m.faces||force)
    if(!reqSpeech&&!reqFaces)return
    const result=await task('analyze',{id:m.id,speech:!!reqSpeech,faces:!!reqFaces,lang,force},'Analyzing on this PC')
    Object.assign(m,result)
}
function keepInputs(){
    return Object.fromEntries(['layers','effects','videos','importedWords','corrections','sources','journalTitle','journalSub','captionStyle','captionSize','captionY','captionColor','soundFx','clickVolume','volume','music','musicVolume','audioClips','sounds','duck','level','speaker','captionWords','wallpaper'].filter(k=>o[k]!==undefined).map(k=>[k,o[k]]))
}
function cursorNote(){
    if(m.cursorEmbedded)return 'Windows cursor captured in the video · Local editing'
    if(m.clicks.length)return m.clicks.length+(m.clicks.length===1?' click':' clicks')+' · Smooth cursor and automatic zooms · Local'
    if(!m.track.some(p=>p[4]))return 'No visible cursor saved. Record again with the pointer inside the capture area.'
    if(m.track.length<2&&!m.pointerSamples)return 'No movement saved in this recording. Record again for a moving cursor.'
    return 'Smooth cursor · No clicks recorded · Local'
}
async function applyScreen(importing=false){
    pause()
    const project=m,previous=o
    if(!importing)await snapshot()
    if(m!==project||o!==previous)return
    const next=screenDemo(m,o)
    if(importing)position=0
    panel='cursor';comment=''
    change(importing?queuedAssets(next):next)
    $('panel').scrollTop=0
    notify('Screen demo · '+(next.zooms.length?next.zooms.length+(next.zooms.length===1?' zoom':' zooms'):cursorNote()))
    if(importing&&prefs.export)await exportVideo()
}
async function apply(importing=false,mode=prefs.profile){
    if(mode!=='raw'&&prefs.ai&&speechPrompt(prefs.request)&&!m.blank)return speech.open(parseSpeech(prefs.request))
    pause()
    if(m.blank){astra.open(false);return}
    if(!importing)await snapshot()
    position=0
    const profile=profiles.active()
    const notes=[]
    if(mode!=='raw'){
        const spoken=['short','talk','long','journal'].includes(mode)||mode==='auto'&&!m.track.length&&!m.marks.length
        try{
            await runAnalysis({speech:(spoken&&prefs.transcribe)||(prefs.ai&&prefs.sendSpeech),faces:prefs.faceCrop&&['short','journal'].includes(mode),lang:prefs.language==='auto'?profile.language||'auto':prefs.language})
        }catch(err){
            if(/cancel/i.test(err.message)){save();notify('Edit cancelled. Original footage kept.');return}
            notes.push(err.message)
        }
    }
    const inputs=keepInputs()
    const local=mode==='raw'?defaults(m):keepPhotos(applyLook({...edit({...m,...inputs},mode,prefs.template,o.short,profile),...inputs},m,profile),o)
    comment=''
    let next=local
    if(prefs.ai&&mode!=='raw'){
        try{
            const preset=templateById(local.short?.id)
            const request=preset?'Shorts format: '+preset.name+', maximum '+preset.max+' seconds. '+preset.note+' '+prefs.request:prefs.request
            const result=await task('codex',{id:m.id,edit:local,request,profile:mode,...picker.body(),frames:prefs.frames,speech:prefs.sendSpeech,sources:prefs.shareSources&&mode==='journal',creator:prefs.shareProfile?editorBrief(profile):null},picker.brief())
            next=keepPhotos(result.edit,o);comment=result.comment
            if(preset)next.cuts=capCuts(next.cuts,preset.max)
        }catch(err){
            console.warn(err)
            if(/cancel/i.test(err.message)){save();notify('Edit cancelled. Your previous cut is unchanged.');return}
            notes.push(err.message+' Vega kept the local edit.')
        }
    }
    next.editMode=mode
    if(mode==='short'&&prefs.template==='popup'){
        Object.assign(next,popDefaults,{captions:!!wordsFor(m,next).length})
        if(!next.captions)notes.push('No words yet. Open Captions to transcribe or import subtitles.')
    }
    if(o.wallpaper&&mode!=='raw'&&!next.short)Object.assign(next,{pad:o.pad??8,radius:o.radius??16})
    if(mode==='short')next=cleanScreen(next,m)
    else if(!importing&&mode!=='raw'){
        if(o.screenStyle==='clean')next=cleanScreen(next,m)
        if(o.motionBlur!==undefined)next=withMotionBlur(next,o.motionBlur)
    }
    if(importing)next=queuedAssets(next)
    comment=[...notes,comment].filter(Boolean).join(' ')
    change(next)
    if(prefs.export&&!notes.length)await exportVideo()
    else notify((comment||'Edit ready')+' · '+time(duration(),false))
}
async function imported(meta,after){
    openProject(meta,defaults(meta))
    if(meta.lowSpace){
        save()
        popup('Recording stopped','<p>Vega saved the recording before disk space ran out. Free up space before exporting.</p>')
        return
    }
    if(after==='screen')return applyScreen(true)
    if(after==='speech'||after==='popup'){
        o=queuedAssets(o);refresh()
        if(after==='speech')return speech.open()
        if(m.sound)try{await runAnalysis({speech:true})}catch(e){notify(e.message)}
        if(!wordsFor(m,o).length){work.open('text',undefined,true);notify('No spoken words found. Import SRT or VTT to add Pop-up captions.');return}
        change({...o,...popDefaults})
        if(prefs.export)return exportVideo()
        notify('Pop-up captions added · '+wordsFor(m,o).length+' words')
        return
    }
    if(after?after!=='raw':prefs.auto)await apply(true,after)
    else{o=queuedAssets(o);refresh();if(prefs.export)await exportVideo()}
}
async function upload(file){
    if(!file||busy)return
    try{
        const result=await task('upload?name='+encodeURIComponent(file.name),{},'Importing video',file)
        await imported(result)
    }catch(e){fail(e)}
}
function pick(){$('pick').click()}
async function attachOverlay(id,file){
    if(typeof file==='string')return task('overlay-path',{id,path:file},'Attaching video locally')
    if(!file||file.size>2147483648)throw Error('Choose a video up to 2 GB.')
    return task('overlay-upload?id='+encodeURIComponent(id)+'&name='+encodeURIComponent(file.name),{},'Adding a video layer',file)
}
let waitingEffect=null
async function addEffect(recipe,file=null){
    const view=activeView()
    if(!view||busy)return
    const needsVideo=recipe?.nodes?.some(n=>n.kind==='video'&&!o.videos?.[(n.slot||1)-1])
    if(!file&&needsVideo){waitingEffect=recipe;$('overlayPick').click();return}
    try{
        pause()
        const ref=file?await attachOverlay(m.id,file):null
        if(view.o!==o||view.m!==m)throw Error('The project changed. Please retry.')
        const next=placeEffect(view,recipe,ref)
        change(next)
        layers.select('effects',o.effects.length-1)
        notify('Effect added · Drag a corner to resize')
    }catch(err){fail(err)}
}
$('overlayPick').onchange=()=>{
    const file=$('overlayPick').files[0]
    if(file)addEffect(waitingEffect,file)
    $('overlayPick').value='';waitingEffect=null
}
$('overlayPick').oncancel=()=>{waitingEffect=null}
async function importTracks(files,at){
    if(!files.length||busy||dialog.open||setup.visible())return
    if((activeView()?audioItems(o).length:0)+files.length>64)return notify('Up to 64 audio clips per project.')
    if(files.some(f=>!f.size||f.size>2147483648))return notify('Choose an audio file up to 2 GB.')
    pause()
    try{
        const blank=!activeView()
        if(blank){
            const name=files[0].name.replace(/\.[^.]+$/,'').slice(0,80)||'Soundtrack'
            const meta=await task('blank',{name,duration:10,shape:'wide'},'Creating audio project')
            openProject(meta,{...defaults(meta),bg:4,editMode:'raw'})
        }
        const before=o,id=m.id
        let offset=at??position
        const clips=audioItems(o).slice()
        for(const file of files){
            const item=await task('audio-upload?id='+encodeURIComponent(id)+'&name='+encodeURIComponent(file.name),{},'Importing audio',file)
            if(activeView()?.o!==before||m.id!==id)throw Error('The project changed while importing audio.')
            clips.push(newAudio(item,offset,m.sound?35:80));offset+=item.duration
        }
        const next=withAudio(o,clips)
        if(blank&&offset<m.duration)next.cuts=[[0,Math.max(.04,offset)]]
        if(!blank)await snapshot()
        position=at??position
        panel='sound'
        tracks.commit(next,clips.length-files.length)
        notify(files.length===1?'Audio added · Drag to move or trim':'Audio clips added in sequence')
    }catch(e){fail(e)}
}
$('audioPick').onchange=e=>{importTracks([...e.target.files]);e.target.value=''}
async function importMedia(files,at){
    if(!files.length||busy||dialog.open||setup.visible())return
    if(files.every(isAudio))return importTracks(files,at)
    if(!files.every(isPhoto)){
        if(files.length!==1)return notify('Choose one video, a group of audio files or up to 6 photos.')
        if(files[0].type.startsWith('image/'))return notify('Choose a JPG, PNG, AVIF, BMP or WebP image.')
        return upload(files[0])
    }
    if(files.length>6)return notify('Choose up to 6 photos at a time.')
    let view=activeView()
    if((view?.o.sources?.length||0)+files.length>30)return notify('Up to 30 images per project.')
    pause()
    const photos=[]
    try{
        for(const file of files)photos.push(await imageDataURL(file,1920,640000))
        if(activeView()?.o!==view?.o||busy||dialog.open)return notify('The edit changed. Drop your photos again.')
        if(!view){
            const image=new Image()
            image.src=photos[0]
            await image.decode()
            const ratio=image.naturalWidth/image.naturalHeight
            const shape=ratio<.89?'portrait':ratio>1.12?'wide':'square'
            const name=files[0].name.replace(/\.[^.]+$/,'').trim().slice(0,90)||'Photos'
            if(activeView()||busy||dialog.open)return
            const project=await task('blank',{name,duration:3*files.length,shape},'Creating photo project')
            openProject(project,{...defaults(project),bg:4,editMode:'raw'})
            view=activeView()
        }
        const {m:meta,o:before}=view
        const result=await task('photos',{id:meta.id,edit:before,position:at??view.position,photos},'Adding photos')
        if(!result.edit||activeView()?.o!==before)throw Error('Photos could not be placed on this edit.')
        await snapshot()
        position=result.position??position
        change(result.edit)
        const index=o.scenes.findIndex(s=>s.asset===o.sources[o.sources.length-files.length].id)
        if(index!==-1)layers.select('scenes',index)
        notify('Added to the timeline · Drag to move or trim')
    }catch(err){fail(err)}
}
for(const key of ['pick','photoPick'])$(key).onchange=e=>{importMedia([...e.target.files]);e.target.value=''}
window.ondragover=e=>{
    e.preventDefault()
    if(busy||dialog.open||setup.visible()||!e.dataTransfer.types.includes('Files'))return
    const audio=[...e.dataTransfer.items].some(item=>item.type.startsWith('audio/'))
    const photos=[...e.dataTransfer.items].some(item=>item.type.startsWith('image/'))
    const track=e.target.closest('#tracks')
    $('drop').querySelector('span').textContent=audio?activeView()?track?'Add audio at '+time(dropTime(e)):'Add audio at the playhead':'Start with audio':photos?activeView()?track?'Add photos at '+time(dropTime(e)):'Add photos at the playhead':'Start with photos':'Drop video, audio or photos'
    $('drop').classList.toggle('overTrack',!!track&&(photos||audio))
    $('drop').hidden=false
}
function dropTime(e){
    const r=$('tracks').getBoundingClientRect()
    return clamp((e.clientX-r.left)/r.width,0,1)*duration()
}
window.ondragleave=e=>{if(!e.relatedTarget)$('drop').hidden=true}
window.ondrop=e=>{
    e.preventDefault();$('drop').hidden=true
    if(!dialog.open)importMedia([...e.dataTransfer.files],activeView()&&e.target.closest('#tracks')?dropTime(e):undefined)
}
window.addEventListener('paste',e=>{
    if(dialog.open||busy||setup.visible()||e.target.closest('input,textarea,[contenteditable]'))return
    const files=[...e.clipboardData.files].filter(file=>isPhoto(file)||isAudio(file))
    if(files.length){e.preventDefault();importMedia(files)}
})
on('import',pick);on('projects',()=>home.show().catch(fail))
on('stock',stock.open)
const folder=()=>api('folder')
const openVideoFolder=()=>api('folder',{mp4:true}).catch(fail)
function videoDestination(){
    return '<section class="videoDestination"><div class="line"><strong>Save to</strong><div>'+
        '<button type="button" class="plain" id="defaultDestination" hidden>Reset</button>'+
        button('chooseDestination','Change…','folder-open')+'</div></div>'+
        '<output id="destinationPath" aria-live="polite">Loading folder…</output></section>'
}
function bindDestination(){
    const path=$('destinationPath'),choose=$('chooseDestination'),reset=$('defaultDestination'),save=$('go')
    async function update(mode){
        choose.disabled=reset.disabled=save.disabled=true
        try{
            const info=await api('export-folder',{mode})
            if(!path.isConnected)return
            path.textContent=info.path
            path.title=info.path
            path.classList.toggle('unavailable',!info.available)
            if(!info.available)path.textContent+=' — Folder unavailable. Change or reset it.'
            reset.hidden=!info.custom
            save.disabled=!info.available
        }catch(e){
            if(!path.isConnected)return
            path.textContent=e.message
            reset.hidden=false
        }finally{choose.disabled=reset.disabled=false}
    }
    choose.onclick=()=>update('choose')
    reset.onclick=()=>update('reset')
    update('current')
}
function outputOptions(){
    return select('quality','Resolution',[[720,'720p'],[1080,'1080p']],prefs.quality)+select('fps','Frame rate',[[30,'30 fps'],[60,'60 fps']],prefs.fps)
}
function outputBindings(){
    for(let id of ['quality','fps'])$(id).onchange=()=>{prefs[id]=+$(id).value;remember()}
}
async function exportVideo(){
    if(o.speech)return speech.resume()
    const {file}=await task('export',{id:m.id,edit:o,quality:prefs.quality,fps:prefs.fps},'Export MP4')
    profiles.afterExport()
    popup('Video saved','<p>'+escape(file)+'</p>'+button('openfolder','Open folder','folder-open','primary'))
    on('openfolder',openVideoFolder)
}
on('export',()=>{
    pause()
    if(o.speech)return speech.resume().catch(fail)
    if(panel==='settings'){panel='auto';inspector()}
    popup('Export MP4',outputOptions()+videoDestination()+button('watchBefore','Review video','scan-eye')+'<p>H.264 · '+time(duration())+'</p>'+button('go','Save MP4','download','primary'))
    outputBindings();bindDestination();on('watchBefore',()=>reviews.video());on('go',()=>exportVideo().catch(fail))
})
async function recordingDialog(){
    pause()
    const {displays}=await api('sources')
    let windows=[],rect=null
    const config={source:'screen',after:prefs.recordMode||(prefs.auto?'screen':'raw'),embedded:!!prefs.embedded,system:prefs.system??true,mic:prefs.mic??false,hardware:prefs.hardware??false,fps:prefs.recFPS||60,display:displays.find(d=>d.primary)?.i||0}
    async function display(){
        const which=config.source
        popup('New recording','<div class="recordBody"><div class="segment">'+[['screen','Display','monitor'],['window','Window','app-window'],['area','Area','scan']].map(([id,label,ico])=>button('src-'+id,label,ico,which===id?'active':'')).join('')+'</div>'+
        (which==='window'?(windows.length?'<label class="shortField">Capture a single window<select id="window">'+windows.map(w=>'<option value="'+w.hwnd+'" '+(config.hwnd===w.hwnd?'selected':'')+'>'+escape(w.title)+' · '+w.w+'×'+w.h+'</option>').join('')+'</select></label>':'<small>No windows available. Restore an app to see it here.</small>')+
        button('refreshWindows','Refresh windows','refresh-ccw')+'<small>Captures the app’s client area. Minimizing or resizing pauses recording. System audio includes other apps.</small>':
        select('display','Display',displays.map(d=>[d.i,(d.primary?'Main':'Display '+(d.i+1))+' · '+d.w+' × '+d.h]),config.display)+
        (which==='area'?button('chooseArea',rect?'Change area  ·  '+rect.w+' × '+rect.h:'Draw recording area','scan'):'<small>All content on this display will be recorded. Switch windows during the countdown.</small>'))+
        '<div class="recordMode">'+select('after','After recording',[['screen','Screen demo'],['popup','Pop-up captions'],['speech','Speech edit'],...modes.map(([key,name])=>[key,name])],config.after)+
        (config.after==='short'?select('recordTemplate','Shorts style',[['','No template'],...templates.map(p=>[p.id,p.name])],prefs.template):'')+
        select('pointerCapture','Cursor',[['editable','Smooth · editable'],['system','Windows · in video']],config.embedded?'system':'editable')+
        (config.after==='speech'?'<small>Review takes and graphics before saving a master.</small>':
        toggle('autoRender','Save MP4 automatically',prefs.export)+(config.after==='screen'?'<small>Local edit · Full recording with automatic zooms on clicks.</small>':config.after==='popup'?'<small>Transcribe on this PC. Keep the full frame and timing.</small>':prefs.ai&&config.after!=='raw'?'<small>'+shareNotice()+'</small>':''))+'</div>'+
        '<div class="recordMode">'+toggle('system','System audio',config.system)+toggle('mic','Microphone',config.mic)+
        toggle('hardware','Hardware encoding',config.hardware)+
        select('recfps','Frame rate',[[30,'30 fps'],[60,'60 fps']],config.fps)+
        '</div></div><p>F8 stops recording · F9 marks a highlight · F10 pauses</p>'+button('go','Start recording','circle','primary'))
        dialog.className='recordPanel'
        for(const k of ['system','mic','hardware'])$(k).onchange=()=>config[k]=$(k).checked
        $('after').onchange=()=>{
            config.after=$('after').value
            if(config.after==='short'&&prefs.template==null)prefs.template='story'
            display()
        }
        $('pointerCapture').onchange=()=>config.embedded=$('pointerCapture').value==='system'
        if($('recordTemplate'))$('recordTemplate').onchange=e=>{prefs.template=e.target.value;remember()}
        if($('autoRender'))$('autoRender').onchange=()=>{prefs.export=$('autoRender').checked;remember()}
        $('recfps').onchange=()=>config.fps=+$('recfps').value
        const listWindows=async()=>{
            windows=(await api('sources',{windows:true})).windows
            if(dialog.open){config.source='window';display()}
        }
        for(const id of ['screen','area','window'])on('src-'+id,()=>{
            if(id==='window')return listWindows().catch(fail)
            config.source=id;display()
        })
        if($('display'))$('display').onchange=()=>{config.display=+$('display').value;rect=null;display()}
        if($('window'))$('window').onchange=()=>config.hwnd=$('window').value
        if($('refreshWindows'))on('refreshWindows',()=>listWindows().catch(fail))
        if($('chooseArea'))on('chooseArea',async()=>{
            try{
                $('chooseArea').disabled=true
                rect=await api('area',{display:config.display})||rect
                if(dialog.open)display()
            }catch(e){fail(e)}
        })
        $('go').disabled=(which==='area'&&!rect)||(which==='window'&&!windows.length)
        on('go',async()=>{
            if(which==='window'){
                const win=windows.find(w=>w.hwnd===$('window').value)
                config.hwnd=win.hwnd;config.pid=win.pid
            }
            if(which==='area')config.rect=rect
            Object.assign(prefs,{recordMode:config.after,embedded:config.embedded,system:config.system,mic:config.mic,hardware:config.hardware,recFPS:config.fps})
            remember()
            busy=true
            for(let i=3;i>0;i--){
                popup('Recording starts in '+i,'<p>Switch to your recording. Press F8 to stop or F10 to pause.</p><button id="cancel" class="soft">Cancel</button>')
                on('cancel',()=>dialog.close())
                await sleep(1000)
                if(!dialog.open){busy=false;return}
            }
            try{await imported(await task('record',config,'Starting recording'),config.after)}catch(e){fail(e)}
        })
    }
    await display()
}
on('record',()=>recordingDialog().catch(fail))
async function init(){
    const initial=await api('list'),{recording}=initial
    Promise.all(['800 24px VegaMont','900 24px VegaPop'].flatMap(font=>['Ж','Vega'].map(label=>document.fonts.load(font,label)))).then(()=>{paint();drawSamples()}).catch(()=>{})
    if(recording){
        window.dispatchEvent(new Event('vega-loaded'))
        await imported(await task('resume',{job:recording},'Recording'),prefs.recordMode)
    }
    else{
        await home.show('projects',!setup.isNew(),initial)
        if(setup.isNew())setup.open()
    }
}
init().catch(fail).finally(()=>window.dispatchEvent(new Event('vega-loaded')))
