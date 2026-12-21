import {catalogue,wallpaper,previewScene} from './assets.mjs'
import {drawScene} from './scenes.mjs'
import {revealGrid,glide,accepted} from './spring.mjs'
export function assetLibrary(ui){
    const {$,icon,button,esc,api,popup,fail,notify,context,apply,saveAsset}=ui
    let type='all',search='',wave=null,hovered,request,raf,playing,openPage=1,external=''
    const categories=[['all','All'],['background','Backgrounds'],['motion','Motion'],['sound','Sounds'],['music','Music'],['photos','Openverse']]
    const name=k=>categories.find(i=>i[0]===k)?.[1]
    const peaks=new Map()
    const columns=4,rows=Math.ceil(catalogue.length/columns)
    let atlas=false
    function poster(item){
        const i=catalogue.indexOf(item)
        const left=100*(i%columns)/(columns-1),top=100*Math.floor(i/columns)/(rows-1)
        return atlas?'<span class="assetStill" style="background-size:'+columns*100+'% '+rows*100+'%;background-position:'+left+'% '+top+'%"></span>':'<canvas width="492" height="268"></canvas>'
    }
    function clearPreview(el){
        if(atlas)el?.querySelector('canvas')?.remove()
    }
    function stop(){
        clearPreview(hovered);clearPreview(playing)
        if(playing){playing.classList.remove('playing');playing=null}
        if(wave){wave.pause();wave=null}
        cancelAnimationFrame(raf)
        hovered=null
    }
    async function waveform(item,ctx,w,h,t){
        if(item.peaks&&!peaks.has(item.id))peaks.set(item.id,item.peaks.map(v=>v/100))
        if(!peaks.has(item.id)){
            const data=fetch('/sound/'+item.id+'.wav').then(res=>res.arrayBuffer()).then(b=>{
                const a=new Int16Array(b,44),list=[]
                for(let i=0;i<86;i++){
                    let peak=0
                    for(let j=Math.floor(i*a.length/86);j<(i+1)*a.length/86;j+=4)peak=Math.max(peak,Math.abs(a[j]||0))
                    list.push(peak/32768)
                }
                return list
            })
            peaks.set(item.id,data)
        }
        const p=item.peaks?peaks.get(item.id):await peaks.get(item.id)
        ctx.fillStyle=item.type==='sound'?'#1e2342':'#211735';ctx.fillRect(0,0,w,h)
        for(const [i,val] of p.entries()){
            const height=h*Math.max(.024,val*.84)
            ctx.fillStyle=i/p.length<t?'#fff':item.type==='sound'?'#92dbee':'#c193f9'
            ctx.fillRect((.073+i*.01)*w,h*.5-height/2,.005*w,height)
        }
    }
    function paint(el,item,t=0){
        let c=el.querySelector('canvas')
        if(!c){
            if(!el.isConnected)return
            c=document.createElement('canvas')
            c.width=492;c.height=268;el.append(c)
        }
        const g=c.getContext('2d'),w=c.width,h=c.height
        if(item.type==='background')return wallpaper(g,w,h,item.id,t)
        if(item.type==='motion'){
            wallpaper(g,w,h,'dusk',t*.34)
            const s=previewScene(item)
            const src=item.id==='detail'||item.id==='focus'?ui.frame()||c:c
            drawScene(g,src,{w,h},{speaker:'off',scenes:[s]},t||1.3)
            return
        }
        waveform(item,g,w,h,t/item.duration)
    }
    function play(el,item){
        if(playing===el){stop();if(!atlas)paint(el,item,0);return}
        stop()
        const sound=new Audio('/sound/'+item.id+'.wav');sound.volume=.43
        wave=sound;playing=el;el.classList.add('playing')
        const follow=()=>{
            if(!el.isConnected||!wave||wave!==sound)return stop()
            paint(el,item,sound.currentTime)
            raf=requestAnimationFrame(follow)
        }
        sound.onended=()=>{stop();if(!atlas)paint(el,item,0)}
        sound.play().then(follow).catch(err=>{stop();notify(err.message)})
    }
    const stills=new Map()
    function renderStill(cover,item){
        const c=cover.querySelector('canvas')
        if(stills.has(item.id)){c.getContext('2d').drawImage(stills.get(item.id),0,0);return}
        if(item.duration)return paint(cover,item)
        const work=()=>{
            if(!cover.isConnected||hovered===cover)return
            paint(cover,item)
            const cache=document.createElement('canvas')
            cache.width=c.width;cache.height=c.height
            cache.getContext('2d').drawImage(c,0,0)
            if(!['focus','detail'].includes(item.id))stills.set(item.id,cache)
        }
        if(['iris','reef','daybreak','coal'].includes(item.id))work()
        else requestIdleCallback(work,{timeout:190})
    }
    function grid(target,list,featured=false){
        stop()
        const editing=!!context()
        const cached=new Map(Array.from(target.querySelectorAll('[data-preview]')).map(b=>[b.dataset.preview,b.closest('article')]))
        const batch=document.createDocumentFragment()
        for(const item of list){
            if(cached.has(item.id)){batch.append(cached.get(item.id));continue}
            const audio=!!item.duration
            const detail=item.bpm?item.bpm+' BPM · '+item.duration.toFixed(1)+'s':audio?item.duration.toFixed(2)+'s':name(item.type)
            const holder=document.createElement('template')
            const label=item.credit?detail+' · '+item.credit:detail
            holder.innerHTML='<article class="stockTile"><button class="stockCover" aria-label="Preview '+esc(item.name)+'" data-preview="'+item.id+'">'+poster(item)+''+(audio?'<b class="playSound">'+icon('play')+'</b>':'')+'</button><div class="assetRow"><div><b>'+esc(item.name)+'</b><small title="'+esc(label+(item.credit?' · CC0':''))+'">'+esc(label)+'</small></div><div class="row">'+(featured?'':'<button title="Save to Exports" aria-label="Save '+esc(item.name)+'" data-save="'+item.id+'">'+icon('download')+'</button>')+'<button title="'+(editing?'Add to edit':'Use on next import')+'" aria-label="Add '+esc(item.name)+'" data-asset="'+item.id+'">'+icon('plus')+'</button></div></div></article>'
            batch.append(holder.content)
        }
        target.replaceChildren(batch)
        if(!list.length)target.innerHTML='<p>Try another search.</p>'
        for(const [i,item] of list.entries()){
            const el=target.children[i],cover=el.querySelector('.stockCover')
            if(!atlas&&!cached.has(item.id))renderStill(cover,item)
            const preview=()=>{
                if(item.duration||matchMedia('(prefers-reduced-motion:reduce)').matches)return
                stop()
                hovered=cover
                const begin=performance.now()
                const animate=now=>{
                    if(!cover.isConnected||hovered!==cover)return
                    paint(cover,item,((now-begin)*.001)%(item.type==='motion'?3.7:12)+.01)
                    raf=requestAnimationFrame(animate)
                }
                raf=requestAnimationFrame(animate)
            }
            cover.onpointerenter=preview
            cover.onpointerleave=()=>{if(hovered===cover){stop();if(!atlas)paint(cover,item)}}
            cover.onclick=()=>item.duration?play(cover,item):preview()
            el.querySelector('[data-asset]').onclick=e=>{stop();apply(item);if(el.isConnected&&item.type!=='motion')accepted(e.currentTarget,icon)}
            const down=el.querySelector('[data-save]')
            if(down)down.onclick=()=>{stop();saveAsset(item).catch(fail)}
        }
        revealGrid(target)
    }
    function featured(target){
        grid(target,['iris','reef','daybreak','coal'].map(key=>catalogue.find(x=>x.id===key)),true)
    }
    function populate(){
        const target=$('assetCollection')
        if(!target)return
        stop()
        const token=++request
        const query=search.trim().toLowerCase()
        if(type!=='photos'){
            grid(target,catalogue.filter(item=>(type==='all'||item.type===type)&&(!query||[item.name,name(item.type),item.id].join(' ').toLowerCase().includes(query))))
            return
        }
        target.innerHTML='<p class="stockNote">Search Openverse for images tagged CC0. Only your search term is sent. Check each source before publishing.</p>'
        if(!external)return
        target.innerHTML+='<p>Looking for photos…</p>'
        api('stock-search',{query:external,page:openPage}).then(({items,more})=>{
            if(!$('assetCollection')||token!==request)return
            target.innerHTML='<p class="stockNote">Openverse marks these images as CC0. Verify the original source, especially for images of people, brands or artwork. <button id="ccInfo">CC0 terms</button></p>'+items.map((x,i)=>'<article class="stockTile"><button class="stockCover" data-credit="'+i+'" title="Open original source"><img loading="lazy" alt="'+esc(x.title)+'" src="/stock-thumb/'+x.id+'"></button><div class="assetRow"><div><b>'+esc(x.title)+'</b><small>'+esc(x.credit)+' · CC0</small></div><div class="row"><button data-credit="'+i+'" title="Open original source">'+icon('external-link')+'</button>'+(x.direct&&context()?'<button data-addimg="'+i+'" title="Add photo to this project">'+icon('plus')+'</button>':'')+'</div></div></article>').join('')+(!items.length?'<p>No matches.</p>':'')+'<div class="row stockNote">'+(openPage>1?button('backPhotos','Previous','arrow-left'):'')+(more?button('nextPhotos','Next','arrow-right'):'')+'</div>'
            $('ccInfo').onclick=()=>api('stock-page',{page:'license'}).catch(fail)
            for(const b of target.querySelectorAll('[data-credit]'))b.onclick=()=>api('stock-page',{key:items[+b.dataset.credit].id}).catch(fail)
            for(const b of target.querySelectorAll('[data-addimg]'))b.onclick=async()=>{
                b.disabled=true
                try{await ui.photo(items[+b.dataset.addimg])}catch(err){fail(err)}
                b.disabled=false
            }
            if($('backPhotos'))$('backPhotos').onclick=()=>{openPage--;populate()}
            if($('nextPhotos'))$('nextPhotos').onclick=()=>{openPage++;populate()}
        }).catch(err=>{if(token===request)target.innerHTML='<p class="stockNote">'+esc(err.message)+' Local assets are still available.</p>'})
    }
    request=0
    function render(target,sheet){
        const html='<div id="stockTools" class="row"><div class="segment">'+categories.map(([id,t])=>'<button data-kind="'+id+'" class="'+(type===id?'active':'')+'">'+t+'</button>').join('')+'</div><label class="findProject">'+icon('search')+'<input id="assetQuery" type="search" aria-label="Search assets" value="'+esc(search)+'" placeholder="'+(type==='photos'?'Search Openverse':'Search assets')+'"></label>'+(type==='photos'?button('queryPhotos','Search','arrow-right'):'')+'</div><div class="assetGrid" id="assetCollection"></div>'
        if(sheet){
            popup('Free assets',html)
            $('dialog').className='stockDialog'
            $('dialog').addEventListener('close',stop,{once:true})
        }else target.innerHTML='<div class="shelf"><div class="homeTitle"><h1>Assets</h1></div><p class="shelfHint">Choose an asset for your next import or save it to Exports. Music and sounds from Freesound · CC0.</p>'+html+'</div>'
        for(const b of $('stockTools').querySelectorAll('[data-kind]'))b.onclick=()=>{
            if(type===b.dataset.kind)return
            const parent=b.parentElement,previous=parent.querySelector('.active')?.getBoundingClientRect()
            const online=type==='photos'||b.dataset.kind==='photos'
            stop();type=b.dataset.kind;search='';external=''
            if(online)render(target,sheet)
            else{
                $('assetQuery').value=''
                for(const tab of parent.querySelectorAll('button'))tab.classList.toggle('active',tab===b)
                populate()
            }
            const next=$('stockTools').querySelector('[data-kind="'+type+'"]')
            glide(next,previous)
            next.scrollIntoView({block:'nearest',inline:'nearest'})
        }
        const input=$('assetQuery')
        input.oninput=()=>{search=input.value;if(type!=='photos')populate()}
        if(type==='photos'){
            const send=()=>{external=input.value.trim();openPage=1;populate()}
            $('queryPhotos').onclick=send
            input.onkeydown=e=>{if(e.key==='Enter')send()}
        }
        populate()
    }
    return {featured,stop,useAtlas:()=>{atlas=true},show:target=>render(target,false),open:category=>{if(typeof category==='string'){type=category;search='';external=''}ui.pause();render(null,true)}}
}
