import {menuIn} from './spring.mjs'
const names={default:'Default',minimal:'Minimal',low:'Low',medium:'Medium',high:'High',xhigh:'Extra High',max:'Max',ultra:'Ultra',persistent:'Persistent'}
const effortName=x=>names[x]||x.charAt(0).toUpperCase()+x.slice(1)
const pretty=v=>v.replace(/-(Astra|Sol|Luna|Terra)$/i,' $1')
export function modelPicker({prefs,remember,api,esc,icon,effortOnly=false}){
    let list=null,loading,error=''
    const saved=()=>prefs.model==='astra'?'gpt-6.3-astra':!prefs.model||prefs.model==='codex'?'default':prefs.model
    const chosen=()=>list?.find(m=>saved()==='default'?m.recommended:m.id===saved())
    const brief=()=>saved()==='default'?'Default':pretty(chosen()?.name||saved())
    const effort=()=>prefs.effort||'default'
    const body=()=>({model:saved(),effort:effort()})
    async function load(force){
        if(loading)return loading
        if(list&&!force)return
        error=''
        loading=api('models',{refresh:force}).then(r=>{list=r.models;error=''}).catch(e=>{error=e.message}).finally(()=>loading=null)
        return loading
    }
    const html=()=>'<div class="modelPrefs"></div>'
    function mount(container,update=()=>{}){
        const parent=container.querySelector('.modelPrefs')
        if(!parent)return
        function draw(){
            const m=chosen()
            const bad=list&&(!m||effort()!=='default'&&!m.efforts.some(s=>s.id===effort()))
            const current=m?.efforts.find(e=>e.id===effort())
            const detail=bad?'Selection unavailable. Choose a supported model and effort.':error||current?.detail||(m?'Default effort · '+effortName(m.standard||'default'):'Reading models from Codex…')
            parent.innerHTML='<div class="modelRow"><button type="button" class="modelValue" data-pick="model" aria-label="Select model" aria-haspopup="listbox"><span>'+esc(brief())+'</span>'+icon('chevrons-up-down')+'</button><button type="button" class="modelValue" data-pick="effort" aria-label="Select effort" aria-haspopup="listbox">'+icon('gauge')+'<span>'+esc(effortName(effort()))+'</span>'+icon('chevron-down')+'</button></div><small class="'+(bad||error?'warn':'')+'">'+esc(detail)+'</small>'
            if(effortOnly){
                parent.querySelector('[data-pick=model]').remove()
                parent.querySelector('small').remove()
                const effortButton=parent.querySelector('[data-pick=effort]')
                effortButton.title='Reasoning effort · '+detail
                effortButton.disabled=!list&&!error
                if(bad||error)effortButton.classList.add('warn')
            }
            parent.querySelectorAll('[data-pick]').forEach(btn=>btn.onclick=()=>open(btn,btn.dataset.pick))
        }
        function open(btn,type){
            const model=type==='model'
            const pop=document.createElement('div')
            pop.className='modelMenu'+(model?'':' effortMenu')
            pop.popover='auto'
            pop.setAttribute('role','listbox');pop.setAttribute('aria-label',model?'Models':'Effort levels')
            const m=chosen()
            const items=model?[{id:'default',name:'Default',detail:'Recommended by Codex'},...(list||[]).map(r=>({id:r.id,name:pretty(r.name)}))]:[{id:'default',name:'Default',detail:m?effortName(m.standard||'default'):'Set by Codex'},...(m?.efforts||[]).map(r=>({...r,name:effortName(r.id)}))]
            const active=model?saved():effort()
            pop.innerHTML='<div class="menuTop">'+(model?'Select model':'Reasoning effort')+'<button title="Refresh models" aria-label="Refresh models">'+icon('refresh-cw')+'</button></div>'+
                items.map((r,i)=>'<button role="option" aria-selected="'+(r.id===active)+'" data-choice="'+i+'" data-key="'+esc(r.id)+'"><div>'+esc(r.name)+(r.detail?'<small>'+esc(r.detail)+'</small>':'')+'</div>'+(r.id===active?icon('check'):'')+'</button>').join('')+
                (error?'<small class="warn">'+esc(error)+'</small>':'')
            parent.append(pop)
            btn.setAttribute('aria-expanded','true')
            const close=()=>{if(pop.isConnected){pop.hidePopover();pop.remove()}btn.setAttribute('aria-expanded','false')}
            pop.addEventListener('toggle',e=>{if(e.newState==='closed')close()})
            pop.querySelector('.menuTop button').onclick=async()=>{
                close();await load(true)
                if(parent.isConnected){draw();open(parent.querySelector('[data-pick="'+type+'"]'),type)}
            }
            const opts=[...pop.querySelectorAll('[data-choice]')]
            opts.forEach((b,i)=>b.onclick=()=>{
                const id=items[i].id
                if(model){
                    prefs.model=id
                    if(!chosen()?.efforts.some(e=>e.id===effort()))prefs.effort='default'
                }else prefs.effort=id
                remember();close();draw();update()
                parent.querySelector('[data-pick="'+type+'"]')?.focus({preventScroll:true})
            })
            pop.onkeydown=e=>{
                const i=opts.indexOf(document.activeElement)
                if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
                    e.preventDefault();e.stopPropagation()
                    opts[e.key==='Home'?0:e.key==='End'?opts.length-1:(i+(e.key==='ArrowDown'?1:-1)+opts.length)%opts.length]?.focus()
                }
                if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();btn.focus()}
            }
            const r=btn.getBoundingClientRect()
            pop.showPopover()
            const above=r.top>innerHeight-r.bottom
            pop.style.maxHeight=Math.min(545,Math.max(145,(above?r.top:innerHeight-r.bottom)-18))+'px'
            pop.style.left=Math.max(6,Math.min(innerWidth-pop.offsetWidth-9,effortOnly?r.right-pop.offsetWidth:r.left))+'px'
            pop.style.top=Math.max(8,above?r.top-6-pop.offsetHeight:r.bottom+6)+'px'
            menuIn(pop,btn,above)
            const selected=pop.querySelector('[aria-selected=true]')||opts[0]
            selected?.focus({preventScroll:true});selected?.scrollIntoView({block:'nearest'})
        }
        draw()
        if(!list)load(false).then(()=>{if(parent.isConnected)draw()})
    }
    return {mount,html,body,brief,load,chosen}
}
