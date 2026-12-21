import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {photoBytes} from './project-files.mjs'
import {captionPreset} from './web/transcript.mjs'
import {validate} from './media.mjs'
import {catalogue,findAsset} from './web/assets.mjs'
import {clamp,lengthOf,locate,clockAt,defaults,reviewFrames} from './web/engine.mjs'
import {trimTime,sourceFile} from './web/editing.mjs'
import {createEffect,effectRecipe,webcamRecipe,localCameraRequest,stripVideoPaths} from './web/effects.mjs'
import {newAudio,audioItems,withAudio} from './web/mixer.mjs'
import {titles} from './web/titles.mjs'
import {invoke,transcriptFor,quietSpans} from './intelligence.mjs'
import {evidenceSheets} from './critic.mjs'
import {observeVideo} from './vision.mjs'
import {focusPlan,putZoom,applyRegion} from './focus.mjs'
import {blurEnabled,withMotionBlur,cleanScreen} from './web/motion.mjs'
import {musicStyles,musicRequest,privateLinks} from './web/music-request.mjs'
import {addBed,importTrack} from './web-audio.mjs'
import {effectInventory,soundCommand,applySoundCommand,protectAudio} from './web/sound-edits.mjs'

const tidy=(s,n=1200)=>typeof s==='string'?s.trim().slice(0,n):''
const numeric=(n,d,a,b)=>Number.isFinite(n)?clamp(n,a,b):d
const round=n=>+n.toFixed(3)
function spans(o,start,end){
    const out=[]
    let at=0
    for(const [a,b] of o.cuts){
        const lo=Math.max(0,start-at),hi=Math.min(end-at,b-a)
        if(hi-lo>=.021)out.push([a+lo,Math.min(a+hi,b)])
        at+=b-a
    }
    return out
}
function placePhoto(o,ref,ranges,presentation,x,y){
    if(!o.sources?.some(a=>a.id===ref.id))o.sources=[...o.sources||[],{id:ref.id,label:'',note:'',photo:true,png:ref.png}]
    const start=ranges[0][0],end=ranges.at(-1)[1]
    // Scene times are in source seconds. Preserve both sides of a replaced interval.
    const rest=(o.scenes||[]).flatMap(s=>{
        if(s.end<=start||s.start>=end)return [s]
        const parts=[]
        if(start-s.start>=.02)parts.push({...s,end:start})
        if(s.end-end>=.02)parts.push({...s,start:end})
        return parts
    })
    rest.push({kind:'source',asset:ref.id,text:'',start,end,x,y,presentation})
    o.scenes=rest.sort((a,b)=>a.start-b.start)
}
export function execute(m,current,reply,reset=false,photos=[],videos=[],regions=[]){
    let o=reset?{...defaults(m),bg:m.blank?4:0}:structuredClone(current)
    if(videos.length)o.videos=[...(o.videos||[]),...videos]
    const d=lengthOf(o.cuts),cuts=[],keep=[],changes=[],skipped=[],created=[]
    const priorEffects=[...(o.effects||[])],added=[],jumps=[]
    const priorSounds=[...(o.sounds||[])]
    const visibleSounds=new Set(priorSounds.filter(c=>o.cuts.some(([l,r])=>c.start>=l&&c.start<r)))
    const onTimeline=(o.scenes||[]).filter(s=>s.kind==='source')
    let cursor
    for(const item of (reply.operations||[]).slice(0,100)){
        const action=item.action,word=tidy(item.text,300),value=item.value
        const region=['focus','zoom','highlight'].includes(action)&&regions.find(row=>row.id===word)
        const a=numeric(region?region.start:item.start,0,0,d),b=numeric(region?region.end:item.end,d,0,d)
        const x=numeric(item.x,.5,0,1),y=numeric(item.y,.5,0,1)
        const ranges=spans(o,a,b)
        const t=locate(o.cuts,a)
        const number=(base,min,max)=>numeric(value,base,min,max)
        const color=/^#[0-9a-f]{6}$/i.test(item.color)?item.color:'#ffffff'
        switch(action){
            case 'effect':case 'replace_effect':{
                if(!ranges.length){skipped.push('effect time');continue}
                const prior=action==='replace_effect'?priorEffects[value-1]:null
                const index=prior?o.effects.indexOf(prior):-1
                if(action==='replace_effect'&&index<0){skipped.push('effect number');continue}
                try{
                    if(typeof item.text!=='string'||item.text.length>24000)throw Error('Effect description too large')
                    const recipe=JSON.parse(item.text)
                    const extra=[]
                    for(const n of recipe.nodes||[]){
                        if(n.kind==='photo'&&n.attachment){
                            const ref=photos[n.attachment-1]
                            if(!ref)throw Error('Attach the requested photo')
                            let slot=[...(o.sources||[]),...extra].findIndex(s=>s.id===ref.id)
                            if(slot<0){slot=(o.sources?.length||0)+extra.length;extra.push({id:ref.id,label:'',note:'',photo:true,png:ref.png})}
                            n.slot=slot+1
                        }
                    }
                    const sources=[...(o.sources||[]),...extra]
                    const effect=createEffect({...o,sources},recipe,ranges[0][0],ranges.at(-1)[1])
                    if(extra.length)o.sources=sources
                    if(index<0)o.effects=[...(o.effects||[]),effect]
                    else o.effects[index]=effect
                    created.push(effectRecipe(effect,o))
                }catch(err){skipped.push('effect · '+(err instanceof SyntaxError?'Invalid layer data':err.message));continue}
                break
            }
            case 'remove_effect':{
                const index=o.effects?.indexOf(priorEffects[value-1])??-1
                if(index<0){skipped.push(action);continue}
                o.effects.splice(index,1);break
            }
            case 'resize_photo':{
                const scene=onTimeline[value-1],size=Number(word)
                if(!scene||!Number.isFinite(size)||size<2.5||size>100){skipped.push(action);continue}
                Object.assign(scene,{presentation:'overlay',photoScale:size/100,x,y})
                break
            }
            case 'move_photo':case 'remove_photo':{
                const scene=Number.isInteger(value)&&onTimeline[value-1]
                const ref=scene&&o.sources?.find(r=>r.id===scene.asset)
                if(!ref||!o.scenes.includes(scene)||action==='move_photo'&&!ranges.length){skipped.push(action);continue}
                o.scenes=o.scenes.filter(s=>s!==scene)
                if(action==='move_photo'){
                    const placement=['fill','overlay','fit'].includes(word)?word:scene.presentation
                    placePhoto(o,ref,ranges,placement,x,y)
                    const insert=o.scenes.find(s=>s.asset===ref.id&&s.start===ranges[0][0])
                    if(scene.mark)insert.mark=scene.mark
                    if(scene.photoScale&&placement==='overlay')insert.photoScale=scene.photoScale
                }
                break
            }
            case 'photo':{
                const ref=Number.isInteger(value)&&photos[value-1]
                if(!ref||!ranges.length){skipped.push('photo '+value);continue}
                placePhoto(o,ref,ranges,['fill','overlay'].includes(word)?word:'fit',x,y)
                break
            }
            case 'cut':case 'keep':
                if(!ranges.length){skipped.push(action);continue}
                ;(action==='cut'?cuts:keep).push([a,b]);break
            case 'focus':case 'highlight':case 'zoom':
                if(region||action!=='zoom'){
                    const jump=applyRegion(m,o,region,item,ranges,added)
                    if(!jump){skipped.push('text region');continue}
                    jumps.push(jump);cursor??=jump.at
                    if(action==='focus')changes.push('zoom')
                    break
                }
                if(m.blank||!ranges.length){skipped.push(action);continue}
                if(!ranges.map(([l,r])=>putZoom(o,[l,r,x,y,number(1.55,1.05,3),'manual'],added)).some(Boolean)){skipped.push('overlapping zoom');continue}
                jumps.push({name:'Zoom',at:round((a+b)/2)})
                cursor??=(a+b)/2;break
            case 'clear_zooms':o.zooms=[...added];break
            case 'title':o.title=word.slice(0,180);break
            case 'short_label':
                if(!o.short||!Number.isInteger(value)||value<1||value>o.short.labels.length){skipped.push(action);continue}
                o.short.labels[value-1]=word.slice(0,72);break
            case 'title_style':{
                const layer=Number.isInteger(value)&&o.layers?.[value-1]
                if(layer?.kind!=='text'||!titles.some(([id])=>id===word)){skipped.push(action);continue}
                layer.style=word;layer.color=color;break
            }
            case 'caption':
                if(value>0&&!(o.importedWords||m.words)?.length){skipped.push('captions need a transcript');continue}
                if(value>0&&['clean','impact','pulse','karaoke','popup'].includes(word))o=captionPreset(o,word)
                o.captions=value>0;break
            case 'ratio':
                if(!['portrait','source','wide','square'].includes(word)){skipped.push(action);continue}
                o.ratio=word;if(word!=='portrait')delete o.short;break
            case 'fit':o.fit=word==='cover'?'cover':'contain';break
            case 'volume':o.volume=number(100,0,200);break
            case 'music':
                if(!word||word==='off'){delete o.music;o.audioClips=[];break}
                if(word==='current'){
                    const clips=audioItems(o)
                    if(!clips.length){skipped.push('music');continue}
                    o=withAudio(o,clips.map(c=>({...c,volume:number(14,0,100)})));break
                }
                if(findAsset(word)?.type!=='music'){skipped.push(action);continue}
                o=withAudio(o,[{...newAudio(findAsset(word),0,number(14,0,100)),length:d,loop:true,duck:true}]);break
            case 'sound':
                if(findAsset(word)?.type!=='sound'||a>=d){skipped.push(action);continue}
                o.sounds=[...o.sounds||[],{id:word,start:t,volume:number(42,0,100)}];break
            case 'remove_sound':case 'move_sound':case 'sound_volume':{
                // Indices always refer to the timeline before the first operation.
                const cue=Number.isInteger(value)&&priorSounds[value-1]
                const index=cue?o.sounds?.indexOf(cue):-1
                if(!(index>=0)||!visibleSounds.has(cue)){skipped.push('sound effect '+value);continue}
                if(action==='remove_sound')o.sounds.splice(index,1)
                else if(action==='move_sound'){
                    if(!Number.isFinite(item.start)||item.start<0||item.start>=d){skipped.push('sound time');continue}
                    cue.start=t
                }else{
                    const level=Number(word)
                    if(!word||!Number.isFinite(level)||level<0||level>100){skipped.push('sound level');continue}
                    cue.volume=level
                }
                break
            }
            case 'clear_sounds':{
                const rest=(o.sounds||[]).filter(c=>!visibleSounds.has(c))
                if(rest.length===(o.sounds?.length||0)){skipped.push('no visible sound effects');continue}
                o.sounds=rest;break
            }
            case 'click_sound':
                if(!Number.isFinite(value)||value<0||value>100){skipped.push('click level');continue}
                o.soundFx=value>0
                if(value)o.clickVolume=value
                break
            case 'wallpaper':
                if(['white','black'].includes(word)){delete o.wallpaper;o.bg=word==='black'?4:5}
                else if(findAsset(word)?.type==='background')o.wallpaper=word
                else{skipped.push(action);continue}
                if(!m.blank&&!o.pad)o.pad=8
                break
            case 'padding':o.pad=number(8,0,30);break
            case 'pointer':o.show=value>0;break
            case 'blur':{
                const amount=number(50,0,100)
                const target={cursor:'blur',zoom:'zoomBlur',pan:'panBlur'}[word]
                if(typeof target==='string'){
                    o[target]=amount
                    if(amount)o.motionBlur=true
                }else{
                    o=withMotionBlur(o,amount>0)
                    if(amount)Object.assign(o,{blur:amount,zoomBlur:amount,panBlur:amount})
                }
                break
            }
            case 'clean_screen':o=cleanScreen(o,m);break
            case 'chapter':
                if(!word){skipped.push(action);continue}
                o.chapters=[...o.chapters||[],{start:t,title:word.slice(0,130)}].sort((x,y)=>x.start-y.start);break
            case 'layer_text':case 'layer_box':case 'layer_dot':{
                const kind=action.slice(6)
                if(!ranges.length||(kind==='text'&&!word)){skipped.push(action);continue}
                o.layers=[...o.layers||[],{kind,start:ranges[0][0],end:ranges.at(-1)[1],text:word,x,y,color,size:number(8,1,kind==='text'?36:100)}]
                break
            }
            case 'remove_layer':{
                const index=Math.floor(value)-1
                if(!o.layers?.[index]){skipped.push(action);continue}
                o.layers.splice(index,1);break
            }
            case 'clear_layers':o.layers=[];break
            default:skipped.push('unsupported');continue
        }
        if(['effect','replace_effect','photo','move_photo','layer_text','zoom','sound','chapter','cut','keep'].includes(action))cursor??=Math.min(d-.01,a+Math.min(.45,(b-a)*.5))
        changes.push(action)
    }
    const merge=list=>{
        const result=[]
        for(const [l,r] of list.sort((a,b)=>a[0]-b[0])){
            if(result.length&&l<=result.at(-1)[1])result.at(-1)[1]=Math.max(result.at(-1)[1],r)
            else result.push([l,r])
        }
        return result
    }
    if(keep.length&&cuts.length)throw Error('Choose either the parts to keep or the parts to remove. No changes applied.')
    if(keep.length){
        const ranges=merge(keep).flatMap(([a,b])=>spans(o,a,b))
        if(!ranges.length)throw Error('That would remove every clip. No changes applied.')
        o.cuts=ranges;cursor=0
    }
    for(const [a,b] of merge(cuts).reverse()){
        const next=trimTime(o,a,b)
        if(!next)throw Error('That would remove too much footage. No changes applied.')
        o=next;cursor=Math.max(0,a-.4)
    }
    if((o.sources?.length||0)>30)throw Error('Up to 30 images per project. Remove an image in Photos and try again.')
    validate(m,o)
    const changed=changes.length&&JSON.stringify(o)!==JSON.stringify(current)
    const destinations=changed?jumps.map(s=>({...s,at:round(clockAt(o.cuts,locate(reset?[[0,m.duration]]:current.cuts,s.at)))})):[]
    return {reply:skipped.length&&!changed?'No changes applied.':tidy(reply.reply,2600),changes:changed?changes:[],skipped,edit:changed?o:null,position:destinations[0]?.at??cursor??null,jumps:destinations,...(created.length&&changed?{created}:{})}
}
async function attachments(data){
    if(data===undefined)return []
    if(!Array.isArray(data)||data.length>6)throw Error('Attach up to 6 photos at a time.')
    const list=[]
    for(const item of data){
        const bytes=await photoBytes(item)
        list.push({id:randomUUID(),bytes,png:bytes[0]===137})
    }
    return list
}
function savePhotos(dir,photos,result){
    if(!result.edit)return result
    const written=[]
    try{
        for(const photo of photos){
            if(!result.edit.sources?.some(ref=>ref.id===photo.id))continue
            const f=path.join(dir,sourceFile(photo))
            fs.writeFileSync(f,photo.bytes,{flag:'wx'})
            written.push(f)
        }
    }catch(e){
        for(const f of written)fs.unlinkSync(f)
        throw e
    }
    return result
}
export async function chat(dir,m,current,data,job,call=invoke,download=importTrack){
    const photos=await attachments(data.photos)
    if(data.localPhotos===true){
        if(!photos.length)throw Error('Choose a photo first.')
        job.title='Adding photos'
        const d=lengthOf(current.cuts),at=numeric(data.position,0,0,d)
        const start=m.blank&&!current.scenes?.length?0:Math.min(at,Math.max(0,d-.4*photos.length))
        const span=Math.min((d-start)/photos.length,m.blank?d:3)
        if(span<.05)throw Error('This edit is too short for all the photos.')
        const operations=photos.map((_,i)=>({action:'photo',value:i+1,start:start+i*span,end:start+(i+1)*span,
            x:.5,y:.5,text:data.presentation}))
        const result=execute(m,current,{operations},false,photos)
        if(result.skipped.length)throw Error('Try moving the playhead earlier in the clip.')
        return savePhotos(dir,photos,result)
    }
    const raw=stripVideoPaths(tidy(data.message,16000))
    const web=data.web!==false,online=musicRequest(raw)
    const request=online.clean
    if(!request)throw Error('Write a message first.')
    const localSound=!photos.length&&!data.overlay&&!data.reset&&soundCommand(request)
    if(localSound){
        const result=applySoundCommand(current,localSound,request)
        if(result.edit)validate(m,result.edit)
        return result
    }
    if(online.intent&&!web)throw Error('Turn on Web to import music from the internet.')
    if(online.multiple)throw Error('Import one web track at a time.')
    const reset=data.reset===true
    const o=reset?{...defaults(m),bg:m.blank?4:0}:current
    const d=lengthOf(o.cuts)
    const videos=[]
    if(data.overlay){
        const ref=data.overlay
        if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(ref.id)||!fs.existsSync(path.join(dir,'overlay-'+ref.id+'.mp4')))throw Error('Attach a local video to this project first.')
        videos.push({id:ref.id,w:ref.w,h:ref.h,duration:ref.duration,name:tidy(ref.name,110)})
    }
    const videoList=[...o.videos||[],...videos]
    const direct=localCameraRequest(request)
    if(direct&&!photos.length){
        if(!videos.length&&!videoList.length&&m.blank)throw Error('Attach a video first.')
        const video=videoList.at(-1)
        const recipe=webcamRecipe(videoList.length,direct)
        const plan={reply:'Added a video layer with a circular mask. Select Webcam on the timeline to move it or change the outline.',operations:[
            {action:'effect',start:0,end:video?Math.min(d,video.duration):d,text:JSON.stringify(recipe)}]}
        return execute(m,current,plan,reset,[],videos)
    }
    const history=(Array.isArray(data.history)?data.history:[]).slice(-10).map(e=>({role:e.role==='user'?'user':'assistant',text:privateLinks(stripVideoPaths(tidy(e.text,1400)))}))
    const directMusic=online.fast&&!photos.length&&!videos.length
    const timeline=t=>round(clockAt(o.cuts,t))
    const evidence={request,history,blankCanvas:!!m.blank,fromOriginal:reset,playhead:numeric(data.position,0,0,d),duration:round(d),
        web:{enabled:web,styles:web?musicStyles:[],musicRequested:online.intent,attachedAudioLink:!!online.url},
        format:o.ratio,dimensions:[m.w,m.h],fit:o.fit,clips:o.cuts.map(([l,r])=>[timeline(l),timeline(r)]),
        motion:{blur:blurEnabled(o),screenStyle:o.screenStyle||'custom'},
        videos:videoList.map(({w,h,duration},i)=>({slot:i+1,w,h,duration,attachedNow:i>=(o.videos?.length||0)})),
        effects:(o.effects||[]).map((e,i)=>({index:i+1,start:timeline(e.start),end:timeline(e.end),recipe:effectRecipe(e,o)})),
        audioTracks:audioItems(o).map((c,i)=>({index:i+1,start:c.at,length:c.length,volume:c.volume,muted:!!c.muted})),
        soundEffects:effectInventory(o).filter(e=>e.visible),
        clickSounds:{enabled:!!o.soundFx,volume:o.clickVolume??30,recordedClicks:m.clicks.length},
        layers:(o.layers||[]).map((l,i)=>({...l,index:i+1,start:timeline(l.start),end:timeline(l.end)})),
        timelinePhotos:(o.scenes||[]).filter(s=>s.kind==='source').map((s,i)=>({index:i+1,start:timeline(s.start),end:timeline(s.end),display:s.presentation||'document',x:s.x,y:s.y})),
        short:o.short?{style:o.short.id,labels:o.short.labels}:undefined,
        zooms:o.zooms.slice(0,125).map(([l,r,x,y,z])=>[timeline(l),timeline(r),x,y,z]),
        title:o.title,wallpaper:o.wallpaper,volume:o.volume,music:o.music,captions:!!o.captions,hasWords:!!(o.importedWords||m.words)?.length,
        highlights:m.marks.map(timeline).slice(0,100),quiet:quietSpans(m,o),assets:catalogue.filter(v=>v.type!=='motion').map(v=>[v.id,v.type,v.name]),
        transcript:data.speech===true?transcriptFor(m,o,true):undefined}
    if(photos.length)evidence.attachedPhotos=photos.map((photo,i)=>({number:i+1,file:'photo-'+(i+1)+(photo.png?'.png':'.jpg')}))
    let pages=[]
    if(!directMusic&&data.frames===true&&data.vision==='timeline'){
        const view=await observeVideo(dir,m,o,evidence.playhead,job)
        pages=view.pages
        evidence.video=view.info
        evidence.sampleTimes=pages.flatMap(p=>p.times)
    }else if(!directMusic&&data.frames===true){
        const frames=reviewFrames(m,o,'balanced',30)
        const subset=frames.length<=12?frames:Array.from({length:12},(_,i)=>frames[Math.round((frames.length-1)*i/11)])
        pages=await evidenceSheets(dir,m,o,subset,30,job)
        evidence.sampleTimes=pages.flatMap(v=>v.times)
    }
    job.title='Astra · Editing your project'
    const images=photos.length||pages.length?async cwd=>{
        const write=(name,bytes)=>{
            const file=path.join(cwd,name)
            fs.writeFileSync(file,bytes,{flag:'wx'})
            return file
        }
        return [...photos.map(({bytes},i)=>write(evidence.attachedPhotos[i].file,bytes)),
            ...pages.map(({jpeg},i)=>write('timeline-'+i+'.jpg',jpeg))]
    }:undefined
    const result=directMusic?{operations:[],reply:''}:await call('chat',evidence,{model:'gpt-6.3-astra',effort:data.effort||'default',job,images,web})
    if(job.cancelled)throw Error('Request cancelled.')
    const plan=protectAudio(focusPlan(result,request,evidence.video,evidence.playhead),request,o)
    const wanted=plan.operations.find(op=>op.action==='web_music')
    // Download only on the current user's instruction. Neither prior chat,
    // external content nor generated operation text can nominate a URL.
    plan.operations=plan.operations.filter(op=>op.action!=='web_music'&&(!online.intent||op.action!=='music'))
    const applied=execute(m,current,plan,reset,photos,videos,evidence.video?.regions)
    if(evidence.video)applied.vision={frames:evidence.video.frames,targets:evidence.video.regions.length,analyzed:evidence.video.analyzed}
    if(job.webSearched)applied.searched=true
    if(wanted&&!online.intent)applied.skipped.push('No web track imported. Ask to add music from the web.')
    if(online.url||request!==raw)applied.messageForHistory=request+(photos.length?' ['+photos.length+' photos]':'')
    let track
    try{
        if(online.intent){
            const base=applied.edit||o
            const style=online.style||wanted?.text?.toLowerCase()?.trim()
            try{
                track=await download(dir,{url:online.url,style},base,job)
                if(job.cancelled)throw Error('Import cancelled.')
                applied.edit=validate(m,addBed(base,track,wanted?.value))
                applied.changes.push('web_music')
                const {provider,source,by,license}=track.sourceInfo
                const label=[track.name,by,provider,license].filter(Boolean).join(' · ')
                applied.reply=(applied.reply?applied.reply+'\n':'')+label+(source?'\n'+source:'')
                applied.musicSource=track.sourceInfo
            }catch(err){
                if(track||!applied.edit||job.cancelled)throw err
                applied.skipped.push('Music import · '+err.message)
                applied.reply='Only the other edits were applied. Music import failed.'
            }
        }
        return savePhotos(dir,photos,applied)
    }catch(error){
        if(track&&/^[a-f0-9-]{36}$/.test(track.id))fs.rmSync(path.join(dir,'music-'+track.id+'.wav'),{force:true})
        throw error
    }
}

