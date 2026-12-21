import {clamp,clockAt,lengthOf,locate,draw,dimensions,reviewFrames} from './engine.mjs'
import {editorBrief} from './creator.mjs'
import {imageDataURL,trimTime} from './editing.mjs'
import {wordsFor} from './transcript.mjs'

// Findings use edited time. Only create a reversible change inside a single clip.
export function correction(m,o,finding,matched){
    if(!matched||!m||!o||!['focus','trim'].includes(finding.action))return {}
    const d=lengthOf(o.cuts)
    const {start,end}=finding
    if(!Number.isFinite(start)||!Number.isFinite(end)||end-start<.22||start<0||end>d+.0001)return {}
    const a=locate(o.cuts,start),clip=o.cuts.find(([l,r])=>a>=l&&a<r)
    if(!clip)return {}
    const b=Math.min(clip[1],a+(end-start))
    if(b-a+.001<end-start)return {reason:'The suggestion crosses a clip boundary. Check it by hand.'}
    if(o.scenes?.some(s=>s.start<b&&s.end>a))return {reason:'An existing scene uses this interval. Check it in Scenes.'}
    if(finding.action==='focus'){
        if(![finding.x,finding.y,finding.scale].every(Number.isFinite)||b-a<.45||b-a>14||o.zooms.length>=1000)return {}
        if(o.short?.id==='stream')return {reason:'This template uses a second view of the game. Adjust the crop in Shorts.'}
        if(o.zooms.some(([l,r])=>l<b&&r>a))return {reason:'There is already a zoom here. Inspect the camera move first.'}
        const zoom=[a,b,clamp(finding.x,0,1),clamp(finding.y,0,1),clamp(finding.scale,1.1,2.2),'manual']
        return {edit:{...o,zooms:[...o.zooms,zoom].sort((a,b)=>a[0]-b[0])},label:'Add zoom',at:start+(end-start)*.55}
    }
    if(!m.sound||!m.audio?.length||b-a>Math.min(d*.15,5))return {reason:'This cut needs a manual check.'}
    const bins=m.audio.slice(Math.floor(a*4),Math.ceil(b*4))
    if(!bins.length||bins.some(n=>n>.004)||wordsFor(m,o).some(([l,r])=>l<b+.14&&r>a-.14))return {reason:'Speech or sound is close to this cut. Listen before trimming.'}
    if(m.clicks.some(([t])=>t>=a&&t<=b)||m.marks.some(t=>t>=a&&t<=b)||o.chapters?.some(c=>c.start>=a&&c.start<=b)||
        o.sounds?.some(c=>c.start>=a&&c.start<=b)||o.zooms.some(([l,r])=>l<b&&r>a)||m.motion.slice(Math.floor(a*2),Math.ceil(b*2)).some(n=>n>.055))
        return {reason:'An action or a marker falls inside this cut. Check it by hand.'}
    const cut=trimTime(o,start,end)
    if(!cut||lengthOf(cut.cuts)<d*.84)return {}
    return {edit:cut,label:'Trim '+(end-start).toFixed(2)+'s',at:Math.max(0,start-.14)}
}
export function retentionTools(ui){
    const {$,on,profiles,popup,task,esc,button,picker,select,toggle,icon,context,pause,seek,time,notify}=ui
    let recent,token=0
    function open({points=[],seconds=0,title='',file}={}){
        pause()
        const active=context(),d=active?lengthOf(active.o.cuts):0
        let chart=null
        const session=++token,curve=points.length>=2,profile=profiles.active()
        const hasWords=active&&wordsFor(active.m,active.o).length
        const canMatch=d&&(!seconds||Math.abs(d-seconds)<Math.max(.6,d*.006))
        popup('Review retention','<div class="col" id="reviewSetup">'+
            (curve?'<b>'+esc(title||'Retention')+' · '+points.length+' points</b>':'')+
            (curve?'':'<input type="file" accept="image/png,image/jpeg,image/webp" id="pickChart" hidden><button class="dropbox" id="chooseChart">'+icon('chart-spline')+'Choose a retention screenshot<small>PNG, JPG or WebP</small></button><img hidden id="chartThumb" alt="Selected retention graph">')+
            (active?'<div class="graphLink">'+toggle('sameEdit','Use this edit · '+time(d,false),false)+'<p>'+esc(active.m.name)+'</p><small id="matchHint"></small></div>':'<small>Chart only. Open the matching video to preview suggested changes.</small>')+
            '<input id="chartLength" type="hidden" value="'+(seconds||0)+'">'+
            '<details class="extras"><summary>Review options</summary><div class="col"><textarea id="analysisSubject" maxlength="1300" rows="2" placeholder="Which moments should I examine?"></textarea>'+
            select('analysisLanguage','Write in',[['ru','Russian'],['en','English']],profile.language==='en'?'en':'ru')+picker.html()+
            (active?toggle('reviewFrames','Add sample frames',false)+(hasWords?toggle('reviewText','Add transcript',false):''):'')+
            toggle('reviewProfile','Include creator brief',false)+'</div></details>'+
            '<small>Codex will receive the '+(curve?'retention curve':'screenshot, including visible text')+', timing and options you choose.</small><small id="reviewWarning" role="alert"></small>'+
            button('runReview','Review graph','sparkles','primary')+'</div>')
        $('dialog').className='reviewSetup';picker.mount($('reviewSetup'))
        function match(){
            const len=+$('chartLength').value
            const compatible=d&&(!len||Math.abs(d-len)<Math.max(.6,d*.006))
            if(!compatible&&$('sameEdit'))$('sameEdit').checked=false
            if($('sameEdit')){
                $('sameEdit').disabled=!compatible
                const confirm=$('sameEdit').checked
                $('matchHint').textContent=!compatible?'The lengths differ. Review only.':confirm?'Review suggestions before applying. Vega saves a version before each change.':'Turn on if this is the published version. Otherwise Vega only reviews the graph.'
                for(const k of ['reviewFrames','reviewText'])if($(k)){
                    $(k).disabled=!confirm
                    if(!confirm)$(k).checked=false
                }
            }
        }
        if(active){$('sameEdit').onchange=match;$('chartLength').oninput=match;match()}
        if(!curve){
            on('chooseChart',()=>$('pickChart').click())
            $('dialog').onpaste=e=>{if($('pickChart')&&e.clipboardData.files.length){e.preventDefault();$('pickChart').onchange({target:{files:e.clipboardData.files}})}}
            const drop=$('chooseChart')
            drop.ondragover=e=>{e.preventDefault();e.stopPropagation()}
            drop.ondrop=e=>{e.preventDefault();e.stopPropagation();$('pickChart').files=e.dataTransfer.files;$('pickChart').dispatchEvent(new Event('change'))}
            $('pickChart').onchange=async e=>{
                const file=e.target.files[0]
                if(!file)return
                try{
                    const selected=await imageDataURL(file,1680)
                    if(session!==token||!$('chartThumb'))return
                    if($('sameEdit')){$('sameEdit').checked=false;match()}
                    chart=selected;$('chartThumb').src=chart;$('chartThumb').hidden=false
                    $('chooseChart').textContent='Choose another screenshot'
                    $('reviewWarning').textContent=''
                }catch(e){if($('reviewWarning'))$('reviewWarning').textContent=e.message}
            }
        }
        if(file&&$('pickChart'))$('pickChart').onchange({target:{files:[file]}})
        on('runReview',async()=>{
            if(!curve&&!chart){$('reviewWarning').textContent='Choose a graph first.';return}
            const seconds=clamp(+$('chartLength').value||($('sameEdit')?.checked?d:0),0,43200)
            const matched=!!(canMatch&&$('sameEdit')?.checked)
            const payload={points,chart,seconds,matched,language:$('analysisLanguage').value,request:$('analysisSubject').value,
                creator:$('reviewProfile').checked?editorBrief(profile):null,...picker.body()}
            if(matched)Object.assign(payload,{id:active.m.id,edit:active.o,frames:$('reviewFrames').checked,speech:!!$('reviewText')?.checked})
            try{
                const report=await task(matched?'review':'review-chart',payload,'Reviewing audience retention')
                if(token!==session)return
                recent={report,fraction:!matched&&!seconds,original:active?.o,id:active?.m.id}
                $('dialog').addEventListener('close',function clear(){
                    if(!$('dialog').open){recent=null;$('dialog').removeEventListener('close',clear)}
                })
                results()
            }catch(e){ui.fail(e)}
        })
    }
    function video(){
        pause()
        const current=context()
        if(!current)return notify('Open a project first.')
        const {o,m}=current,d=lengthOf(o.cuts),profile=profiles.active(),model=ui.watcher
        const fps=ui.prefs.fps===60?60:30
        const speech=m.sound||wordsFor(m,o).length
        popup('Review video','<div class="col" id="watchSetup"><div class="graphLink"><b>'+esc(m.name)+'</b><p>'+time(d,false)+' · '+o.cuts.length+' clip'+(o.cuts.length>1?'s':'')+'</p></div>'+
            '<p>Check the opening, pacing, framing, text and ending. Preview suggested changes before applying them.</p>'+
            select('watchDepth','Frame sampling',[['balanced','Balanced'],['detailed','Detailed']],'balanced')+
            '<small id="watchCount"></small>'+model.html()+
            (speech?toggle('watchSpeech',wordsFor(m,o).length?'Include transcript':'Transcribe locally and include text',false):'')+
            '<details class="extras"><summary>Review options</summary><div class="col"><textarea id="watchFocus" maxlength="1300" rows="2" placeholder="What should the reviewer look for?"></textarea>'+
            select('watchLanguage','Write in',[['ru','Russian'],['en','English']],profile.language==='en'?'en':'ru')+
            toggle('watchProfile','Include creator brief',false)+'</div></details>'+
            '<small>Codex receives sampled frames from this edit, including visible text, timing, audio levels and the options selected above. No audio or video file is uploaded.</small>'+
            button('runWatch','Send frames for review','scan-eye','primary')+'</div>')
        $('dialog').className='reviewSetup'
        model.mount($('watchSetup'))
        const update=()=>{
            const count=reviewFrames(m,o,$('watchDepth').value,fps).length
            const passes=Math.ceil(count/60)
            $('watchCount').textContent=count+' frames across the full edit · '+(passes===1?'1 Codex request':(passes+1)+' Codex requests')
        }
        $('watchDepth').onchange=update;update()
        on('runWatch',async()=>{
            const data={id:m.id,edit:o,frames:true,fps,depth:$('watchDepth').value,language:$('watchLanguage').value,
                request:$('watchFocus').value,speech:!!$('watchSpeech')?.checked,creator:$('watchProfile').checked?editorBrief(profile):null,...model.body()}
            try{
                if(data.speech&&!wordsFor(m,o).length)await ui.runAnalysis({speech:true,lang:ui.prefs.language==='auto'?profile.language||'auto':ui.prefs.language})
                const report=await task('critique',data,'Reviewing video')
                recent={report,fraction:false,original:o,id:m.id}
                results()
            }catch(e){ui.fail(e)}
        })
    }
    function scorecard(r){
        const labels={hook:'Opening',clarity:'Clarity',pace:'Pace',legibility:'Text',ending:'Ending'}
        return '<div class="reviewHero"><b>'+esc(r.score)+'/10</b><div>Editorial score<small>'+r.coverage.frames+' frames · '+time(r.coverage.to,false)+' · '+(r.coverage.transcript?'Transcript included':'Visual review')+'</small></div></div>'+
            '<div class="critiqueScores">'+Object.entries(labels).map(([k,title])=>'<div><b>'+esc(r.scores[k])+'</b><small>'+title+'</small></div>').join('')+'</div>'+
            '<div class="graphLink"><b>Keep</b><p>'+esc(r.strength)+'</p><b>Change first</b><p>'+esc(r.priority)+'</p></div>'
    }
    function results(){
        if(!recent)return
        const {report,id,original,fraction}=recent,active=context()
        const matched=!!(report.matched&&active&&active.m.id===id&&active.o===original)
        const stamp=t=>fraction?Math.round(t*10)/10+'%':time(t)
        const proposals=report.findings.map(f=>correction(active?.m,active?.o,f,matched))
        popup(report.type==='video'?'Video review':'Retention notes',(report.type==='video'?scorecard(report):'')+'<p class="reviewSummary">'+esc(report.summary)+'</p>'+
            '<small>'+(matched?'Preview a suggestion before applying it. Applying one changes the edit, so review the new version before making further changes.':'Read-only findings. No changes have been made to the video.')+'</small>'+
            '<div class="findings">'+report.findings.map((f,i)=>{
                const p=proposals[i]
                return '<article class="ideaCard"><b>'+stamp(f.start)+' – '+stamp(f.end)+'</b><h4>Observation</h4><p>'+esc(f.observation)+'</p><h4>Possible explanation</h4><p>'+esc(f.hypothesis)+'</p><h4>Try this</h4><p>'+esc(f.change)+'</p>'+
                    (p.reason?'<small>'+esc(p.reason)+'</small>':'')+(matched?button('inspect'+i,p.edit?'Preview change':'Inspect this moment','scan'):'')+'</article>'
            }).join('')+'</div>'+button('finishReview','Done','check','primary'))
        $('dialog').className='notesDialog'
        for(const [i,f] of report.findings.entries())if(matched)on('inspect'+i,()=>inspect(f,proposals[i]))
        on('finishReview',()=>$('dialog').close())
    }
    function inspect(f,p){
        const active=context()
        if(!active||active.o!==recent.original)return results()
        const {m,o,assets,video}=active
        pause()
        const duration=lengthOf(o.cuts)
        const start=clamp(f.start-.75,0,duration),end=clamp(f.end+.75,0,duration)
        let after=!!p.edit
        popup('Inspect suggestion','<div class="workPreview"><div><canvas id="checkFrame"></canvas></div></div>'+
            '<div class="row"><span id="checkTime"></span><input id="checkPos" type="range" min="'+start+'" max="'+end+'" step=".01" value="'+(p.at??f.start)+'" aria-label="Preview position"></div>'+
            (p.edit?'<div class="segment">'+button('originalView','Before','film','')+button('newView','Preview','sparkles','active')+'</div>':'')+
            '<p>'+esc(f.change)+'</p><small>'+(p.edit?'Vega will save a version before editing. You can also undo the change.':esc(p.reason||'Review only.'))+'</small>'+
            '<div class="row">'+button('allNotes','Findings','chevron-left')+(p.edit?button('applyFinding',p.label,'check','primary'):button('goFinding','Open in timeline','arrow-right','primary'))+'</div>')
        $('dialog').className='inspectDialog'
        const canvas=$('checkFrame')
        function paint(){
            if(!canvas.isConnected||video.readyState<2)return
            const opt=after?p.edit:o,[w,h]=dimensions(m,opt,620)
            canvas.width=w;canvas.height=h
            draw(canvas.getContext('2d'),video,m,opt,video.currentTime,assets)
        }
        function show(){
            const pos=+$('checkPos').value
            let at=pos
            if(after&&f.action==='trim'&&pos>=f.start){
                const remaining=Math.max(.01,end-f.start)
                at=Math.min(duration-.01,f.end+(pos-f.start)*(end-f.end)/remaining)
            }
            const source=locate(o.cuts,at)
            $('checkTime').textContent=time(clockAt((after?p.edit:o).cuts,source))
            seek(at);paint()
        }
        video.addEventListener('seeked',paint)
        const detach=()=>video.removeEventListener('seeked',paint)
        $('dialog').addEventListener('close',detach,{once:true})
        $('checkPos').oninput=show
        on('allNotes',()=>{detach();results()})
        if(!p.edit)on('goFinding',()=>{$('dialog').close();seek(f.start)})
        else{
            for(const id of ['originalView','newView'])on(id,()=>{
                after=id==='newView';$('originalView').classList.toggle('active',!after);$('newView').classList.toggle('active',after);show()
            })
            on('applyFinding',async()=>{
                if(context()?.o!==recent.original)return results()
                $('applyFinding').disabled=true
                try{
                    await ui.snapshot()
                    if(context()?.o!==recent.original||!$('applyFinding')||!$('dialog').open)return
                    $('dialog').close()
                    ui.change(p.edit)
                    seek(Math.max(0,f.start-.45))
                    recent=null
                    notify('Applied · Undo or open Scenes → Versions to restore the previous cut.')
                }catch(e){ui.fail(e)}
            })
        }
        show()
    }
    return {open,video}
}
