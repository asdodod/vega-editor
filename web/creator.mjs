import {readReport,diagnose,summarize} from './insights.mjs'

export function blankCreator(id='default'){
    return {id,name:'My channel',makes:'',audience:'',needs:'',voice:'',avoid:'',pace:'natural',mode:'auto',goal:'',language:'auto',learn:false,examples:[],style:{},experiment:''}
}
const designKeys=['bg','pad','radius','shadow','size','smooth','blur','panBlur','zoomBlur','zoomSpeed','zoomStyle','zoomScale','tilt','idle','pointer','tail','rings','clickStyle','follow','captionStyle','captionSize','captionY','captionColor','soundFx','level','wallpaper','webcamCorner','webcamSize']
export function learnFrom(p,m,o){
    const secs=o.cuts.reduce((a,[l,r])=>a+r-l,0)
    const example={time:Date.now(),seconds:Math.round(secs*10)/10,keep:Math.round(secs/m.duration*100),pieces:o.cuts.length,zoom:o.zooms.length,shape:o.ratio,template:o.short?.id||''}
    const keys=designKeys.filter(k=>o[k]!==undefined&&!(o.short&&['bg','pad','radius','wallpaper'].includes(k)))
    if(!m.track?.length)for(const k of ['bg','pad','radius','shadow','wallpaper'])if(keys.includes(k))keys.splice(keys.indexOf(k),1)
    const style={...p.style,...Object.fromEntries(keys.map(k=>[k,o[k]]))}
    return {...p,style,examples:[example,...p.examples].slice(0,15)}
}
export function applyLook(o,m,p){
    if(!p?.style)return o
    const {style}=p
    const next={...o}
    for(const k of designKeys){
        if(style[k]===undefined)continue
        if(['bg','pad','radius','shadow','wallpaper'].includes(k)&&(!m.track.length||o.short))continue
        next[k]=style[k]
    }
    if(style.zoomScale)next.zooms=o.zooms.map(z=>z[5]==='auto'?z.map((v,i)=>i===4?style.zoomScale:v):z)
    return next
}
export function editorBrief(p){
    const {makes,audience,needs,voice,avoid,language,pace,goal,experiment}=p
    return {makes,audience,needs,voice,avoid,language,pace,goal,experiment,
        approvedEdits:p.examples.slice(0,4).map(({time,...other})=>other)}
}
export function createProfiles(ui){
    const {$,api,button,icon,esc,popup,toggle,select,notify,context,modeList,onSelect,applyStyle}=ui
    let data
    try{data=JSON.parse(localStorage.getItem('vega.profiles'))}catch{}
    if(!Array.isArray(data?.list)||!data.list.length)data={list:[blankCreator()],active:'default'}
    const active=()=>data.list.find(p=>p.id===data.active)||data.list[0]
    const persist=()=>{
        localStorage.setItem('vega.profiles',JSON.stringify(data))
        $('profileName').textContent=active().id==='default'&&active().name==='My channel'?'Profile':active().name
        $('creator').title=active().name+' · Creator & audience'
    }
    const storeProfile=p=>{
        const i=data.list.findIndex(a=>a.id===p.id)
        if(i!==-1)data.list[i]=p
        else data.list.push(p)
        data.active=p.id;persist()
    }
    const afterExport=()=>{const {m,o}=context();if(active().learn)storeProfile(learnFrom(active(),m,o))}
    const field=(id,label,value,hint,short=false)=>'<label class="shortField">'+label+(short?'<input type="text" id="p-'+id+'" maxlength="76" value="'+esc(value)+'" placeholder="'+hint+'">':'<textarea id="p-'+id+'" maxlength="480" rows="2" placeholder="'+hint+'">'+esc(value)+'</textarea>')+'</label>'
    function profileDialog(profile=active()){
        const p=structuredClone(profile)
        const {m,o}=context()
        const last=p.examples[0]
        popup('Creator & audience','<div class="row switcher"><select id="chooseProfile" aria-label="Choose profile">'+data.list.map(t=>'<option value="'+t.id+'" '+(t.id===p.id?'selected':'')+'>'+esc(t.name)+'</option>').join('')+'</select>'+button('newProfile','New','plus')+button('deleteProfile','','trash-2','round')+'</div>'+
            '<div class="twoCols"><div class="col">'+field('name','Profile name',p.name,'Name or channel',true)+field('makes','What do you make?',p.makes,'Game challenges, screen tutorials…')+field('voice','Voice and style',p.voice,'Dry humor, calm delivery, bold captions…')+field('avoid','Avoid',p.avoid,'Spoilers, loud transitions…')+'</div>'+
            '<div class="col">'+field('goal','What should the video deliver?',p.goal,'A clear result, a laugh, a new skill…',true)+field('audience','Who watches?',p.audience,'Players new to the game…')+field('needs','What do they need?',p.needs,'See the controls, understand each step…')+
            select('p-pace','Pacing',[['natural','Natural'],['calm','Relaxed'],['fast','Quick']],p.pace)+select('p-language','Speech',[['auto','Detect'],['en','English'],['ru','Russian'],['uk','Ukrainian'],['es','Spanish'],['de','German'],['fr','French'],['pt','Portuguese']],p.language)+'</div></div>'+
            '<div class="block col">'+select('p-mode','Preferred edit',modeList.map(r=>[r[0],r[1]]),p.mode)+select('p-experiment','Next test',[['','No experiment'],['open','Open on the action'],['repeat','Trim repeated setup'],['end','Shorten the tail']],p.experiment)+toggle('learnLook','Learn my settings when I export',p.learn)+
            (last?'<small>'+p.examples.length+' saved edit'+(p.examples.length===1?'':'s')+' · Latest '+last.seconds+'s, '+last.pieces+' clip'+(last.pieces===1?'':'s')+', '+last.zoom+' zoom'+(last.zoom===1?'':'s')+'. New edits use this look.</small>':'<small>Save the current look to reuse motion, canvas and caption settings. Examples store timing statistics locally.</small>')+
            '<div class="row">'+button('learnNow','Use this edit as an example','bookmark-plus')+(last?button('forgetLook','','eraser','round'):'')+'</div></div>'+
            '<small>Stored on this PC. Local editing uses preferences and saved settings. Sharing the written brief with Codex is optional.</small>'+
            '<div class="row">'+button('analyticsFrom','Analytics','chart-no-axes-column')+button('saveProfile','Save profile','check','primary')+'</div>')
        $('dialog').className='creatorDialog'
        $('deleteProfile').title='Remove profile'
        $('chooseProfile').onchange=()=>{data.active=$('chooseProfile').value;persist();onSelect(active());profileDialog()}
        $('newProfile').onclick=()=>{const next=blankCreator(crypto.randomUUID());next.name='Profile '+(data.list.length+1);storeProfile(next);onSelect(next);profileDialog();$('p-name').select()}
        $('deleteProfile').onclick=()=>{
            popup('Remove “'+esc(p.name)+'”?','<p>This removes its saved style and writing preferences from this PC. Any local YouTube connection for this profile will be removed. Your videos stay in the library.</p><div class="row">'+button('stay','Cancel','x')+button('confirmRemove','Remove profile','trash-2','primary')+'</div>')
            $('stay').onclick=()=>profileDialog()
            $('confirmRemove').onclick=async()=>{
                try{
                    await api('youtube',{op:'disconnect',profile:p.id})
                    data.list=data.list.filter(t=>t.id!==p.id)
                    if(!data.list.length)data.list.push(blankCreator())
                    data.active=data.list[0].id;persist();onSelect(active());profileDialog()
                }catch(e){ui.fail(e)}
            }
        }
        const draft=()=>{
            for(const k of ['name','makes','voice','audience','needs','avoid','goal','pace','mode','experiment','language'])p[k]=$('p-'+k).value.trim()
            p.name=p.name||'My channel'
            p.learn=$('learnLook').checked
            return p
        }
        $('learnNow').disabled=!m||!o
        if(!m||!o)$('learnNow').title='Open a project to save a look'
        $('learnNow').onclick=()=>{
            const updated=learnFrom(draft(),m,o)
            if(o.short)updated.mode='short'
            storeProfile(updated);onSelect(updated);profileDialog()
        }
        if($('forgetLook')){
            $('forgetLook').title='Forget examples and saved look'
            $('forgetLook').setAttribute('aria-label',$('forgetLook').title)
            $('forgetLook').onclick=()=>{storeProfile({...draft(),style:{},examples:[],learn:false});profileDialog()}
        }
        const save=()=>{
            const next=draft()
            storeProfile(next);onSelect(next)
        }
        $('saveProfile').onclick=()=>{save();$('dialog').close();notify('Profile saved · '+p.name)}
        $('analyticsFrom').onclick=()=>{save();analytics()}
    }
    let generation=0
    async function analytics(){
        const p=active(),serial=++generation
        const yt=(op,params={})=>api('youtube',{op,profile:p.id,...params})
        const dialog=$('dialog')
        let rows=[],points=[],selected,days=28,source='',filter='all'
        popup('YouTube analytics','<p id="ytStatus">Checking connection…</p><div id="ytBody" class="col"></div>')
        dialog.className='creatorDialog analyticsDialog'
        const current=()=>generation===serial&&dialog.open&&$('ytBody')
        const status=s=>{if(current())$('ytStatus').textContent=s}
        const show=html=>{if(current())$('ytBody').innerHTML=html}
        const bind=(id,fn)=>{if($(id))$(id).onclick=async()=>{try{await fn()}catch(e){status(e.message)}}}
        const fileBtn=()=>'<input id="csv" type="file" accept=".csv,.tsv,.txt" hidden>'+button('openCSV','Import Studio CSV','file-spreadsheet')
        const bindCSV=()=>{
            bind('openCSV',()=>$('csv').click())
            $('csv').onchange=async()=>{
                const f=$('csv').files[0];if(!f)return
                try{
                    if(f.size>8e6)throw Error('Choose a CSV under 8 MB.')
                    const input=readReport(await f.text())
                    if(input.rows){rows=input.rows;points=[];selected=null;filter='all'}
                    else {points=input.points;selected={title:f.name,duration:input.duration}}
                    source='csv';report()
                }catch(e){status(e.message)}
            }
        }
        function report(){
            if(!current())return
            const visible=rows.filter(r=>filter==='all'||filter==='short'&&r.creatorContentType==='SHORTS'||filter==='video'&&r.creatorContentType==='VIDEO_ON_DEMAND')
            const stats=summarize(visible)
            status((source==='csv'?'Local CSV':'Channel report · '+days+' days')+'   /   '+p.name)
            const formatted=v=>Number.isFinite(v)?v.toLocaleString('en-US',{maximumFractionDigits:1}):'—'
            const info=points.length?diagnose(points,selected?.duration):null
            show('<div class="row">'+button('ytBack','Connection','chevron-left')+fileBtn()+'</div>'+
                (points.length?'<div class="col reportPlot"><h3>'+esc(selected.title)+'</h3><canvas id="curve" width="1200" height="310"></canvas><div class="line"><small>Start</small><small id="readPoint">Move over the graph to inspect a point</small><small>End</small></div><h3>'+esc(info.label)+'</h3><p>'+esc(info.tip)+' A dip can also be a skip. It does not prove a cause.</p>'+(info.action?button('experiment','Test this on my next edit','flask-conical'):'')+'</div>':'')+
                (rows.length?'<div class="line"><h3>'+stats.count+' videos · '+formatted(stats.views)+' views</h3>'+(rows.some(r=>r.creatorContentType)?select('reportType','',[['all','All formats'],['short','Shorts'],['video','Videos']],filter):'')+'</div><small>Median percentage viewed '+(stats.median==null?'—':formatted(stats.median)+'%')+' · Displayed videos only</small><div class="reportRows"><div class="reportRow headings"><span>Video</span><span>Views</span><span>Avg. %</span><span>Avg. time</span></div>'+
                visible.slice(0,100).map((v,i)=>'<button class="reportRow" data-report="'+i+'" '+(source!=='api'?'disabled':'')+'><span>'+esc(v.title)+'</span><span>'+formatted(v.views)+'</span><span>'+formatted(v.averageViewPercentage)+'</span><span>'+(v.averageViewDuration==null?'—':ui.time(v.averageViewDuration,false))+'</span></button>').join('')+'</div><small>'+(source==='api'?'Choose a video to load its audience retention curve. Up to 50 top results.':'The table lists up to 100 imported rows. A separate retention CSV can be opened above.')+'</small>':''))
            bind('ytBack',connection);bindCSV()
            $('ytBody').firstElementChild.insertAdjacentHTML('beforeend',button('askReview',points.length?'Review curve':'Review chart','chart-spline'))
            bind('askReview',()=>ui.review({points,seconds:selected?.duration||0,title:selected?.title||''}))
            if($('reportType'))$('reportType').onchange=()=>{filter=$('reportType').value;report()}
            for(const b of document.querySelectorAll('[data-report]'))b.onclick=async()=>{
                const v=visible[+b.dataset.report]
                try{
                    status('Loading audience retention…')
                    const data=await yt('retention',{days,video:v.video})
                    if(!current())return
                    selected=v;points=data.points;report()
                    if(!points.length)status('No retention data for this video in the selected period.')
                    dialog.scrollTop=0
                }catch(e){status(e.message)}
            }
            if(points.length){
                drawPlot($('curve'),points,selected?.duration,$('readPoint'))
                bind('experiment',()=>{
                    const next={...p,experiment:info.action}
                    storeProfile(next);onSelect(next);dialog.close();notify('Saved an editing experiment · '+p.name)
                })
            }
        }
        async function connection(){
            const info=await yt('state')
            if(!current())return
            status(info.error||(info.linked?'Connected · '+info.channel+'   /   '+p.name:'Read-only access   /   '+p.name))
            if(['waiting','connecting'].includes(info.stage)){
                show('<progress></progress><p>Complete the Google sign-in in your default browser. Vega only requests access to read YouTube data and Analytics reports.</p>'+button('cancelYT','Cancel sign-in','x'))
                bind('cancelYT',async()=>{await yt('cancel');await connection()})
                setTimeout(()=>{if(current()&&$('cancelYT'))connection().catch(e=>status(e.message))},1700)
                return
            }
            status(info.error||(info.linked?'Connected · '+info.channel:'See where viewers stay, skip or leave.'))
            const connected='<div class="line">'+select('ytDays','Show',[[7,'Last 7 days'],[28,'Last 28 days'],[90,'Last 90 days'],[365,'Last year']],days)+button('ytSync','View videos','chart-no-axes-column','primary')+'</div>'+button('disconnect','Disconnect channel','unplug')
            const setup='<details id="ytSetup"><summary>'+icon('link-2')+'Connect my channel</summary><div class="col setup">'+
                (info.configured?'<p>Vega can read your video and analytics reports. It cannot publish or change your videos.</p>'+button('ytStart','Sign in with Google','log-in','primary'):
                '<p>Optional one-time setup for live channel data. You can skip it and use a screenshot or CSV above.</p>'+
                '<div class="setupPage"><b>1</b><div><h3>Enable both YouTube services</h3><p>Open each link. Use the same Google Cloud project and click Enable.</p><div class="row">'+button('analyticsAPI','Analytics','external-link')+button('dataAPI','Video data','external-link')+'</div></div></div>'+
                '<div class="setupPage"><b>2</b><div><h3>Create desktop credentials</h3><p>Set up the consent screen, add your account as a test user if needed, then create a Desktop app client. Download its JSON.</p>'+button('googleClient','Open Google Cloud','external-link')+'</div></div>'+
                '<div class="setupPage"><b>3</b><div><h3>Choose your file</h3><p>Vega stores access details with your Windows account. You can disconnect at any time.</p>'+button('loadClient','Choose client JSON','folder-open')+'</div></div><input type="file" id="clientFile" accept=".json" hidden>')+
                '</div></details>'
            show((info.linked?connected:'')+
                '<div class="ytDrop" id="ytDrop"><div class="ytMark">'+icon('chart-spline')+'</div><h3>Drop your retention graph here</h3><p>Paste a screenshot with <kbd>Ctrl</kbd> + <kbd>V</kbd> or select a report.</p><div class="row">'+button('chartReview','Choose screenshot','image','primary')+fileBtn()+'</div><small>PNG, JPG, WebP or CSV · No sign-in needed</small></div>'+
                '<div class="line ytHelp"><small>In YouTube Studio, open a video and select Analytics → Engagement.</small>'+button('studio','Open Studio','external-link')+'</div>'+
                '<small>Reports stay on this PC unless you choose to send a graph to Codex.</small>'+
                (info.linked?'':setup))
            bind('chartReview',()=>ui.review({}))
            const drop=$('ytDrop')
            const receive=file=>{
                if(!file||!current())return
                if(file.type.startsWith('image/'))return ui.review({file})
                if(!/\.(csv|tsv|txt)$/i.test(file.name)){status('Choose a screenshot or a CSV report.');return}
                const bag=new DataTransfer()
                bag.items.add(file);$('csv').files=bag.files;$('csv').dispatchEvent(new Event('change'))
            }
            drop.ondragover=e=>{e.preventDefault();e.stopPropagation();drop.classList.add('over')}
            drop.ondragleave=()=>drop.classList.remove('over')
            drop.ondrop=e=>{e.preventDefault();e.stopPropagation();drop.classList.remove('over');receive(e.dataTransfer.files[0])}
            dialog.onpaste=e=>{if(current()&&$('ytDrop')&&e.clipboardData.files.length){e.preventDefault();receive(e.clipboardData.files[0])}}
            if(info.configured&&$('ytSetup'))$('ytSetup').open=true
            bind('analyticsAPI',()=>yt('page',{page:'analytics'}));bind('dataAPI',()=>yt('page',{page:'data'}));bind('studio',()=>yt('page',{page:'studio'}))
            bind('googleClient',()=>yt('page',{page:'credentials'}))
            bind('loadClient',()=>$('clientFile').click())
            if($('clientFile'))$('clientFile').onchange=async()=>{
                const file=$('clientFile').files[0];if(!file)return
                try{
                    if(file.size>32000)throw Error('Choose the downloaded OAuth desktop client JSON.')
                    const client=JSON.parse(await file.text())?.installed
                    await yt('configure',{config:{installed:{client_id:client?.client_id,client_secret:client?.client_secret}}})
                    await connection()
                }catch(e){status(e instanceof SyntaxError?'Choose a valid OAuth JSON file.':e.message)}
            }
            bind('ytStart',async()=>{await yt('authorize');await connection()})
            bind('ytSync',async()=>{
                days=+$('ytDays').value;status('Loading the YouTube report…')
                const r=await yt('report',{days})
                if(!r.rows.length){status('No video results are available for this period.');return}
                rows=r.rows;source='api';filter='all';selected=null;points=[];report()
            })
            bind('disconnect',()=>{
                show('<p>Disconnect '+esc(info.channel)+' from this profile? Removing the local connection deletes the tokens from this PC. Revoking the Google grant can also affect other profiles that use this account.</p>'+toggle('revokeGrant','Also revoke the Google grant',false)+'<div class="row">'+button('stayConnected','Cancel','x')+button('removeGrant','Disconnect','unplug','primary')+'</div>')
                bind('stayConnected',connection)
                bind('removeGrant',async()=>{
                    const revoke=$('revokeGrant').checked
                    const result=await yt('disconnect',{revoke});await connection()
                    if(revoke&&!result.revoked){
                        status('Local connection removed. Google revocation could not be verified.')
                        $('ytBody').insertAdjacentHTML('afterbegin',button('manageGrant','Manage Google connections','external-link'))
                        bind('manageGrant',()=>yt('page',{page:'manage'}))
                    }
                })
            })
            bindCSV()
        }
        try{await connection()}catch(e){status(e.message);show(fileBtn());bindCSV()}
    }
    persist()
    $('creator').onclick=()=>{ui.pause();profileDialog()}
    $('channel').onclick=()=>{ui.pause();analytics()}
    return {active,afterExport,profileDialog,analytics}
}

