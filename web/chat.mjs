import {videoPath,stripVideoPaths,localCameraRequest} from './effects.mjs'
import {saveFunction} from './effects-ui.mjs'
import {defaults,draw,dimensions,lengthOf,clamp,locate,screenDemo} from './engine.mjs'
import {wordsFor,captionPreset,audioCommand} from './transcript.mjs'
import {parseSpeech,speechPrompt} from './speech-ui.mjs'
import {imageDataURL,isPhoto} from './editing.mjs'
import {isAudio} from './audio-tracks.mjs'
import {audioItems,newAudio,withAudio} from './mixer.mjs'
import {musicRequest} from './music-request.mjs'
import {soundCommand,applySoundCommand} from './sound-edits.mjs'
import {cleanScreen,withMotionBlur} from './motion.mjs'

const historyKey=id=>'vega.astra.'+id
const maxPhotos=6
async function reference(file){
    const bytes=await file.slice(0,96000).arrayBuffer()
    const info={name:file.name,type:file.type,size:file.size}
    try{
        const encoding=new Uint8Array(bytes)[0]===255?'utf-16le':'utf-8'
        const text=new TextDecoder(encoding,{fatal:true}).decode(bytes,{stream:file.size>bytes.byteLength})
        if(!text.includes('\0'))return {...info,text:text.slice(0,24000),truncated:file.size>bytes.byteLength||text.length>24000}
    }catch{}
    return info
}
// Handle only short, unambiguous preset requests locally. More detailed
// directions stay with the user's chosen assistant.
export function quickEdit(input){
    const cmd=input.trim().toLowerCase().replace(/[.!]+$/u,'').replace(/\s+/g,' ').replace(/^(?:please|пожалуйста) /u,'')
    const blur='(?:motion[- ]?blur|размытие(?: (?:при движении|в движении|движения))?|моуш[ео]н[ -]?бл[уёю]р)'
    const screen='(?:screen ?studio|screen demo|скрин ?студи[оа]|скрин демо)'
    const off='(?:turn off|disable|remove|no|without|отключи|убери|выключи|выруби|без)'
    if(new RegExp('^(?:'+off+' (?:the )?'+blur+'|'+blur+' (?:off|выкл))$','u').test(cmd))return 'blurOff'
    if(new RegExp('^(?:(?:turn on|enable|включи|добавь) '+blur+'|'+blur+' (?:on|вкл))$','u').test(cmd))return 'blurOn'
    if(new RegExp('^(?:'+off+' (?:(?:the|режим) )?'+screen+'(?: mode)?|clean motion|чистый режим)$','u').test(cmd))return 'clean'
    const s=input.toLowerCase().trim().replace(/[.!]+$/u,'').replace(/\s+/g,' ')
        .replace(/^(?:пожалуйста |please )?/u,'')
        .replace(/^(?:добавь|сделай|включи|примени|поставь|add|make|apply|use|enable|turn on) /u,'')
    if(/^(?:(?:pop[- ]?up|поп[ -]?ап)(?: captions| subtitles| субтитры)?|(?:captions|subtitles|субтитры) (?:pop[- ]?up|поп[ -]?ап|по одному слову|по слову|one word at a time)|one[- ]word (?:captions|subtitles)|одно слово за кадр)$/u.test(s))return 'popup'
    if(/^(?:(?:это |видео |it )?(?:как в |в стиле |like |in the style of )?)?(?:screen ?studio|скрин ?студи[оа]|screen demo)(?: style)?$/u.test(s))return 'screen'
    return ''
}
function read(id){
    try{const messages=JSON.parse(localStorage.getItem(historyKey(id))||'[]');return Array.isArray(messages)?messages.slice(-36):[]}catch{return []}
}
// The grip moves only the composer. Keep two lines visible even at maximum interface scale.
function resizableInput(input,grip,container,signal){
    const min=48
    let manual=0,limit=180,drag
    function size(){
        const room=container.clientHeight-input.closest('.composer').offsetHeight+input.offsetHeight
        limit=clamp(room-100,min,204)
        const y=input.scrollTop
        input.style.height=min+'px'
        const height=clamp(Math.max(manual,input.scrollHeight),min,limit)
        input.style.height=height+'px'
        input.style.overflowY=input.scrollHeight>height+1?'auto':'hidden'
        input.scrollTop=y
        grip.setAttribute('aria-valuenow',height)
        grip.setAttribute('aria-valuemax',limit)
    }
    grip.onpointerdown=e=>{
        if(e.button)return
        drag={y:e.clientY,h:input.offsetHeight,scale:input.getBoundingClientRect().height/input.offsetHeight}
        grip.setPointerCapture(e.pointerId)
    }
    grip.onpointermove=e=>{
        if(!drag)return
        manual=clamp(drag.h+(drag.y-e.clientY)/drag.scale,min,limit)
        size()
    }
    grip.onlostpointercapture=()=>{drag=null}
    grip.ondblclick=()=>{manual=0;size()}
    grip.onkeydown=e=>{
        if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key))return
        e.preventDefault()
        manual=clamp(e.key==='Home'?0:e.key==='End'?limit:input.offsetHeight+(e.key==='ArrowUp'?21:-21),min,limit)
        size()
    }
    const observer=new ResizeObserver(size)
    observer.observe(container)
    signal.addEventListener('abort',()=>observer.disconnect(),{once:true})
    return size
}
export function astraChat(ui){
    const {$,api,task,popup,esc,button,icon,on,select,toggle,context,pause,seek,play,time}=ui
    let session=0,lastUndo,paintId,listen
    function open(blank=false,files=[],state={}){
        pause()
        cancelAnimationFrame(paintId);listen?.abort()
        const current=blank?null:context()
        if(!current&&!blank)return open(true,files,state)
        const abort=listen=new AbortController(),{signal}=abort
        const id=current?.m.id,token=++session,history=id?read(id):[]
        const empty=blank||current?.m.blank
        const canWatch=!!current&&(!empty||!!(current.o.effects?.length||current.o.layers?.length||current.o.scenes?.length))
        let web=ui.prefs.chatWeb!==false
        const photos=state.photos||[]
        const audio=state.audio||[],docs=state.docs||[]
        const hasExtras=()=>audio.length+docs.length>0
        const hasFiles=()=>!!(photos.length||attachedVideo||hasExtras())
        const audioOnly=()=>audio.length&&!photos.length&&!attachedVideo&&!docs.length&&!input.value.trim()
        let attachedVideo=state.video||null,uploaded=state.uploaded
        const hints=empty?['Create a 10-second title sequence','Add a lilac background','Fade out the ending']:['Cut the long pauses','Zoom in here for 2 seconds','Make a circular webcam with a white outline']
        const project=blank?'<div class="creation"><h3>From scratch</h3><label class="shortField">Project name<input type="text" id="blankName" maxlength="96" placeholder="Untitled" value="'+esc(state.name||'')+'"></label>'+
            '<label class="shortField">Duration in seconds<input type="number" id="blankDuration" min="1" max="600" step="1" value="'+(state.duration||15)+'"></label>'+
            select('blankShape','Canvas',[['wide','16:9 Landscape'],['portrait','9:16 Vertical'],['square','1:1 Square']],state.shape||'wide')+
            button('blankOnly','Open blank editor','arrow-right')+'</div>':
            '<div class="chatFrame"><canvas id="chatFrame"></canvas></div><div class="chatPlayer"><button id="chatPlay" aria-label="Play or pause" title="Play or pause">'+icon('play')+'</button><input type="range" step=".01" min="0" id="chatAt" aria-label="Timeline position"><small id="chatTime"></small></div>'+
            '<div class="chatExtras">'+(!empty?select('startChat','Start from',[['current','Current edit'],['original','Original video']],state.reset?'original':'current'):'')+
            (canWatch?toggle('chatFrames','See video',state.frames??ui.prefs.chatVision!==false)+'<small id="visionInfo"></small>':'')+toggle('chatSpeech','Share transcript',!!state.speech)+'</div>'
        const welcome='<div class="chatWelcome"><h3>'+(blank?'What are we making?':'What should change?')+'</h3><p>Drop files here or attach music, photos, video and notes with the paperclip.</p><div class="chatHints">'+hints.map((h,i)=>'<button data-chat-hint="'+i+'">'+esc(h)+'</button>').join('')+'</div></div>'
        popup('Astra','<div id="chatCanvas"><section class="chatSource">'+project+'</section>'+
            '<section class="chatThread"><div class="chatTop"><button id="linkState" title="Check Codex connection"><i></i><span>Checking Codex…</span></button>'+
            '<div class="chatOptions"><button id="chatWeb" aria-label="Web search" aria-pressed="'+web+'">'+icon('globe')+'Web</button>'+ui.chatPicker.html()+
            (history.length?'<button id="clearChat" title="Clear chat" aria-label="Clear chat">'+icon('trash-2')+'</button>':'')+'</div></div>'+
            '<div id="conversation" role="log" aria-live="polite">'+(history.length?history.map(e=>'<p class="'+(e.role==='user'?'question':'answer')+'">'+esc(e.text)+'</p>').join(''):welcome)+
            (id&&lastUndo?.id===id&&lastUndo.after===current.o?'<div class="chatResults">'+(lastUndo.jumps||[]).slice(0,6).map((a,i)=>'<button class="chatUndo" data-jump="'+i+'">'+icon('scan-eye')+esc(a.name)+' · '+time(a.at)+'</button>').join('')+button('chatUndo','Undo last edit','undo-2','chatUndo')+'</div>':'')+'</div>'+
            '<div class="composer"><div id="chatGrip" role="separator" tabindex="0" aria-valuemin="48" aria-controls="chatInput" aria-label="Resize message" title="Drag to resize · Double-click to reset"></div>'+
            '<div id="videoAttached" hidden>'+icon('video')+'<span></span><button id="useAsWebcam" class="soft">Use as webcam</button><button id="detachVideo" title="Detach video" aria-label="Detach video">'+icon('x')+'</button></div>'+
            '<div id="fileTray" hidden></div><button id="insertAudio" class="soft" hidden title="Add at the playhead without sending to Codex">'+icon('plus')+'Add audio to timeline</button>'+
            '<div id="photoTray" hidden></div><div id="photoActions" hidden>'+select('chatPlacement','',[['fit','Fit photo'],['fill','Fill frame'],['overlay','Inset'] ],state.presentation||'fit')+
            '<button id="insertPhotos" title="Add to timeline without sending to Codex">'+icon('plus')+'Insert locally</button></div>'+
            '<div id="chatError" role="alert" hidden></div>'+
            '<textarea id="chatInput" maxlength="16000" rows="2" aria-label="Message Astra" placeholder="'+(blank?'Describe your video…':'Ask Astra to edit…')+'">'+esc(state.draft||'')+'</textarea>'+
            '<div class="chatTools"><input hidden multiple id="chatFiles" type="file"><button id="attachFiles" aria-label="Attach files" title="Attach files · Drop or paste with Ctrl+V">'+icon('paperclip')+'Attach</button>'+
            '<small id="chatCost">1 Codex request</small><button id="sendChat" class="primary" aria-label="Send message" title="Send · Enter">'+icon('arrow-up')+'</button></div></div>'+
            '<small class="chatPrivacy"></small></section>'+
            '<div hidden id="chatDrop">'+icon('paperclip')+'Drop files here</div></div>')
        const dialog=$('dialog'),log=$('conversation'),input=$('chatInput'),tray=$('photoTray')
        dialog.className='chatDialog'
        dialog.scrollTop=0
        $('chatPlacement').ariaLabel='Local photo display'
        $('close').ariaLabel='Close chat'
        const alive=()=>session===token&&dialog.open&&input.isConnected
        dialog.addEventListener('close',()=>{
            if(dialog.open&&alive())return
            abort.abort()
            if(!dialog.open&&session===token)pause()
        },{signal})
        const resize=resizableInput(input,$('chatGrip'),dialog.querySelector('.chatThread'),signal)
        ui.chatPicker.mount(dialog.querySelector('.chatOptions'))
        function permissions(){
            const watch=$('chatFrames')?.checked
            if($('visionInfo'))$('visionInfo').textContent=watch?'Send shares up to 48 key frames, timecodes and source text details with Codex.':'Timeline frames and text recognition stay off.'
            $('chatWeb').setAttribute('aria-pressed',web)
            $('chatWeb').title=web?'Paste an audio link or ask Astra to search the web and add a track. Click to turn off.':'Enable web search and music imports'
            dialog.querySelector('.chatPrivacy').textContent='Codex receives your message, attachments and edit context.'+(web?' Web can search and import music.':' Web search and imports are off.')
        }
        permissions()
        on('chatWeb',()=>{web=!web;ui.prefs.chatWeb=web;ui.remember();permissions();update()})
        if($('chatFrames'))$('chatFrames').onchange=()=>{ui.prefs.chatVision=$('chatFrames').checked;ui.remember();permissions()}
        const check=async refresh=>{
            const b=$('linkState')
            if(!b)return
            b.disabled=true
            try{
                const r=await api('connection',{refresh})
                if(!alive())return
                b.dataset.ok=String(!!r.signedIn&&r.astra)
                b.querySelector('span').textContent=!r.signedIn?'Sign in to Codex':r.astra?'GPT-6.3 Astra · Signed in':'Astra unavailable · Retry'
            }catch{if(alive())b.querySelector('span').textContent='Codex unavailable · Retry'}
            finally{b.disabled=false}
        }
        on('linkState',()=>check(true));check(false)
        if($('clearChat'))on('clearChat',()=>{localStorage.removeItem(historyKey(id));open(false,[],draft())})
        for(const b of log.querySelectorAll('[data-chat-hint]'))b.onclick=()=>{input.value=hints[+b.dataset.chatHint];input.dispatchEvent(new Event('input'));input.focus()}
        if($('chatUndo'))on('chatUndo',()=>{
            if(context()?.o!==lastUndo.after)return
            ui.undo();lastUndo=null
            history.push({role:'assistant',text:'Edit undone.'})
            try{localStorage.setItem(historyKey(id),JSON.stringify(history.slice(-36)))}catch{}
            open(false,[],draft())
        })
        if(current){
            for(const btn of log.querySelectorAll('[data-jump]'))btn.onclick=()=>{
                if(context()?.o!==lastUndo?.after)return
                pause();seek(lastUndo.jumps[+btn.dataset.jump].at)
            }
            const frame=$('chatFrame'),[w,h]=dimensions(current.m,current.o,440)
            frame.width=w;frame.height=h
            const d=lengthOf(current.o.cuts),scrub=$('chatAt')
            let last=-1,wasPlaying=false
            scrub.max=d
            function refresh(){
                if(!alive())return
                const c=context()
                if(!c||c.m.id!==id)return
                const v=c.video
                const t=c.m.blank?locate(c.o.cuts,c.position):v.currentTime
                if((c.m.blank||v.readyState>1)&&t!==last){
                    draw(frame.getContext('2d'),v,c.m,c.o,t,c.assets);last=t
                }
                if(c.playing!==wasPlaying){$('chatPlay').innerHTML=icon(c.playing?'pause':'play');wasPlaying=c.playing}
                scrub.value=c.position;$('chatTime').textContent=time(c.position)+' / '+time(d,false)
            }
            const run=()=>{refresh();if(alive()&&context()?.playing)paintId=requestAnimationFrame(run)}
            for(const name of ['loadeddata','seeked','pause'])$('stage').addEventListener(name,refresh,{capture:true,signal:abort.signal})
            for(const img of current.assets.images.values())if(!img.complete)img.addEventListener('load',()=>{last=-1;refresh()},{once:true,signal})
            window.addEventListener('vega-overlay-frame',()=>{last=-1;refresh()},{signal})
            frame.onclick=()=>$('chatPlay').click()
            on('chatPlay',()=>{play();cancelAnimationFrame(paintId);run()})
            scrub.oninput=()=>{pause();seek(+scrub.value);refresh()}
            refresh()
        }
        let loading=false,sending=false
        function draft(){
            return {draft:input.value,photos,audio,docs,video:attachedVideo,uploaded,frames:!!$('chatFrames')?.checked,speech:!!$('chatSpeech')?.checked,
                reset:$('startChat')?.value==='original',presentation:$('chatPlacement').value,
                name:$('blankName')?.value,duration:clamp(+$('blankDuration')?.value||15,1,600),shape:$('blankShape')?.value}
        }
        function warning(text){
            const area=$('chatError')
            area.hidden=!text;area.textContent=text||''
        }
        function update(){
            if(!alive())return
            $('sendChat').disabled=loading||sending||(!input.value.trim()&&!hasFiles())
            $('attachFiles').disabled=$('insertAudio').disabled=loading||sending
            $('insertPhotos').disabled=loading||sending||!photos.length
            const sounds=current&&!hasFiles()&&!videoPath(input.value)&&$('startChat')?.value!=='original'&&soundCommand(input.value)
            const local=audioOnly()||sounds||!docs.length&&!attachedVideo&&!photos.length&&audio.length<=1&&audioCommand(input.value)||!hasExtras()&&((!photos.length&&localCameraRequest(input.value))||attachedVideo&&!input.value.trim()&&!photos.length||!empty&&(speechPrompt(input.value)||!photos.length&&!attachedVideo&&quickEdit(input.value)))
            const online=!hasFiles()&&musicRequest(input.value).fast
            $('videoAttached').hidden=!attachedVideo
            $('videoAttached').querySelector('span').textContent=attachedVideo?.name||''
            $('chatCost').textContent=loading?'Preparing files…':local?'Local · 0 requests':online?(web?'Web · 0 Codex requests':'Web is off'):photos.length?photos.length+(photos.length===1?' photo':' photos')+' · 1 request':input.value.trim()||hasFiles()?'1 Codex request':''
            if(audio.length)input.placeholder='Use this track at 14%, or send alone to insert…'
            else if(photos.length||docs.length)input.placeholder='How should Astra use these files?'
            else input.placeholder=blank?'Describe your video…':'Ask Astra to edit…'
            resize()
        }
        function previewPhoto(index){
            if(loading||sending)return
            pause()
            const zoom=document.createElement('dialog')
            zoom.className='photoZoom'
            zoom.setAttribute('aria-label','Attached photo')
            zoom.innerHTML='<div class="line"><strong aria-live="polite"></strong><button class="round" aria-label="Close preview">'+icon('x')+'</button></div>'+
                '<div class="photoStage"><img alt="Attached photo"></div>'+
                '<div class="row"><button title="Previous photo" aria-label="Previous photo">'+icon('chevron-left')+'</button>'+
                '<button class="soft">Move earlier</button><button class="soft">Move later</button>'+
                '<button title="Next photo" aria-label="Next photo">'+icon('chevron-right')+'</button></div>'
            const [close,prev,left,right,next]=zoom.querySelectorAll('button')
            const refresh=()=>{
                zoom.querySelector('strong').textContent='Photo '+(index+1)+' of '+photos.length
                zoom.querySelector('img').src=photos[index]
                prev.disabled=left.disabled=index===0
                next.disabled=right.disabled=index===photos.length-1
                zoom.querySelector('.row').hidden=photos.length===1
            }
            function move(delta,reorder){
                const to=index+delta
                if(to<0||to>=photos.length)return
                if(reorder){
                    photos.splice(to,0,...photos.splice(index,1))
                    renderTray()
                }
                index=to;refresh()
            }
            close.onclick=()=>zoom.close()
            prev.onclick=()=>move(-1,false);next.onclick=()=>move(1,false)
            left.onclick=()=>move(-1,true);right.onclick=()=>move(1,true)
            zoom.onkeydown=e=>{
                if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
                    e.preventDefault();move(e.key==='ArrowLeft'?-1:1,e.altKey)
                }
            }
            zoom.onclose=()=>{zoom.remove();tray.querySelectorAll('.photoOpen')[index]?.focus()}
            dialog.append(zoom)
            refresh();zoom.showModal()
        }
        function renderTray(){
            tray.hidden=$('photoActions').hidden=!photos.length
            if(blank)$('blankOnly').hidden=hasFiles()
            const rack=$('fileTray')
            rack.replaceChildren()
            rack.hidden=!hasExtras()
            $('insertAudio').hidden=!audio.length
            for(const group of [audio,docs])for(const entry of group){
                const cell=document.createElement('div')
                const label=group===audio?'Audio':entry.text===undefined?'File info only':entry.truncated?'Text excerpt':'Text'
                cell.innerHTML=icon(group===audio?'music':'file')+'<span></span><small>'+label+'</small><button title="Remove file">'+icon('x')+'</button>'
                const name=cell.querySelector('span')
                name.title=name.textContent=entry.file?.name||entry.name
                cell.querySelector('button').ariaLabel='Remove '+name.title
                cell.querySelector('button').onclick=()=>{
                    if(loading||sending)return
                    group.splice(group.indexOf(entry),1);warning('');renderTray();input.focus()
                }
                rack.append(cell)
            }
            tray.replaceChildren()
            for(const [index,photo] of photos.entries()){
                const cell=document.createElement('div')
                cell.innerHTML='<button class="photoOpen" title="Preview and reorder" aria-label="Preview photo '+(index+1)+'"><img draggable="false" alt="Photo '+(index+1)+'"><b>'+(index+1)+'</b></button><button class="photoRemove" title="Remove photo '+(index+1)+'" aria-label="Remove photo '+(index+1)+'">'+icon('x')+'</button>'
                cell.querySelector('img').src=photo
                cell.querySelector('.photoOpen').onclick=()=>previewPhoto(index)
                cell.querySelector('.photoRemove').onclick=()=>{
                    if(loading||sending)return
                    photos.splice(index,1);warning('');renderTray();input.focus()
                }
                tray.append(cell)
            }
            update()
        }
        async function attach(list){
            if(!alive()||sending||loading||!list.length)return
            const clips=[],songs=[],pictures=[],other=[]
            for(const f of list){
                if(isAudio(f))songs.push(f)
                else if(f.type.startsWith('video/')||/\.(mp4|m4v|mkv|mov|avi|webm|wmv)$/i.test(f.name))clips.push(f)
                else if(isPhoto(f))pictures.push(f)
                else other.push(f)
            }
            if(clips.length+Number(!!attachedVideo)>1)return warning('Attach one video per message.')
            if([...songs,...clips].some(f=>!f.size||f.size>2147483648))return warning('Choose audio or video up to 2 GB per file.')
            if(pictures.length+photos.length>maxPhotos||songs.length+audio.length>6||other.length+docs.length>6)
                return warning('Choose up to 6 photos, 6 tracks and 6 other files per message.')
            loading=true;warning('');update()
            try{
                const added=[]
                for(const file of pictures){
                    if(!alive())return
                    added.push(await imageDataURL(file,1920,640000))
                }
                const references=await Promise.all(other.map(reference))
                if(clips.length){attachedVideo=clips[0];uploaded=null}
                docs.push(...references)
                audio.push(...songs.map(file=>({file})))
                photos.push(...added)
            }catch(e){if(alive())warning(e.message)}
            finally{
                loading=false
                if(alive()){renderTray();input.focus({preventScroll:true})}
            }
        }
        on('detachVideo',()=>{attachedVideo=null;uploaded=null;warning('');renderTray()})
        on('useAsWebcam',()=>{input.value='Make a circular webcam with a white outline';update();send()})
        on('attachFiles',()=>$('chatFiles').click())
        $('chatFiles').onchange=e=>{const list=[...e.target.files];e.target.value='';attach(list)}
        dialog.addEventListener('paste',e=>{
            const list=[...e.clipboardData.files]
            if(!list.length||!alive())return
            e.preventDefault();e.stopPropagation();attach(list)
        },{signal})
        const dragEvent=e=>{
            if(!alive()||!e.dataTransfer.types.includes('Files'))return
            e.preventDefault();e.stopPropagation()
            e.dataTransfer.dropEffect='copy'
            $('chatDrop').hidden=e.type==='drop'
            if(e.type==='drop')attach([...e.dataTransfer.files])
        }
        for(const type of ['dragover','drop'])window.addEventListener(type,dragEvent,{capture:true,signal})
        window.addEventListener('dragleave',e=>{if(!e.relatedTarget&&alive())$('chatDrop').hidden=true},{signal})
        const create=async data=>{
            const m=await task('blank',{name:data.name?.trim()||'Untitled',duration:Math.round(data.duration),shape:data.shape},'Creating your project')
            ui.newProject(m,{...defaults(m),bg:4,editMode:'raw'})
            await ui.save()
            return context()
        }
        if(blank)on('blankOnly',async()=>{
            if(loading||sending)return
            const state=draft()
            try{await create(state)}catch(err){open(true,[],{...state,error:err.message})}
        })
        async function uploadAudio(c){
            const id=c.m.id
            for(const entry of audio){
                if(entry.project===id&&entry.ref)continue
                entry.ref=await task('audio-upload?id='+encodeURIComponent(id)+'&name='+encodeURIComponent(entry.file.name),{},'Reading audio',entry.file)
                entry.project=id
                if(context()?.o!==c.o)throw Error('This edit changed. Review it and retry.')
            }
            return audio.map(entry=>entry.ref)
        }
        async function insertAudio(){
            if(loading||sending||!audio.length)return
            const state=draft()
            sending=true;update()
            let c=current
            try{
                if(blank)c=await create(state)
                const clips=audioItems(c.o).slice()
                if(clips.length+audio.length>64)throw Error('Up to 64 audio clips per project.')
                let at=c.position||0
                for(const item of await uploadAudio(c)){
                    clips.push(newAudio(item,at,c.m.sound?35:80))
                    at+=item.duration
                }
                const next=withAudio(c.o,clips)
                await ui.snapshot()
                ui.change(next)
                lastUndo={id:c.m.id,after:next}
                history.push({role:'user',text:audio.map(a=>a.file.name).join(', ')},{role:'assistant',text:'Audio added at the playhead.\nLocal · 0 requests'})
                try{localStorage.setItem(historyKey(c.m.id),JSON.stringify(history.slice(-36)))}catch{}
                open(false,[],{...state,audio:[]})
            }catch(e){open(!c,[],{...state,error:e.message})}
        }
        on('insertAudio',insertAudio)
        async function send(local=false){
            if(!alive()||sending||loading)return
            if(!local&&audioOnly())return insertAudio()
            const state=draft()
            const raw=state.draft.trim()||(hasExtras()?'Review the attached files and suggest how to use them. Leave the edit unchanged.':attachedVideo?'Make a circular webcam with a white outline':photos.length?'Review the attached photos and suggest how to use them. Leave the edit unchanged.':'')
            const explicitPath=videoPath(raw)
            if(!local&&!hasExtras()&&!empty&&speechPrompt(raw)){
                if(photos.length||attachedVideo)return warning('Detach the attachments to run Speech edit on the current recording.')
                pause();abort.abort();ui.speechEdit(parseSpeech(raw));return
            }
            const message=stripVideoPaths(raw)
            const music=musicRequest(message)
            if(!local&&music.intent&&!web)return warning('Turn on Web to import music from the internet.')
            if(!local&&music.multiple)return warning('Add one direct audio link per message.')
            const camera=!hasExtras()&&!photos.length&&localCameraRequest(message)
            const sounds=current&&!local&&!state.reset&&!hasFiles()&&!explicitPath&&soundCommand(message)
            const audioTask=!local&&!photos.length&&!docs.length&&!attachedVideo&&!explicitPath&&audio.length<=1&&audioCommand(message)
            const preset=!audioTask&&!empty&&!hasFiles()&&!explicitPath&&!local&&quickEdit(message)
            if(!message||local&&!photos.length)return
            sending=true;update()
            let c=current
            try{
                pause()
                if(blank)c=await create(state)
                if(preset){
                    if(preset==='popup'&&!wordsFor(c.m,c.o).length)await ui.analyze({speech:true})
                    if(preset==='popup'&&!wordsFor(c.m,c.o).length)throw Error('No speech found. Choose Captions and import an SRT or VTT file.')
                    if(context()?.o!==c.o)throw Error('The project changed. Try again on the current edit.')
                    const next=preset==='popup'?captionPreset(c.o,'popup'):preset==='clean'?cleanScreen(c.o,c.m):
                        preset==='blurOn'||preset==='blurOff'?withMotionBlur(c.o,preset==='blurOn'):screenDemo(c.m,c.o)
                    const russian=/[а-яё]/iu.test(message)
                    const explanation=preset==='blurOff'?(russian?'Размытие зума, движения камеры и курсора выключено.':'Turned off zoom, pan and cursor blur.'):
                        preset==='blurOn'?(russian?'Размытие движения включено.':'Motion blur is on.'):
                        preset==='clean'?(russian?'Включил Clean. Ручные зумы и слои сохранены.':'Applied Clean. Kept your manual zooms and layers.'):
                        preset==='popup'?'Added Pop-up captions. One word appears at a time. Your cuts and framing are unchanged.':
                        'Applied Screen demo with '+next.zooms.length+' zooms. '+(next.show?'The recorded cursor is visible.':c.m.cursorEmbedded?'The cursor is part of the footage.':'No editable cursor track in this video.')
                    await ui.snapshot()
                    ui.change(next);lastUndo={id:c.m.id,after:next}
                    history.push({role:'user',text:message},{role:'assistant',text:explanation+'\nLocal · 0 requests'})
                    try{localStorage.setItem(historyKey(c.m.id),JSON.stringify(history.slice(-36)))}catch{}
                    open(false);return
                }
                if(!local&&!audioTask&&!camera&&!music.fast&&!sounds&&state.speech&&!wordsFor(c.m,c.o).length)await ui.analyze({speech:true})
                const request={id:c.m.id,edit:c.o,position:context().position,lang:ui.prefs.language||'auto',localAudio:!!audioTask}
                if(!local&&audio.length)request.audioAttachments=await uploadAudio(c)
                if(!local&&docs.length)request.files=docs
                if(!local&&(attachedVideo||explicitPath)){
                    const file=attachedVideo||explicitPath
                    if(uploaded?.file!==file||uploaded.project!==c.m.id)uploaded={file,project:c.m.id,ref:await ui.attachOverlay(c.m.id,file)}
                    request.overlay=uploaded.ref
                }
                if(photos.length)request.photos=photos
                if(local)request.presentation=state.presentation
                else Object.assign(request,{message,history:history.slice(-10),web,frames:state.frames,vision:state.frames?'timeline':'off',speech:state.speech,reset:state.reset,effort:ui.effort()})
                const reply=sounds?applySoundCommand(c.o,sounds,message):await task(local?'photos':'chat',request,local?'Adding photos':camera?'Adding a circular video layer':music.fast?'Importing music':'Asking Astra')
                if(context()?.o!==c.o)throw Error('This edit changed. Review it and retry.')
                if(reply.edit){
                    await ui.snapshot()
                    lastUndo={id:c.m.id,after:reply.edit,jumps:reply.jumps}
                    ui.change(reply.edit)
                    for(const recipe of reply.created||[])try{saveFunction(recipe)}catch{ui.notify('Effect added. The local shelf is full.')}
                    if(Number.isFinite(reply.position))seek(reply.position)
                }
                if(local){
                    ui.notify(photos.length===1?'Photo added to the timeline':'Photos added to the timeline')
                    if(state.draft.trim()||attachedVideo||hasExtras())open(false,[],{...state,photos:[]})
                    return
                }
                const note=reply.skipped?.length?'\nSkipped · '+reply.skipped.join(', '):''
                const result=reply.edit?'\nApplied · '+reply.changes.length+(reply.changes.length===1?' change':' changes'):''
                const sent=photos.length?message+'\n['+photos.length+(photos.length===1?' photo':' photos')+']':message
                const seen=reply.vision?.frames?'\nViewed · '+reply.vision.frames+' frames'+(reply.vision.targets?' · '+reply.vision.targets+' text regions':''):''
                const attached=[...audio.map(a=>a.file.name),...docs.map(d=>d.name),attachedVideo?.name].filter(Boolean)
                history.push({role:'user',text:(reply.messageForHistory||sent)+(attached.length?'\n['+attached.join(', ')+']':'')},{role:'assistant',text:(reply.reply||'Done.')+result+seen+(reply.searched?'\nSearched the web':'')+(reply.local?'\nLocal · 0 requests':'')+note})
                try{localStorage.setItem(historyKey(c.m.id),JSON.stringify(history.slice(-36)))}catch{ui.notify('Chat history could not be saved.')}
                open(false)
            }catch(e){open(!c,[],{...state,uploaded,error:e.message})}
        }
        input.oninput=update
        if($('startChat'))$('startChat').onchange=update
        input.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();send()}}
        on('sendChat',()=>send());on('insertPhotos',()=>send(true))
        warning(state.error);renderTray()
        input.focus({preventScroll:true})
        log.scrollTop=log.scrollHeight
        if(files.length)attach([...files])
    }
    return {open}
}

