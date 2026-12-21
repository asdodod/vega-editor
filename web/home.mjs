import {openView,revealGrid,menuIn,captureTrigger,glide} from './spring.mjs'
const date=new Intl.DateTimeFormat('en',{month:'short',day:'numeric',year:'numeric',hour:'2-digit',minute:'2-digit'})
const duration=s=>[...(s>=3600?[Math.floor(s/3600)]:[]),Math.floor(s/60)%60,Math.floor(s%60)].map(x=>('0'+x).slice(-2)).join(':')
const art=[]
let anim
function slateAction(element,load=false){
    if(!element||matchMedia('(prefers-reduced-motion:reduce)').matches)return
    cancelAnimationFrame(anim)
    const img=element.querySelector('img')
    if(!art.length)for(let i=0;i<=15;i++){const f=new Image();f.src='/art/slate-'+i+'.png';art.push(f)}
    const ready=()=>art.every(f=>f.complete&&f.naturalWidth)
    if(!ready()){
        if(load)Promise.all(art.map(f=>f.decode())).then(()=>{if(img.isConnected)slateAction(element)}).catch(()=>{})
        return
    }
    const begin=performance.now()
    const step=t=>{
        if(!img.isConnected)return
        const elapsed=(t-begin)/1000
        let v=elapsed<.13?14*(1-(elapsed/.13)**2):elapsed<.235?1.7*Math.sin(Math.PI*(elapsed-.13)/.105):14*(1-Math.exp(-11*(elapsed-.235))*(Math.cos(14*(elapsed-.235))+.68*Math.sin(14*(elapsed-.235))))
        const f=art[Math.min(15,Math.max(0,Math.round(v)))]
        if(img.src!==f.src)img.src=f.src
        if(elapsed<.93)anim=requestAnimationFrame(step)
    }
    anim=requestAnimationFrame(step)
}
export function projects(ui){
    const {$,esc,api,button,icon,popup,notify,fail,prefs,remember,open,pause,current,stock,configure}=ui
    const root=$('home')
    let data=[],view='projects',scope='all',search='',order='time',mode=localStorage.vegaView||'list',pending=0
    function showEditor(){
        document.body.classList.remove('atHome')
        root.hidden=true
        root.replaceChildren()
        $('startTabs').hidden=true
        $('stage').removeAttribute('aria-hidden')
        $('quickPrefs').hidden=true
        pending++
    }
    async function enter(id,origin){
        try{
            const from=origin?.getBoundingClientRect()
            await open(id,()=>{showEditor();openView(document.querySelector('main'),from)})
        }catch(err){fail(err)}
    }
    const simpleButton=(id,i,label,active=false)=>'<button id="'+id+'" title="'+label+'" aria-label="'+label+'" class="'+(active?'active':'')+'">'+icon(i)+'</button>'
    async function update(p,action,extra={}){
        try{
            const result=await api('project',{id:p.id,action,...extra})
            if(action==='rename'&&current()?.id===p.id){current().name=result.name;$('projectName').textContent=result.name}
            if(action==='duplicate'){scope='all';search='';order='time'}
            await show('projects',false)
            if(action==='duplicate')notify('Project duplicated. Both edits use the same footage.')
        }catch(err){fail(err)}
    }
    function rename(p){
        popup('Rename project','<label class="shortField">Project name<input type="text" maxlength="100" id="newName" value="'+esc(p.name)+'"></label>'+button('saveName','Save name','check','primary'))
        $('newName').select()
        $('newName').onkeydown=e=>{if(e.key==='Enter')$('saveName').click()}
        $('saveName').onclick=()=>{
            const name=$('newName').value.trim()
            if(!name)return $('newName').focus()
            $('dialog').close()
            update(p,'rename',{name})
        }
    }
    function confirmDelete(p){
        popup('Delete project?', '<p class="deleteName">'+esc(p.name)+'</p><p>Move the project, its saved versions and its copy of the footage to the Windows Recycle Bin? The original import, exports and other projects stay in place.</p><div class="row">'+button('keepProject','Cancel','x')+button('deleteProject','Delete project','trash-2','destructive')+'</div>')
        $('keepProject').focus()
        $('keepProject').onclick=()=>$('dialog').close()
        $('deleteProject').onclick=async()=>{
            $('deleteProject').disabled=true
            try{
                await ui.release?.(p.id)
                await api('project',{id:p.id,action:'delete',confirm:p.id})
                if(localStorage.project===p.id)localStorage.removeItem('project')
                localStorage.removeItem('vega.astra.'+p.id)
                $('dialog').close()
                await show('projects',false)
                notify('Project moved to the Windows Recycle Bin.')
            }catch(err){fail(err)}
        }
    }
    function options(p,btn){
        const menu=document.createElement('div');menu.popover='auto';menu.className='modelMenu projectMenu'
        menu.innerHTML=button('renameOne','Rename','pencil','')+button('copyOne','Duplicate','copy','')+'<hr>'+button('archiveOne',p.archived?'Restore project':'Archive','archive','')+button('deleteOne','Delete project','trash-2','dangerText')
        root.append(menu)
        menu.addEventListener('toggle',e=>{if(e.newState==='closed')menu.remove()})
        menu.showPopover()
        const r=btn.getBoundingClientRect(),above=r.bottom+menu.offsetHeight+12>innerHeight
        menu.style.left=Math.max(10,r.right-menu.offsetWidth)+'px'
        menu.style.top=(above?r.top-menu.offsetHeight-3:r.bottom+3)+'px'
        menuIn(menu,btn,above)
        $('renameOne').onclick=()=>{menu.hidePopover();rename(p)}
        $('copyOne').onclick=()=>{menu.hidePopover();update(p,'duplicate')}
        $('deleteOne').onclick=()=>{menu.hidePopover();confirmDelete(p)}
        $('archiveOne').onclick=()=>{menu.hidePopover();update(p,'archived',{value:!p.archived})}
    }
    function item(p){
        const format=p.mode?ui.modes.find(x=>x[0]===p.mode)?.[1]:''
        const cover=/^source-[0-9a-f-]{36}\.(png|jpg)$/.test(p.cover)?p.cover:''
        return '<article data-id="'+p.id+'" class="projectRow">'+
          '<button class="projectBody" aria-label="Open '+esc(p.name)+'"><div class="projectThumb" style="background-image:url(/file/'+p.id+'/'+(cover||'thumb.jpg')+')'+(cover?';background-size:cover;background-position:center':'')+'"><span>'+duration(p.duration)+'</span></div>'+
          '<div class="projectLabel"><b>'+esc(p.name)+'</b><small>'+p.w+' × '+p.h+(format?' · '+format:'')+'</small></div>'+
          '<small class="clp">'+p.clips+' clip'+(p.clips===1?'':'s')+'</small><small class="projectDate">'+date.format(new Date(p.time))+'</small></button>'+
          '<div class="row"><button class="starProject" title="'+(p.star?'Remove from favorites':'Add to favorites')+'" aria-pressed="'+p.star+'">'+icon('star')+'</button>'+
          '<button class="moreProject" aria-label="Project options">'+icon('ellipsis')+'</button></div></article>'
    }
    function reload(animate){
        const grid=$('projectList')
        if(!grid)return
        grid.className=mode
        const rows=data.filter(p=>(scope==='archive'?p.archived:!p.archived&&(scope!=='star'||p.star))&&p.name.toLowerCase().includes(search.trim().toLowerCase())).sort((a,b)=>order==='time'?b.time-a.time:order==='title'?a.name.localeCompare(b.name):b.duration-a.duration)
        if(!rows.length){grid.innerHTML='<div class="nothing">'+icon(scope==='star'?'star':scope==='archive'?'archive':'search')+'<h2>'+(search?'No matching projects':scope==='star'?'No favorites yet':scope==='archive'?'No archived projects':'Your project list is empty')+'</h2><p>'+(search?'Try another title.':scope==='star'?'Select the star next to a project to keep it here.':scope==='archive'?'Archived projects keep their files.':'Import a video or photos, or start recording.')+'</p></div>';return}
        grid.innerHTML=rows.map(item).join('')
        Array.from(grid.children).forEach((el,i)=>{
            const p=rows[i]
            el.querySelector('.projectBody').onclick=()=>enter(p.id,el)
            el.querySelector('.starProject').onclick=()=>update(p,'star',{value:!p.star})
            el.querySelector('.moreProject').onclick=e=>options(p,e.currentTarget)
            el.onkeydown=e=>{if(e.key==='Delete'&&!e.repeat&&!$('dialog').open){e.preventDefault();confirmDelete(p)}}
            el.oncontextmenu=e=>{e.preventDefault();options(p,el.querySelector('.moreProject'))}
        })
        if(animate)revealGrid(grid)
    }
    function list(animate){
        const isEmpty=!data.length
        root.innerHTML='<div class="shelf"><div class="homeTitle"><h1>Projects</h1>'+
            (isEmpty?'<div class="row">'+button('fromScratch','From scratch','sparkles','soft')+'</div>':'<div class="row">'+button('fromScratch','From scratch','sparkles','soft')+button('loadVideo','Import video or photos','folder-open','soft')+button('startVideo','Record','circle','primary')+'</div>')+'</div>'+
            (isEmpty?'<div class="firstProject"><button id="newSlate" title="Import a video or photos"><img alt="" draggable="false" src="/art/slate-14.png"></button><h2>Drop a video or photos here</h2><p>Choose files or record your screen to start editing.</p><div class="row">'+button('loadVideo','Import video or photos','folder-open','soft')+button('startVideo','Record','circle','primary')+'</div><button id="quickEdit" class="lightEdit">'+icon('sparkles')+esc(ui.modeText())+icon('chevron-down')+'</button></div><div class="sectionTitle"><h2>Free assets</h2>'+button('moreAssets','See all','chevron-right','link')+'</div><div class="shelfStock" id="shelfStock"></div>':
            '<div class="collection"><div class="homeTools"><div class="segment">'+[['all','All'],['star','Favorites'],['archive','Archive']].map(([id,label])=>'<button data-scope="'+id+'" class="'+(id===scope?'active':'')+'">'+label+'</button>').join('')+'</div>'+
            '<div class="grow"></div><label class="findProject">'+icon('search')+'<input id="findProjects" placeholder="Search projects" type="search" value="'+esc(search)+'"></label>'+
            '<select id="by" aria-label="Sort projects"><option value="time">Last edited</option><option value="title">Name</option><option value="length">Duration</option></select>'+
            '<div class="segment">'+simpleButton('listView','list','List',mode==='list')+simpleButton('gridView','layout-grid','Grid',mode==='grid')+'</div></div><div id="projectList"></div></div>')+'</div>'
        $('fromScratch').onclick=ui.fromScratch
        $('loadVideo').onclick=ui.pick
        $('startVideo').onclick=()=>$('record').click()
        if(isEmpty){
            const slate=$('newSlate')
            slate.onclick=ui.pick;slate.onpointerenter=()=>slateAction(slate)
            $('quickEdit').onclick=configure
            $('moreAssets').onclick=()=>show('assets')
            stock.featured($('shelfStock'))
            if(animate){openView(root.querySelector('.firstProject'));slateAction(slate,true)}
            return
        }
        $('by').value=order;$('by').onchange=e=>{order=e.target.value;reload(true)}
        $('findProjects').oninput=e=>{search=e.target.value;reload(false)}
        root.querySelectorAll('[data-scope]').forEach(el=>el.onclick=()=>{
            if(scope===el.dataset.scope)return
            const previous=root.querySelector('[data-scope].active')?.getBoundingClientRect()
            scope=el.dataset.scope
            root.querySelectorAll('[data-scope]').forEach(n=>n.classList.toggle('active',n===el))
            glide(el,previous)
            reload(true)
        })
        for(const k of ['list','grid'])$(k+'View').onclick=()=>{
            if(k===mode)return
            const previous=$(mode+'View').getBoundingClientRect()
            localStorage.vegaView=mode=k
            $('listView').classList.toggle('active',k==='list');$('gridView').classList.toggle('active',k==='grid')
            glide($(k+'View'),previous)
            reload(true)
        }
        reload(animate)
    }
    async function show(which='projects',animate=true,initial){
        const serial=++pending
        const tabChange=!root.hidden&&view!==which
        const previous=tabChange?$('startTabs').querySelector('.active')?.getBoundingClientRect():null
        if(tabChange)root.scrollTop=0
        pause();stock.stop();view=which
        document.body.classList.add('atHome')
        $('startTabs').hidden=false;$('quickPrefs').hidden=false
        $('stage').setAttribute('aria-hidden','true')
        root.hidden=false
        for(const tab of $('startTabs').querySelectorAll('button'))tab.classList.toggle('active',tab.dataset.section===view)
        if(previous)glide($('startTabs').querySelector('.active'),previous)
        if(which==='assets'){stock.show(root);return}
        const result=initial||await api('list')
        if(serial!==pending)return
        if(result.atlas)stock.useAtlas()
        data=result.list
        list(animate)
    }
    $('startTabs').querySelectorAll('button').forEach(btn=>btn.onclick=()=>show(btn.dataset.section).catch(fail))
    $('quickPrefs').onclick=configure
    return {show,showEditor,enter,refresh:()=>{if(!root.hidden&&view==='projects'&&$('quickEdit'))list(false)}}
}
