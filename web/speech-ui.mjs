import {audioItems} from './mixer.mjs'
export const speechPrompt=s=>/edl_spans\.json/i.test(s)&&/hyperframes/i.test(s)&&/субтитры|captions/i.test(s)
export function parseSpeech(s){
    const lang=s.match(/язык речи\s*:\s*([a-z]{2})/i)?.[1]?.toLowerCase()||'ru'
    return {lang,density:/плотность\s*:\s*естествен/i.test(s)?'natural':'tight',
        captions:/субтитры\s*:\s*нигде/i.test(s)?'off':/субтитры\s*:\s*везде/i.test(s)?'all':/субтитры\s*:\s*(?:pop-?up|по слову)/i.test(s)?'popup':'spot',
        fillers:/слова-паразиты\s*:\s*убрать/i.test(s)?'remove':'keep',
        gap:Number(s.match(/музыка\s*:\s*[^\n\d]*(13|15|17)/i)?.[1])||15,
        accent:s.match(/акцент\s*:\s*(#[a-f0-9]{6})/i)?.[1]||'#c8623c'}
}
const steps=n=>'<div class="voiceSteps">'+['Settings','Takes & text','Preview'].map((s,i)=>'<span class="'+(n===i?'now':n>i?'done':'')+'">'+(i+1)+' · '+s+'</span>').join('')+'</div>'
export function speechStudio(ui){
    const {$,task,popup,on,select,toggle,button,esc,context,pause,notify,fail,time}=ui
    const act=(action,extra={},label='Speech edit')=>{
        const {m,o}=context()
        return task('speech-edit',{id:m.id,edit:o,action,...extra},label)
    }
    const click=(id,fn)=>on(id,async()=>{
        try{await fn()}catch(e){
            if(/cancel/i.test(e.message))notify('Cancelled. Your source is unchanged.')
            else fail(e)
        }
    })
    const show=(title,html,cls='')=>{
        popup(title,html)
        $('dialog').className='voiceDialog '+cls
    }
    function releaseOnClose(video){
        const dialog=$('dialog')
        // A progress dialog can queue its close event before the next dialog opens.
        const cleanup=()=>{
            if(dialog.open&&video.isConnected)return
            dialog.removeEventListener('close',cleanup)
            video.pause();video.removeAttribute('src');video.load()
        }
        dialog.addEventListener('close',cleanup)
    }
    const original=()=>'<video class="voiceSource" id="takeVideo" preload="metadata" controls playsinline src="/file/'+context().m.id+'/source.mp4"></video>'
    function open(options,returned=false){
        const ctx=context()
        if(!ctx)return
        const {o,m}=ctx
        pause()
        if(!m.sound||m.blank){
            show('Speech edit','<p>Choose a recording with spoken audio. To add text to a silent video, open Captions and import an SRT or VTT file.</p>'+button('voiceSubs','Open Captions','captions','primary'))
            on('voiceSubs',ui.captions);return
        }
        const current=o.speech?.settings,settings=options||current||parseSpeech('')
        const tracks=audioItems(o).filter(c=>!c.muted)
        const validColor=/^#[a-f\d]{6}$/i.test(settings.accent)?settings.accent:'#c8623c'
        const music=tracks.length?select('voiceGap','Music under speech',[[13,'Louder · 13 dB'],[15,'Balanced · 15 dB'],[17,'Softer · 17 dB']],settings.gap)+
            toggle('voiceDrop','Sync the first track to the last phrase',settings.sync!==false):
            '<small>No background music. Add a track from Audio in the editor to mix it with the voice.</small>'
        show('Speech edit',steps(0)+'<p>Pick the best takes and tighten pauses. Review the cuts and graphic text before anything changes.</p>'+
            '<section class="voiceBlock">'+select('voiceLang','Spoken language',[['ru','Russian'],['en','English'],['uk','Ukrainian'],['auto','Detect'],['es','Spanish'],['de','German'],['fr','French'],['pt','Portuguese']],settings.lang)+
            select('voicePace','Pacing',[['tight','Tight · 50 ms'],['natural','Natural · 220 ms']],settings.density)+
            select('voiceCaps','Captions',[['spot','Key phrase'],['popup','Pop-up · One word'],['all','Every phrase'],['off','Off']],settings.captions)+
            select('voiceFiller','Filler words',[['keep','Keep'],['remove','Remove isolated fillers']],settings.fillers)+
            '<label class="line">Graphic accent<input id="voiceAccent" type="color" value="'+validColor+'"></label>'+music+'</section>'+
            '<section class="voiceBlock">'+toggle('voiceAI','Ask Astra to compare takes',false)+
            '<small id="voicePrivacy">All analysis stays on this PC.</small><textarea id="voiceBrief" maxlength="1800" placeholder="What should the edit focus on?" rows="2" hidden></textarea></section>'+
            (current||returned?'<div class="row">'+button('voiceLast','Review previous takes','list-video')+(current?button('voiceRender','Preview edit','play'):'')+'</div>':'')+
            button('voiceStart',current?'Analyze again':'Analyze takes','audio-lines',current?'soft':'primary'),'voiceSetup')
        $('voiceAI').onchange=e=>{
            $('voiceBrief').hidden=!e.target.checked
            $('voicePrivacy').textContent=e.target.checked?'Sends your transcript, timings, edit settings and notes to Astra via Codex. Video stays on this PC.':'All analysis stays on this PC.'
        }
        if($('voiceLast'))click('voiceLast',async()=>review(await act('review',{recent:returned})))
        if($('voiceRender'))click('voiceRender',preview)
        click('voiceStart',async()=>{
            const value=id=>$(id).value
            const settings={lang:value('voiceLang'),density:value('voicePace'),captions:value('voiceCaps'),fillers:value('voiceFiller'),
                accent:value('voiceAccent'),gap:+$('voiceGap')?.value||15,sync:!!$('voiceDrop')?.checked,assist:$('voiceAI').checked,
                notes:$('voiceAI').checked?value('voiceBrief'):'',effort:ui.effort()}
            review(await act('prepare',{settings},'Analyzing takes'))
        })
    }
    function review(plan){
        const {groups,words,options}=plan
        const kinds=[['none','No graphic'],['panel','Side panel'],['impact','Full screen']]
        if(options.captions==='spot')kinds.push(['caption','Key phrase'])
        const rows=groups.map((g,i)=>{
            const controls=select('graphic-'+i,'Graphic',kinds,g.graphic)+
                '<div id="art-'+i+'" class="takeText">'+
                '<label>Headline<input id="headline-'+i+'" maxlength="94" value="'+esc(g.headline)+'"></label>'+
                '<label id="detailRow-'+i+'">Detail<input id="detail-'+i+'" maxlength="135" value="'+esc(g.detail)+'" placeholder="Optional"></label>'+
                '<div class="row"><label>On the word<input id="anchor-'+i+'" maxlength="64" value="'+esc(g.anchor)+'"></label>'+
                select('side-'+i,'Side',[['left','Left'],['right','Right']],g.side)+'</div></div>'
            return '<article class="takeRow" data-take="'+i+'"><div class="line">'+
                '<label class="takeCheck"><input id="keep-'+i+'" type="checkbox" '+(g.keep?'checked':'')+'>Keep</label>'+
                button('hear-'+i,time(g.in)+' – '+time(g.out),'play')+'</div>'+
                '<p>'+esc(g.text||'Unrecognized sound')+'</p><small>'+esc(g.note)+'</small>'+
                (g.warning?'<small class="takeAlert">'+esc(g.warning)+'</small>':'')+
                (g.rejected.length?'<small>Alternatives · '+esc(g.rejected.join(' / '))+'</small>':'')+
                '<div class="takeGraphics">'+controls+'</div></article>'
        }).join('')
        show('Review takes',steps(1)+'<div class="voiceColumns"><div class="voiceLeft">'+original()+
            '<div class="voiceMeta" id="takeCount"></div><small>'+esc(plan.assist)+' · '+plan.longGaps.length+' long gaps</small>'+
            '<details><summary>Original transcript</summary><p>'+esc(words.map(w=>w[2]).join(' '))+'</p></details>'+
            '<small>Click a time to play the original. Uncheck a take to remove it. A version is saved before the edit is applied.</small></div>'+
            '<div class="takeList">'+rows+'</div></div><div class="row">'+button('voiceBack','Settings','chevron-left')+button('voiceApprove','Approve takes & text','check','primary')+'</div>','voiceReview')
        const video=$('takeVideo')
        releaseOnClose(video)
        let limit=null
        video.ontimeupdate=()=>{if(limit!==null&&video.currentTime>=limit){video.pause();limit=null}}
        function update(i){
            const item=$('keep-'+i).closest('article'),keep=$('keep-'+i).checked,type=$('graphic-'+i).value
            item.classList.toggle('excluded',!keep)
            item.querySelector('.takeGraphics').hidden=!keep
            $('art-'+i).hidden=type==='none'
            $('side-'+i).closest('label').hidden=type!=='panel'
            $('detailRow-'+i).hidden=type==='caption'
            $('takeCount').textContent=$('dialog').querySelectorAll('.takeCheck input:checked').length+' of '+groups.length+' takes selected'
            $('voiceApprove').disabled=!$('dialog').querySelector('.takeCheck input:checked')
        }
        groups.forEach((g,i)=>{
            $('keep-'+i).onchange=$('graphic-'+i).onchange=()=>update(i)
            on('hear-'+i,()=>{
                limit=g.out+.025
                video.currentTime=Math.max(0,g.in-.045)
                video.play().catch(()=>notify('Use Play to listen to the source.'))
            })
            update(i)
        })
        on('voiceBack',()=>{video.pause();open(options,true)})
        click('voiceApprove',async()=>{
            video.pause()
            const rows=groups.map((g,i)=>{
                const graphic=$('graphic-'+i).value
                return {id:g.id,keep:$('keep-'+i).checked,graphic,side:$('side-'+i).value,headline:$('headline-'+i).value.trim(),
                    detail:graphic==='caption'?'':$('detail-'+i).value.trim(),anchor:$('anchor-'+i).value.trim()}
            })
            const missing=rows.findIndex(r=>r.keep&&r.graphic!=='none'&&!r.headline)
            if(missing>=0){$('headline-'+missing).focus();notify('Add a headline or choose No graphic.');return}
            const before=context()
            $('voiceApprove').disabled=true
            await ui.snapshot()
            if(context()?.o!==before.o||!$('dialog').open||!$('voiceApprove'))return
            const result=await act('approve',{plan:plan.id,rows,confirmed:true},'Applying approved takes')
            if(context()?.o!==before.o)throw Error('The active edit changed. Reopen Speech edit.')
            ui.accept(result)
            notify(result.kept+' takes · '+time(result.duration)+' · Choose Preview to check the final mix.')
        })
    }
    async function preview(){
        pause()
        const result=await act('preview',{},'Preparing a checked preview')
        watch(result)
    }
    async function resume(){
        const before=context()
        try{watch(await act('resume',{},'Opening your preview'))}
        catch(e){if(context()?.o===before.o&&/preview|edit has changed/i.test(e.message))return preview();throw e}
    }
    function watch(data){
        const {id,qa,published}=data
        const {video,audio,transcript,check,silence}=qa
        const badge=qa.issues.length?'Review '+qa.issues.length+' item'+(qa.issues.length>1?'s':''):'Checks passed'
        const items=transcript.excerpts.map((e,i)=>'<button class="listenRow" data-listen="'+i+'"><b>'+time(e.start)+'</b><span>'+esc(e.text||'No speech detected')+'</span><small>'+(e.match?'Match':'Review')+'</small></button>').join('')
        show('Review preview',steps(2)+'<div class="voiceColumns"><div class="voiceLeft"><video id="voicePlayer" class="voiceSource" controls playsinline preload="auto" src="/speech-preview/'+id+'"></video>'+
            '<small>'+video.w+' × '+video.h+' · '+qa.rate.label+' fps · '+time(video.duration)+' · '+video.frames+' frames</small>'+
            '<small>Saving uses this exact video. To change it, return to the editor and make another preview.</small></div>'+
            '<section class="takeList"><div class="voiceBlock"><h3>'+badge+'</h3><div class="voiceStats"><p>Voice gaps<b>'+silence.totalMs+' ms</b></p><p>Longest pause<b>'+silence.longestMs+' ms</b></p><p>Mix<b>'+audio.loudness+' LUFS</b></p><p>Peak<b>'+audio.peak+' dBTP</b></p></div>'+
            '<small>HyperFrames · '+check.sections.length+' checks · '+check.count+' findings</small>'+
            '<small>'+transcript.master+' words · '+transcript.mismatches+' flagged excerpts</small>'+
            qa.issues.map(s=>'<small class="takeAlert">'+esc(s)+'</small>').join('')+
            check.findings.slice(0,5).map(f=>'<small>'+esc(f.message)+'</small>').join('')+
            '</div><h3>Listen to the edit</h3>'+items+'</section></div>'+
            '<div class="row">'+button('voiceReturn','Back to edit','chevron-left')+button('voiceSave',published?'Open Exports':'Approve & save master',published?'folder-open':'download','primary')+'</div>','voiceReview voiceWatch')
        const player=$('voicePlayer')
        for(const b of $('dialog').querySelectorAll('[data-listen]'))b.onclick=()=>{
            player.currentTime=transcript.excerpts[+b.dataset.listen].start
            player.play().catch(()=>notify('Press Play to hear the preview.'))
        }
        releaseOnClose(player)
        const publish=$('voiceSave')
        if(!published){
            publish.disabled=player.readyState<2
            player.onloadeddata=()=>{publish.disabled=false}
            player.onerror=()=>{publish.disabled=true;notify('Preview unavailable. Go back to the editor and generate it again.')}
        }
        on('voiceReturn',()=>$('dialog').close())
        click('voiceSave',async()=>{
            if(published)return ui.folder()
            player.pause()
            const {file}=await act('publish',{preview:id,confirmed:true},'Saving approved master')
            ui.exported()
            show('Master saved','<p>'+esc(file)+'</p><small>The editable project, transcripts, cut list and checks are in the same Speech folder.</small>'+button('speechFolder','Open Exports','folder-open','primary'))
            on('speechFolder',ui.folder)
        })
    }
    return {open,preview,resume}
}
