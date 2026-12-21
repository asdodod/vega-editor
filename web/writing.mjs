import {editorBrief} from './creator.mjs'
import {clamp} from './engine.mjs'
import {revealGrid} from './spring.mjs'
const emptyBeat=(seconds=5)=>({seconds,heading:'',voice:'',shot:'',sound:''})
const total=script=>script.beats.reduce((n,b)=>n+b.seconds,0)
const minute=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')
export function scriptText(script){
    const text=[script.title,script.promise,'',script.alternate?'Alternate opening\n'+script.alternate:'']
    let sum=0
    for(const beat of script.beats){
        const t=minute(sum)
        sum+=beat.seconds
        text.push('',t+' – '+minute(sum)+'   '+beat.heading,beat.voice,'Shot   '+beat.shot,'Audio   '+beat.sound)
    }
    return [...text,'','Shoot list',...script.shootList.map(x=>'• '+x)].join('\n')
}
export function editorPlan(script){
    // Distribute the director's context evenly so the ending is never silently lost.
    const intro='Edit around the following proposed story. Use only material present in the recording. The timings are goals, not source timestamps.\n'+script.title.slice(0,170)+'\n'+script.promise.slice(0,310)
    const budget=Math.min(1100,Math.floor((5090-intro.length)/Math.max(1,script.beats.length)))
    return [intro,...script.beats.map(b=>[Math.round(b.seconds)+'s',b.heading.slice(0,Math.floor(budget*.18)),b.voice.slice(0,Math.floor(budget*.34)),b.shot.slice(0,Math.floor(budget*.29)),b.sound.slice(0,Math.floor(budget*.19))].join(' · ').slice(0,budget))].join('\n')
}
export function writing(ui){
    const {$,api,task,popup,button,esc,select,toggle,picker,on,profiles,notify,folder,context,pause,icon}=ui
    const dialog=$('dialog')
    let profile,storage,s,shared=false
    const label=(key,text,value,lines=2,limit=1400)=>'<label class="shortField">'+text+'<textarea id="'+key+'" rows="'+lines+'" maxlength="'+limit+'">'+esc(value||'')+'</textarea></label>'
    const keys=['promise','firstFrame','test','payoff','fit','missing']
    const labels=['Viewer question','First frame','Test','Payoff','Why it fits','Still needed']
    function open(){
        pause();profile=profiles.active();shared=false
        storage='vega.writing.'+profile.id
        let saved
        try{saved=JSON.parse(localStorage.getItem(storage))}catch{}
        s={format:'short',language:({ru:'Russian',en:'English',uk:'Ukrainian',es:'Spanish',de:'German',fr:'French',pt:'Portuguese'})[profile.language]||'Russian',subject:'',duration:35,style:'natural',archive:[],...saved}
        if(!s.concepts?.length)s.concepts=[]
        start()
    }
    function persist(){
        try{localStorage.setItem(storage,JSON.stringify(s))}
        catch{const message=$('draftState');if(message)message.textContent='Local storage is full. Save a text copy.'}
    }
    function shell(name,html){
        popup(name,html)
        dialog.className='writingDialog';dialog.scrollTop=0
    }
    function start(message=''){
        const brief=profile.makes||profile.audience||profile.needs
        const isLong=s.format==='long'
        shell('Ideas & scripts','<div class="writeSplit"><section class="col briefPanel">'+
            '<div class="line"><h3>'+esc(profile.name)+'</h3>'+button('manualScript','Blank script','file-pen-line')+'</div>'+
            label('subject','What do you want to make?',s.subject,4)+
            '<div class="row">'+select('writeFormat','Format',[['short','Shorts'],['long','Long video']],s.format)+
            '<label class="line">Seconds<input type="number" id="writeDuration" min="5" max="'+(isLong?5400:180)+'" value="'+s.duration+'"></label></div>'+
            select('writeStyle','Style',[['natural','Natural'],['journal','Journal']],s.style)+
            select('writeLanguage','Write in',['English','Russian','Ukrainian','Spanish','French','German','Portuguese','Polish','Italian','Chinese','Japanese'].map(x=>[x,x]),s.language)+picker.html()+
            (brief?toggle('writeInclude','Include creator & audience',shared):'')+
            '<small id="writeDisclosure"></small>'+button('makeIdeas','Generate ideas','sparkles','primary')+
            '<small id="writeError" role="alert">'+esc(message)+'</small></section><section class="col ideaResults">'+
            (s.script?'<div class="line"><h3>Current script</h3>'+button('resumeScript','Continue','arrow-right')+'</div><b>'+esc(s.script.title||'Untitled')+' · '+minute(total(s.script))+'</b><hr>':'')+
            (s.archive?.length?'<details class="draftList"><summary>Previous scripts · '+s.archive.length+'</summary>'+s.archive.map((d,i)=>'<button data-draft="'+i+'">'+esc(d.title||'Untitled')+'</button>').join('')+'</details>':'')+
            (s.concepts.length?'<div class="line"><h3>Ideas</h3><small>Saved on this PC</small></div><div id="concepts">'+s.concepts.map((c,i)=>'<article class="ideaCard"><small>0'+(i+1)+'</small><h3>'+esc(c.title)+'</h3><p>'+esc(c.hook)+'</p><details><summary>Plan the shots</summary>'+keys.map((k,j)=>c[k]?'<h4>'+labels[j]+'</h4><p>'+esc(c[k])+'</p>':'').join('')+'</details>'+button('build'+i,'Write script','pen-line')+'</article>').join('')+'</div>':
            '<div class="draftBlank">'+icon('lightbulb')+'<h3>Start with a question</h3><p>What should the viewer be able to see, try or understand by the end?</p><small>Get four approaches with an opening shot, a test and a payoff. Pick one to plan the voice, shots and sound.</small></div>')+
            '</section></div>')
        $('subject').placeholder='What changes when I replay a screen recording with automatic zoom?'
        picker.mount(dialog)
        const disclosure=()=>{$('writeDisclosure').textContent='Codex receives the topic, format and language'+(shared?' plus your profile brief':'')+'. Writing a script also sends the selected idea. No footage is sent.'}
        disclosure()
        if($('writeInclude'))$('writeInclude').onchange=e=>{shared=e.target.checked;disclosure()}
        for(const [id,k] of [['subject','subject'],['writeStyle','style'],['writeLanguage','language']])$(id).oninput=e=>{s[k]=e.target.value;persist()}
        $('writeDuration').onchange=e=>{s.duration=clamp(Math.round(+e.target.value||35),5,isLong?5400:180);e.target.value=s.duration;persist()}
        $('writeFormat').onchange=e=>{s.format=e.target.value;s.duration=s.format==='long'?480:35;persist();start()}
        on('manualScript',()=>put({title:s.subject.slice(0,140),promise:'',alternate:'',beats:[emptyBeat(s.duration)],shootList:[]}))
        on('makeIdeas',()=>ask())
        if($('resumeScript'))on('resumeScript',edit)
        for(const btn of dialog.querySelectorAll('[data-draft]'))btn.onclick=()=>{
            const [script]=s.archive.splice(+btn.dataset.draft,1);put(script)
        }
        for(let i=0;i<s.concepts.length;i++)on('build'+i,()=>ask(s.concepts[i]))
        if($('concepts'))revealGrid($('concepts'))
    }
    async function ask(concept){
        if(!s.subject.trim()&&!(shared&&profile.makes)){$('writeError').textContent='Add a topic or include a creator brief.';return}
        try{
            const source=concept&&s.origin?s.origin:s
            const {subject,duration,language,format,style}=source
            const args={subject,duration,language,format,style}
            const r=await task('ideas',{...args,...picker.body(),creator:shared?editorBrief(profile):null,kind:concept?'script':'ideas',concept},concept?'Writing a script':'Developing ideas')
            if(concept){
                if(!r.beats?.length)throw Error('No usable scenes returned. Try a more specific concept.')
                put({...r,beats:r.beats.slice(0,40).map(b=>({...b,seconds:clamp(Number(b.seconds)||1,.5,5400)})),format,style})
            }else{
                s.origin=args;s.concepts=r.concepts.slice(0,4)
                persist();start()
            }
        }catch(e){start(e.message)}
    }
    function put(script){
        if(s.script)s.archive=[s.script,...s.archive].slice(0,12)
        s.script={style:s.style,format:s.format,...script}
        persist();edit()
    }
    function edit(){
        const d=s.script
        const header=()=>'<div class="line writeHeader">'+button('backIdeas','Ideas','chevron-left')+'<small id="draftState">Saved on this PC</small><b id="writtenTime"></b></div>'
        const action=(id,i,desc)=>'<button id="'+id+'" title="'+desc+'" aria-label="'+desc+'" class="round">'+icon(i)+'</button>'
        shell('Script',header()+'<div class="writeSplit"><section class="col briefPanel">'+
            label('writingTitle','Title',d.title,2,200)+label('viewerGoal','Promise',d.promise,3)+label('altOpening','Alternate opening',d.alternate,2)+
            label('shotList','Shoot list · one per line',d.shootList.join('\n'),5,9000)+
            button('saveWriting','Save text file','download')+
            button('sendWriting','Use in Auto edit','wand-sparkles','primary')+
            '<small>Loads an editing brief. You decide when to use Codex and what to share.</small><div id="scriptStatus" role="status"></div></section><section class="col ideaResults" id="beats">'+
            d.beats.map((b,i)=>'<article class="ideaCard beat"><div class="line"><b id="beatTime'+i+'"></b><div class="row">'+action('moveUp'+i,'arrow-up','Move earlier')+action('moveDown'+i,'arrow-down','Move later')+action('delBeat'+i,'trash-2','Delete section')+'</div></div>'+
                '<div class="row"><input type="text" id="nameBeat'+i+'" aria-label="Section title" maxlength="180" value="'+esc(b.heading)+'" placeholder="Section name"><label class="line"><input type="number" id="lengthBeat'+i+'" min=".5" max="5400" step=".5" value="'+b.seconds+'">sec</label></div>'+
                label('voiceBeat'+i,'Voice',b.voice,3,5500)+label('shotBeat'+i,'Shot',b.shot,3,2800)+label('soundBeat'+i,'Sound & edit',b.sound,2,1400)+'</article>').join('')+
            (d.beats.length<40?button('addBeat','Add section','plus'):'')+'</section></div>')
        function timers(){
            let t=0
            d.beats.forEach((b,i)=>{
                $('beatTime'+i).textContent=minute(t)+' – '+minute(t+b.seconds)
                t+=b.seconds
            })
            $('writtenTime').textContent=minute(t)+'  ·  '+d.beats.length+' sections'
        }
        timers()
        const bind=(id,fn)=>$(id).oninput=e=>{fn(e.target.value);persist()}
        bind('writingTitle',v=>d.title=v);bind('viewerGoal',v=>d.promise=v);bind('altOpening',v=>d.alternate=v)
        bind('shotList',v=>d.shootList=v.split('\n').slice(0,150))
        for(const [i,b] of d.beats.entries()){
            for(const [id,key] of [['name','heading'],['voice','voice'],['shot','shot'],['sound','sound']])bind(id+'Beat'+i,v=>b[key]=v)
            $('lengthBeat'+i).onchange=e=>{
                b.seconds=clamp(+e.target.value||1,.5,5400);e.target.value=b.seconds;timers();persist()
            }
            $('delBeat'+i).disabled=d.beats.length===1
            $('moveUp'+i).disabled=!i;$('moveDown'+i).disabled=i===d.beats.length-1
            const move=to=>{
                d.beats.splice(i,1)
                if(to>=0)d.beats.splice(to,0,b)
                persist();edit();$('nameBeat'+Math.max(0,to===-1?i-1:to)).scrollIntoView({block:'center'})
            }
            on('moveUp'+i,()=>move(i-1));on('moveDown'+i,()=>move(i+1));on('delBeat'+i,()=>move(-1))
        }
        if($('addBeat'))on('addBeat',()=>{d.beats.push(emptyBeat());persist();edit();$('nameBeat'+(d.beats.length-1)).focus()})
        on('backIdeas',()=>start())
        on('saveWriting',async()=>{
            try{
                const {file}=await api('script-save',{text:scriptText(d)})
                if(!$('scriptStatus'))return
                $('scriptStatus').innerHTML=esc(file)+button('writingFolder','Open folder','folder-open')
                on('writingFolder',folder)
            }catch(e){if($('scriptStatus'))$('scriptStatus').textContent=e.message}
        })
        on('sendWriting',()=>{
            const plan=editorPlan(d)
            shell('Editing instructions','<p>Check the condensed plan before replacing the current Auto edit instructions. This updates the default video type for new edits. Your model and sharing preferences stay the same.</p>'+
                label('planText','Editing brief',plan,10,5100)+
                '<div class="row">'+button('backScript','Back to script','chevron-left')+button('applyScript','Load brief','check','primary')+'</div>')
            on('backScript',edit)
            on('applyScript',()=>{
                const v=$('planText').value
                dialog.close();ui.use(v,d)
                notify('Brief saved · '+(context()?'Choose Codex in Auto edit to use it.':'Choose Codex in Edit defaults to use it.'))
            })
        })
    }
    return {open}
}