function drawPlot(canvas,points,duration,readout){
    const g=canvas.getContext('2d'),w=canvas.width,h=canvas.height
    const max=Math.max(1,...points.map(p=>p[1]))*1.04
    const x=v=>78+v*(w-96),y=v=>h-18-v/max*(h-36)
    g.font='20px Inter';g.fillStyle='#817e8e';g.strokeStyle='#e1dee9';g.lineWidth=1.4
    for(let v=0;v<=max;v+=max>2?.5:.25){
        g.beginPath();g.moveTo(78,y(v));g.lineTo(w-12,y(v));g.stroke()
        g.fillText(Math.round(v*100)+'%',0,y(v)+7)
    }
    const line=new Path2D()
    points.forEach(([a,b],i)=>i?line.lineTo(x(a),y(b)):line.moveTo(x(a),y(b)))
    g.strokeStyle='#7956e7';g.lineWidth=4;g.lineJoin='round';g.stroke(line)
    line.lineTo(x(points.at(-1)[0]),h-18);line.lineTo(x(points[0][0]),h-18);line.closePath()
    const grad=g.createLinearGradient(0,0,0,h);grad.addColorStop(0,'#9373ff5f');grad.addColorStop(1,'#9373ff04')
    g.fillStyle=grad;g.fill(line)
    canvas.onpointermove=e=>{
        const r=canvas.getBoundingClientRect()
        const t=((e.clientX-r.left)/r.width*w-78)/(w-96)
        const [a,b]=points.reduce((p,v)=>Math.abs(p[0]-t)<Math.abs(v[0]-t)?p:v)
        readout.textContent=(duration?(a*duration).toFixed(1)+'s':(a*100).toFixed(0)+'%')+'  ·  '+(b*100).toFixed(1)+'% watching'
    }
}
