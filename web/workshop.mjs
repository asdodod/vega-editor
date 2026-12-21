import {lengthOf,clockAt,locate,clamp,draw,dimensions} from './engine.mjs'
import {cues,parseSubs,wordsFor,captionPreset} from './transcript.mjs'
import {trimTime,sourceRange,sourceAt,correctLine,imageDataURL,sourceURL,editTime,inCut} from './editing.mjs'
import {journalChapters,suggestChapters} from './storyboard.mjs'

const kinds=[['title','Title reveal'],['chapter','Chapter card'],['quote','Quote'],['stat','Number'],['focus','Spotlight'],['detail','Push in'],['source','Image'],['cards','Frame fan'],['game','Game replay']]
const modes=[['scenes','Scenes','layers'],['text','Captions','captions'],['sources','Images','image'],['chapters','Chapters','list-video'],['versions','Versions','history']]
const fixed=n=>+n.toFixed(3)
export function workshop(ui){
    const {$,context,change,pause,seek,button,api,time,esc,select,toggle,icon,popup,on}=ui
    let tab,preview,draft,initial,serial=0,focus=0,phraseSearch='',page=0
    const body=()=>$('workList')
    const error=e=>{const el=$('workNote');if(el){el.className='problem';el.textContent=e.message||e}else ui.fail(e)}
    const info=text=>{const el=$('workNote');if(el){el.className='';el.textContent=text}}
    const ctx=()=>context()
    const field=(id,name,value,size=128,type='text')=>'<label class="shortField">'+name+'<input id="'+id+'" type="'+type+'" maxlength="'+size+'" value="'+esc(value??'')+'"></label>'
    const number=(id,name,value,min,max,step=.05)=>'<label class="shortField">'+name+'<input id="'+id+'" type="number" value="'+fixed(value)+'" min="'+min+'" max="'+fixed(max)+'" step="'+step+'"></label>'
    const smallButton=(id,label,i)=>'<button class="round" id="'+id+'" title="'+label+'" aria-label="'+label+'">'+icon(i)+'</button>'
    function update(){
        if(!$('workFrame')||!$('dialog').open)return
        const {m,o,position,video,playing,assets}=ctx()
        const target=preview||o
        const at=video.currentTime,c=$('workFrame')
        const [w,h]=dimensions(m,target,520)
        if(c.width!==w||c.height!==h){c.width=w;c.height=h}
        const g=c.getContext('2d')
        if(video.readyState>1){
            if(preview||!video.hidden)draw(g,video,m,target,at,assets)
            else g.drawImage($('canvas'),0,0,w,h)
        }
        $('workPlay').title=playing?'Pause':'Play'
        if($('workPlay').dataset.playing!==String(playing)){
            $('workPlay').dataset.playing=playing
            $('workPlay').innerHTML=icon(playing?'pause':'play')
        }
        $('workTime').textContent=time(position)+' / '+time(lengthOf(o.cuts))
        $('workPos').value=position
    }

    function jump(at){pause();seek(at);update()}
    function show(which=tab){
        if(!body())return
        tab=which;draft=null;preview=null
        const {o}=ctx()
        $('workPos').max=lengthOf(o.cuts)
        body().scrollTop=0;info('')
        for(const b of $('workModes').querySelectorAll('button')){
            b.classList.toggle('active',b.dataset.work===tab)
            b.setAttribute('aria-pressed',String(b.dataset.work===tab))
        }
        ;({scenes,text:transcript,chapters,sources,versions})[tab]()
        update()
    }
    let requestPop=false
    function open(which='scenes',sceneIndex,asPop=false){
        requestPop=asPop
        if(!context()?.m)return
        pause();phraseSearch='';page=0;focus=0;serial++
        popup('Edit details','<div class="segment" id="workModes">'+modes.map(([key,label,i])=>'<button data-work="'+key+'">'+icon(i)+label+'</button>').join('')+'</div>'+
            '<div class="workGrid"><div class="workPreview"><div><canvas id="workFrame"></canvas></div><div class="row">'+smallButton('workPlay','Play','play')+'<input type="range" id="workPos" min="0" step="0.015" aria-label="Edit time"><small id="workTime"></small></div>'+
            '<div id="workNote" aria-live="polite"></div></div><section class="col" id="workList"></section></div>')
        $('dialog').className='workDialog'
        $('workModes').querySelectorAll('button').forEach(b=>b.onclick=()=>show(b.dataset.work))
        $('workPos').oninput=e=>jump(+e.target.value)
        on('workPlay',()=>{ui.play();update()})
        $('workFrame').onclick=()=>{$('workPlay').click()}
        $('dialog').addEventListener('close',()=>{
            if(!$('dialog').open){pause();draft=null;preview=null}
        },{once:true})
        show(which)
        const target=ctx().o.scenes?.[sceneIndex]
        if(Number.isInteger(sceneIndex)&&target)editScene(target.kind,sceneIndex)
    }
    function commit(o,which=tab){
        change(o,true)
        show(which)
    }
    function saveText(kind){
        const {m,o}=ctx()
        api('sidecar',{id:m.id,edit:o,kind}).then(({file})=>{
            if(!body())return
            info('Saved to '+file)
            $('workNote').insertAdjacentHTML('beforeend',button('workFolder','Open folder','folder-open','soft'))
            on('workFolder',ui.folder)
        }).catch(error)
    }
    function scenes(){
        const {m,o}=ctx(),list=o.scenes||[]
        const opts=kinds.filter(([k])=>k==='cards'?!!o.short:k==='game'?o.short?.id==='stream':k!=='source'||o.sources?.length)
        body().innerHTML='<div class="row workAdd">'+select('kind','',opts,'title')+button('addScene','Add scene','plus','primary')+'</div>'+
            (!list.length?'<div class="workEmpty">'+icon('layers')+'<h3>Add a scene at the playhead</h3><p>Choose a title, quote or visual effect. Use Images to highlight a line in a screenshot.</p></div>':'')+
            '<div class="workItems">'+list.map((s,i)=>{
                const t=editTime(o,s.start),title=kinds.find(([k])=>k===s.kind)?.[1]||'Scene'
                const label=s.text||o.sources?.find(r=>r.id===s.asset)?.label||title
                return '<div class="workItem"><button data-item="'+i+'"><span>'+(t===null?'Cut':time(t))+'</span><b>'+esc(label)+'<small>'+title+' · '+(s.end-s.start).toFixed(1)+'s</small></b></button>'+smallButton('delScene'+i,'Remove scene','trash-2')+'</div>'
            }).join('')+'</div>'+
            select('presenter','Round presenter',[['auto','Detect face'],['left','Left'],['right','Right'],['off','Off']],o.speaker||'auto')+
            button('findFaces',m.faces?'Refresh face framing':'Find speaker on this PC','scan-face')+
            (m.faces?'<small>'+m.faces.length+' location samples. No identities are stored.</small>':'')
        on('addScene',()=>editScene($('kind').value))
        $('presenter').onchange=e=>commit({...o,speaker:e.target.value})
        on('findFaces',async()=>{
            try{
                await ui.analyze({speech:false,faces:true,force:true})
                if(o.short)change({...o,autoFace:true},true)
                open('scenes')
            }catch(e){ui.fail(e)}
        })
        for(const [i,s] of list.entries()){
            body().querySelector('[data-item="'+i+'"]').onclick=()=>editScene(s.kind,i)
            on('delScene'+i,()=>commit({...o,scenes:list.filter((_,j)=>i!==j)}))
        }
    }
    function editScene(kind,index=-1,asset){
        const {m,o,position}=ctx(),existing=o.scenes?.[index]
        const d=lengthOf(o.cuts)
        initial={...o,scenes:(o.scenes||[]).filter((_,i)=>i!==index)}
        draft=existing?structuredClone(existing):ui.freshScene(o,kind,position)
        delete draft.generatedChapter
        if(kind==='source')draft.asset=asset||draft.asset||o.sources?.[0]?.id
        if(kind==='cards')draft.examples||=[.12,.39,.64,.88].map(t=>locate(o.cuts,t*d))
        const mark=kind==='source',target=['focus','detail'].includes(kind),title=kinds.find(([k])=>k===kind)?.[1]
        body().innerHTML='<div class="line">'+smallButton('backScenes','Back to scenes','chevron-left')+'<h3>'+title+'</h3>'+button('commitScene','Save','check','primary')+'</div>'+
            '<div class="workPair">'+number('sceneStart','Start (seconds)',clockAt(o.cuts,draft.start),0,Math.max(0,d-.02))+number('sceneLength','Duration',clockAt(o.cuts,draft.end)-clockAt(o.cuts,draft.start),.02,d)+'</div>'+
            (mark?select('scenePlacement','Display',[['fit','Fit photo'],['fill','Fill frame'],['overlay','Inset'],['document','Document with credit']],draft.presentation||'document'):'')+
            (target?'<small>Click the source to position the effect.</small><canvas id="focusTarget"></canvas>'+number('sceneScale','Magnification',draft.scale||1.37,1,3,.01):
                mark?select('sceneSource','Image',o.sources.map(x=>[x.id,esc(x.label||'Image')]),draft.asset)+'<small>Drag across a line to animate its highlight.</small><div class="markBox"><img id="sceneImage" draggable="false"><i hidden id="sceneMark"></i></div>'+button('clearMark','Clear highlight','eraser'):
                kind==='cards'?'<p>Frames come from the recording. Add two or more images to use them instead.</p>':
                kind==='game'?'<p>The full game stays visible below the action.</p>':
                field('sceneText',kind==='stat'?'Number':'Text',draft.text,kind==='quote'?220:100)+
                (kind==='chapter'?'<div class="workPair">'+number('sceneNo','Chapter',draft.number||1,1,99,1)+number('sceneTotal','Of',draft.total||1,1,99,1)+'</div>':'')+
                (['stat','title'].includes(kind)?field('sceneSub','Subtitle',draft.subtitle,100):'')+
                (['stat','quote'].includes(kind)?field('sceneLabel','Source label',draft.label,100):''))+
            '<small id="sceneWarning"></small>'
        on('backScenes',()=>show('scenes'))
        const revise=(seeking=false)=>{
            const t=clamp(+$('sceneStart').value,0,d-.02),span=clamp(+$('sceneLength').value,.02,d)
            Object.assign(draft,sourceRange(o,t,span))
            if(mark){
                if($('scenePlacement').value==='document')delete draft.presentation
                else draft.presentation=$('scenePlacement').value
                draft.start=sourceAt(o.cuts,t)
                draft.end=sourceAt(o.cuts,Math.min(t+span,d),true)
            }
            if($('sceneText'))draft.text=$('sceneText').value.trim()
            if($('sceneSub'))draft.subtitle=$('sceneSub').value.trim()
            if($('sceneLabel'))draft.label=$('sceneLabel').value.trim()
            if(target)draft.scale=clamp(+$('sceneScale').value,1,3)
            if(kind==='chapter'){
                draft.number=clamp(Math.round(+$('sceneNo').value),1,99)
                draft.total=clamp(Math.round(+$('sceneTotal').value),draft.number,99)
            }
            preview=ui.withScene(initial,draft)
            const messages=[]
            const visible=clockAt(o.cuts,draft.end)-clockAt(o.cuts,draft.start)
            if(visible<span-.002)messages.push('Actual duration '+visible.toFixed(2)+'s.')
            if(preview.scenes.length<=initial.scenes.length)messages.push('Saving replaces overlapping scenes. Undo restores them.')
            $('sceneWarning').textContent=messages.join(' ')
            if(seeking)jump(clockAt(o.cuts,draft.start)+Math.min(visible*.62,1.2))
            update()
        }
        for(const el of body().querySelectorAll('input'))el.oninput=()=>revise(['sceneStart','sceneLength'].includes(el.id))
        if(mark){
            const img=$('sceneImage'),box=$('sceneMark')
            const layout=()=>{
                const plain=['fit','document'].includes($('scenePlacement').value)
                $('clearMark').hidden=img.parentElement.hidden=img.parentElement.previousElementSibling.hidden=!plain
            }
            $('scenePlacement').onchange=()=>{layout();revise()}
            layout()
            function drawMark(){
                if(!draft?.mark){box.hidden=true;return}
                const [l,t,r,b]=draft.mark;box.hidden=false
                box.style.cssText='left:'+l*100+'%;top:'+t*100+'%;width:'+(r-l)*100+'%;height:'+(b-t)*100+'%'
            }
            img.src=sourceURL(m,o,draft.asset)
            img.onload=drawMark;drawMark()
            $('sceneSource').onchange=e=>{
                draft.asset=e.target.value;img.src=sourceURL(m,o,draft.asset)
                delete draft.mark;drawMark();revise()
            }
            img.onpointerdown=e=>{
                e.preventDefault();img.setPointerCapture(e.pointerId)
                const r=img.getBoundingClientRect()
                const xy=ev=>[clamp((ev.clientX-r.x)/r.width,0,1),clamp((ev.clientY-r.y)/r.height,0,1)]
                const [a,b]=xy(e)
                img.onpointermove=ev=>{
                    const [x,y]=xy(ev)
                    if(Math.abs(a-x)>.012&&Math.abs(b-y)>.007){
                        draft.mark=[Math.min(x,a),Math.min(y,b),Math.max(x,a),Math.max(y,b)]
                        drawMark();revise()
                    }
                }
                img.onlostpointercapture=()=>{img.onpointermove=null}
            }
            on('clearMark',()=>{delete draft.mark;drawMark();revise()})
        }
        if(target){
            const c=$('focusTarget'),v=ctx().video
            c.width=480;c.height=Math.max(1,Math.round(480*m.h/m.w))
            function cursor(){
                if(!c.isConnected||!draft||v.readyState<2)return
                const g=c.getContext('2d')
                g.drawImage(v,0,0,c.width,c.height)
                g.beginPath();g.arc(c.width*draft.x,c.height*draft.y,12,0,Math.PI*2)
                g.lineWidth=4;g.strokeStyle='white';g.fillStyle='#794fffbd';g.fill();g.stroke()
            }
            c.onclick=e=>{
                const r=c.getBoundingClientRect()
                draft.x=clamp((e.clientX-r.left)/r.width,0,1);draft.y=clamp((e.clientY-r.top)/r.height,0,1)
                cursor();revise()
            }
            cursor();v.addEventListener('seeked',cursor,{once:true})
        }
        on('commitScene',()=>{
            revise()
            if($('sceneText')&&!draft.text)return error('Enter some text for this scene.')
            if(mark&&!draft.asset)return error('Choose an image first.')
            if(preview.scenes.length>200)return error('This project has reached 200 scenes.')
            if(kind==='title')Object.assign(preview,{journalTitle:draft.text,journalSub:draft.subtitle})
            commit(preview,'scenes')
        })
        revise(true)
        $('sceneText')?.focus()
    }

    function transcript(){
        const {m,o,position}=ctx(),list=cues(m,o),has=!!wordsFor(m,o).length,tall=o.ratio==='portrait'
        const need=has&&!list.length,pop=o.captionStyle==='popup'
        const slide=(key,name,min,max,value)=>'<label class="slider"><div class="line">'+name+'<span>'+value+'</span></div><input aria-label="'+name+'" type="range" data-caption="'+key+'" min="'+min+'" max="'+max+'" value="'+value+'"></label>'
        body().innerHTML='<div class="row">'+button('speechEdit',o.importedWords?'Use recording':m.words?'Transcribe again':'Transcribe','audio-lines',has?'soft':'primary')+
            button('subImport','Import SRT','file-up')+(has?button('saveSubs','SRT','download'):'')+'</div><input type="file" id="subFile" accept=".srt,.vtt" hidden>'+
            (has?toggle('showWords','Render captions in video',!!o.captions)+
            '<button id="popCaption" class="popPreset" aria-pressed="'+(pop&&!!o.captions)+'"><span>Aa</span><b>Pop-up</b><small>One word at a time</small>'+icon(pop&&o.captions?'check':'chevron-right')+'</button>'+
            '<details class="customSubs"><summary>Caption style</summary><div class="col">'+
            select('capStyle','Style',[['popup','Pop-up'],['clean','Clean'],['karaoke','Highlight'],['pulse','Pulse'],['impact','Impact']],o.captionStyle||(tall?'pulse':'clean'))+
            '<label class="line">'+(pop?'Word color':'Highlight color')+'<input type="color" id="capColor" value="'+(o.captionColor||(pop?'#ffffff':o.style==='journal'?'#52d9ae':'#ffe86c'))+'"></label>'+
            slide('captionSize','Text size (%)',45,180,o.captionSize||100)+slide('captionY','Top position (%)',5,95,o.captionY||(pop?58:tall?70:86))+
            (pop?'':slide('captionWords','Words per cue',1,14,o.captionWords||(tall?3:7)))+button('autoPosition','Auto position','move-vertical')+'</div></details>'+
            '<input id="findWords" type="search" placeholder="Search '+list.length+' lines" value="'+esc(phraseSearch)+'" aria-label="Find words in transcript"><div class="workItems" id="wordsPanel"></div><div class="line" id="wordPages"></div>':
            '<div class="workEmpty">'+icon('captions')+'<h3>No transcript yet</h3><p>'+(m.sound?'Vega can recognize speech on this PC.':'The recording has no audio.')+' Import a UTF-8 SRT or VTT file timed to the original recording.</p></div>')
        if(o.audioClips?.length){
            const tracks=o.audioClips.map((c,i)=>[String(i),esc(c.name)])
            const lastVoice=o.audioClips.findLastIndex(c=>!c.webBed&&!c.loop&&!c.muted)
            body().insertAdjacentHTML('afterbegin','<div class="col">'+select('captionTrack','Audio track',tracks,String(Math.max(0,lastVoice)))+
                button('autoVoice','Auto captions · Pop-up','captions','primary')+'</div>')
            on('autoVoice',async()=>{
                if(await ui.audioEdit(+$('captionTrack').value)){page=0;phraseSearch='';open('text')}
            })
        }
        if(!has){
            body().querySelector('.workEmpty').insertAdjacentHTML('beforebegin','<button id="generatePop" class="popPreset"><span>Aa</span><b>Pop-up</b><small>'+(m.sound?'Transcribe one word at a time':'Import timed words from SRT or VTT')+'</small>'+icon('chevron-right')+'</button>')
            on('generatePop',()=>{if($('autoVoice'))return $('autoVoice').click();requestPop=true;$(m.sound?'speechEdit':'subImport').click()})
        }
        $('speechEdit').disabled=!m.sound&&!o.importedWords
        on('speechEdit',async()=>{
            try{
                if(!o.importedWords){
                    if(has)await ui.snapshot()
                    await ui.analyze({speech:true,faces:false,force:true})
                }
                const next=requestPop?captionPreset(o,'popup'):{...o,captions:true}
                delete next.importedWords;delete next.corrections;delete next.voiceSource
                change(next,true);open('text')
                if(!m.words?.length)info('No speech detected. Try a subtitle file or set the language in Settings.')
            }catch(e){ui.fail(e)}
        })
        on('subImport',()=>$('subFile').click())
        $('subFile').onchange=async e=>{
            const file=e.target.files[0]
            if(!file)return
            try{
                if(file.size>4e6)throw Error('Choose a subtitle file under 4 MB.')
                const importedWords=parseSubs(await file.text(),m.duration)
                const next={...(requestPop?captionPreset(o,'popup'):o),importedWords,captions:true,corrections:{}}
                delete next.voiceSource
                requestPop=false
                page=0;phraseSearch=''
                commit(next);info('Loaded '+importedWords.length+' words from '+file.name+'. Timing follows your cuts.')
            }catch(err){error(err)}
        }
        if(!has)return
        on('saveSubs',()=>saveText('srt'))
        const apply=partial=>{
            change({...ctx().o,...partial},true)
            preview=null;update()
        }
        $('showWords').onchange=e=>{apply({captions:e.target.checked});show()}
        function style(value,expand){
            const now=ctx(),next=now.o.captionStyle===value?{...now.o,captions:true}:captionPreset(now.o,value)
            const list=cues(now.m,next),first=list.find(c=>c.end>now.position)||list[0]
            if(first&&(now.position<first.start||now.position>=first.end))jump(first.start+Math.min(.13,(first.end-first.start)/2))
            page=0
            commit(next);body().querySelector('details').open=expand
        }
        on('popCaption',()=>style('popup',pop))
        $('capStyle').onchange=e=>style(e.target.value,true)
        $('capColor').oninput=e=>{preview={...ctx().o,captionColor:e.target.value};update()}
        $('capColor').onchange=e=>apply({captionColor:e.target.value})
        on('autoPosition',()=>{const next={...ctx().o};delete next.captionY;commit(next);body().querySelector('details').open=true})
        for(const slider of body().querySelectorAll('[data-caption]')){
            const name=slider.dataset.caption
            slider.oninput=()=>{
                slider.previousElementSibling.querySelector('span').textContent=slider.value
                preview={...ctx().o,[name]:+slider.value};update()
            }
            slider.onchange=()=>{
                apply({[name]:+slider.value})
                if(name==='captionWords'){show();body().querySelector('details').open=true}
            }
        }
        const display=()=>{
            const results=list.filter(c=>c.text.toLowerCase().includes(phraseSearch.toLowerCase()))
            const count=Math.ceil(results.length/24)
            page=clamp(page,0,Math.max(0,count-1))
            const shown=results.slice(page*24,page*24+24)
            $('wordsPanel').innerHTML=shown.map((line,i)=>{
                const uncertain=line.words.some(w=>wordsFor(m,o)[w.i]?.[3]<.62&&!o.corrections?.[w.i])
                return '<div class="workItem phrase '+(position>=line.start&&position<=line.end?'current':'')+'"><button class="atTime" id="line'+i+'" title="Jump to line">'+time(line.start)+'</button><input aria-label="Line at '+time(line.start)+'" id="fix'+i+'" title="'+(uncertain?'Check recognition':'Edit text. Press Enter to save.')+'" class="'+(uncertain?'uncertain':'')+'" type="text" maxlength="150" value="'+esc(line.text)+'">'+smallButton('trimLine'+i,'Cut line from recording','scissors')+'</div>'
            }).join('')||'<p>'+(need?'The words are outside this edit.':'No lines found.')+'</p>'
            $('wordPages').innerHTML=count>1?smallButton('priorLine','Previous page','chevron-left')+'<span>Page '+(page+1)+' of '+count+'</span>'+smallButton('nextLine','Next page','chevron-right'):''
            if(count>1){
                $('priorLine').disabled=!page;$('nextLine').disabled=page>=count-1
                on('priorLine',()=>{page--;display();$('findWords').scrollIntoView()})
                on('nextLine',()=>{page++;display();$('findWords').scrollIntoView()})
            }
            for(const [i,line] of shown.entries()){
                const go=()=>jump(line.start+.4*(line.end-line.start))
                on('line'+i,go)
                const input=$('fix'+i)
                input.onfocus=go
                input.onkeydown=e=>{if(e.key==='Enter')input.blur()}
                input.onchange=()=>{
                    try{
                        const before=ctx().o
                        const next=correctLine(m,before,line,input.value)
                        change(next,true);input.className='';if(pop)show();update();info('Text updated. The original audio is unchanged.')
                    }catch(e){input.value=line.text;error(e)}
                }
                on('trimLine'+i,()=>{
                    const first=line.words[0],last=line.words.at(-1)
                    const next=trimTime(ctx().o,first.start,last.end)
                    if(!next)return error('Keep at least one clip in this edit.')
                    jump(first.start);commit(next);info('Removed this line from the edit. Undo restores the clip.')
                })
            }
        }
        if(!phraseSearch&&page===0)page=Math.floor(Math.max(0,list.findIndex(l=>l.end>position))/24)
        $('findWords').oninput=e=>{phraseSearch=e.target.value;page=0;display()}
        display()
    }

    function sources(){
        const {m,o}=ctx(),list=o.sources||[]
        focus=clamp(focus,0,Math.max(0,list.length-1))
        const item=list[focus]
        body().innerHTML='<div class="row">'+button('pickSource','Add images','image-plus','primary')+'</div>'+
            '<input hidden id="sourceFile" type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple>'+
            (list.length?'<div class="imageRack">'+list.map((s,i)=>'<button title="'+esc(s.label)+'" data-image="'+i+'" class="'+(i===focus?'chosen':'')+'"><img src="'+sourceURL(m,o,s.id)+'"></button>').join('')+'</div>'+
            field('sourceLabel','On-screen credit',item.label)+
            '<label class="shortField">Description for editing<textarea id="sourceNote" rows="3" maxlength="520" placeholder="What does this image show?">'+esc(item.note||'')+'</textarea></label>'+
            (item.creditURL?'<p class="sourceCredit">'+esc(item.license)+' · '+esc(item.creditURL)+'</p>':'')+
            '<div class="row">'+button('showSource','Insert at playhead','plus','primary')+button('forgetSource','Remove','trash-2')+'</div>':
            '<div class="workEmpty">'+icon('image')+'<h3>Add your own material</h3><p>Upload a screenshot, document excerpt or photo. Highlight the relevant line and give credit to the source.</p></div>')+
            '<small>Vega keeps images in this project. Journal can send descriptions to Codex only when you enable source notes in Auto edit.</small>'
        on('pickSource',()=>$('sourceFile').click())
        $('sourceFile').onchange=async e=>{
            const files=[...e.target.files]
            if(!files.length)return
            if(files.length+list.length>30)return error('Up to 30 source images per project.')
            const session=serial,added=[]
            $('pickSource').disabled=true
            try{
                for(const file of files){
                    const jpeg=await imageDataURL(file)
                    const r=await api('source-add',{id:m.id,jpeg})
                    added.push({...r,label:file.name.replace(/\.[^.]+$/,'').slice(0,110),note:''})
                }
                if(serial!==session||ctx().m.id!==m.id||!body())return
                const current=ctx().o
                focus=current.sources?.length||0
                commit({...current,sources:[...(current.sources||[]),...added]},'sources')
            }catch(e){error(e)}finally{if($('pickSource'))$('pickSource').disabled=false}
        }
        if(!item)return
        const save=()=>{
            const before=ctx().o
            const next={...before,sources:before.sources.map(s=>s.id===item.id?{...s,label:$('sourceLabel').value,note:$('sourceNote').value}:s)}
            change(next,true);update()
        }
        $('sourceLabel').onchange=save;$('sourceNote').onchange=save
        for(const b of body().querySelectorAll('[data-image]'))b.onclick=()=>{focus=+b.dataset.image;show()}
        on('showSource',()=>editScene('source',-1,item.id))
        on('forgetSource',()=>{
            const current=ctx().o
            commit({...current,sources:current.sources.filter(s=>s.id!==item.id),scenes:(current.scenes||[]).filter(s=>s.asset!==item.id)})
            info('Removed from this edit. Undo restores the image and its scenes.')
        })
    }
    function chapters(){
        const {m,o,position}=ctx(),list=o.chapters||[]
        body().innerHTML=field('chapterName','New chapter at '+time(position),'',125)+
            '<div class="row">'+button('addChapter','Add chapter','plus','primary')+button('suggest','Suggest','sparkles')+(list.length?button('saveChapters','TXT','download'):'')+'</div>'+
            (o.style==='journal'?toggle('cardsOn','Animate chapter cards',o.chapterCards!==false):'')+
            '<div class="workItems">'+list.map((c,i)=>{
                const t=editTime(o,c.start)
                return '<div class="workItem phrase"><button class="atTime" id="chapter'+i+'">'+(t===null?'Cut':time(t))+'</button><input type="text" id="renameChapter'+i+'" maxlength="126" aria-label="Chapter title" value="'+esc(c.title)+'">'+smallButton('delChapter'+i,'Remove chapter','trash-2')+'</div>'
            }).join('')+'</div><small>Start with a chapter at 00:00. The exported text follows your final timeline and omits cut chapters.</small>'
        const persist=next=>{
            if(next.length>100)return error('Up to 100 chapters per edit.')
            commit(journalChapters({...o,chapters:next.sort((a,b)=>a.start-b.start)}))
        }
        on('addChapter',()=>{
            const name=$('chapterName').value.trim()
            if(!name)return error('Enter a chapter title.')
            const start=locate(o.cuts,Math.min(ctx().position,Math.max(0,lengthOf(o.cuts)-.04)))
            if(list.some(c=>inCut(o,c.start)&&Math.floor(clockAt(o.cuts,c.start))===Math.floor(clockAt(o.cuts,start))))return error('There is already a chapter at this second.')
            persist([...list,{start,title:name}])
        })
        on('suggest',()=>{
            const auto=suggestChapters({...m,importedWords:o.importedWords,corrections:o.corrections},o)
            if(!auto.length)return error('Add a transcript in Captions to suggest chapters.')
            persist([...list,...auto.filter(c=>!list.some(s=>Math.abs(s.start-c.start)<2))])
        })
        if($('cardsOn'))$('cardsOn').onchange=e=>commit(journalChapters({...o,chapterCards:e.target.checked}))
        if(list.length)on('saveChapters',()=>saveText('chapters'))
        for(const [i,c] of list.entries()){
            on('chapter'+i,()=>jump(clockAt(o.cuts,c.start)))
            $('renameChapter'+i).onchange=e=>{
                const title=e.target.value.trim()
                if(title)persist(list.map((s,j)=>j===i?{...s,title}:s))
                else e.target.value=c.title
            }
            on('delChapter'+i,()=>persist(list.filter((_,j)=>i!==j)))
        }
    }
    function versions(){
        const {m,versions:list}=ctx()
        body().innerHTML=button('saveVersion','Save current version','bookmark-plus','primary')+
            '<small>Versions store edit settings and share the original video. Vega saves the current edit before restoring another.</small>'+
            '<div class="workItems">'+list.map((key,i)=>'<div class="workItem"><b>'+new Date(Number(key.slice(2))).toLocaleString('en-GB')+'</b>'+button('loadVersion'+i,'Restore','history')+'</div>').join('')+'</div>'
        on('saveVersion',async()=>{
            try{await ui.snapshot();show('versions');info('Version saved.')}catch(e){error(e)}
        })
        for(const [i,key] of list.entries())on('loadVersion'+i,async()=>{
            try{
                const id=m.id
                const r=await api('restore',{id,key})
                if(ctx().m.id!==id||!body())return
                await ui.snapshot()
                if(ctx().m.id===id&&body()){commit(r.edit);info('Restored. Your previous edit is saved.')}
            }catch(e){error(e)}
        })
    }
    return {open,update}
}
