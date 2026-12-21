import {findAsset} from './assets.mjs'
import {clockAt,lengthOf,locate,clamp} from './engine.mjs'
// Old projects stored one looping bed. New audio clips use edit time and retain
// their own media position when a user moves or trims the left handle.
export function editDuration(o){
    return (o.audioClips||[]).reduce((end,c)=>Math.max(end,c.at+c.length),lengthOf(o.cuts))
}
export function newAudio(item,at=0,volume=35){
    const clip={id:item.id,name:item.name,duration:item.duration,at,offset:0,length:item.duration,volume,fadeIn:0,fadeOut:0,duck:false}
    if(!findAsset(item.id)&&item.peaks)clip.peaks=item.peaks
    return clip
}
export function audioItems(o){
    if(Array.isArray(o.audioClips))return o.audioClips
    const prev=findAsset(o.music)
    return prev?.type==='music'?[{...newAudio(prev,0,o.musicVolume??14),length:lengthOf(o.cuts),loop:true,fadeIn:.14,fadeOut:.48,duck:o.duck!==false}]:[]
}
export function withAudio(o,clips){
    const first=clips.find(c=>findAsset(c.id)?.type==='music')
    return {...o,audioClips:clips,music:first?.id??null,musicVolume:first?.volume>100?100:first?.volume??o.musicVolume??14}
}
export function audioURL(project,id){
    if(findAsset(id))return '/sound/'+id+'.wav'
    if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Invalid audio reference.')
    return '/file/'+encodeURIComponent(project)+'/music-'+id+'.wav'
}
export function fadeGain(c,t){
    const pos=t-c.at
    if(c.muted||pos<0||pos>=c.length)return 0
    return (c.volume/100)*Math.min(1,c.fadeIn?pos/c.fadeIn:1,c.fadeOut?(c.length-pos)/c.fadeOut:1)
}
export function soundPlan(m,o){
    const duration=editDuration(o),videoLength=lengthOf(o.cuts),tracks=audioItems(o)
    const music=findAsset(o.music)?.type==='music'?findAsset(o.music):null
    const cues=[]
    const add=({id,start,volume,offset=0,length})=>{
        const asset=findAsset(id)
        if(!volume||asset?.type!=='sound'||!o.cuts.some(([a,b])=>start>=a&&start<b))return
        const at=clockAt(o.cuts,start)
        const span=Math.min(length??asset.duration,asset.duration-offset)
        if(span>0)cues.push({id,at,end:at+span,offset,length:span,volume:volume/100})
    }
    for(const cue of o.sounds||[])add(cue)
    if(o.soundFx){
        let last=-1
        for(const [start] of m.clicks||[]){
            if(start-last<.043)continue
            add({id:'mouse',start,volume:o.clickVolume??30})
            last=start
        }
    }
    cues.sort((a,b)=>a.at-b.at)
    const levels=m.audio||[]
    const peak=o.level?levels.filter(v=>v>.002).sort((a,b)=>b-a):[]
    const gain=peak.length?clamp(.14/peak[Math.floor(peak.length*.08)],.45,3):1
    const source=m.sound?o.volume/100*gain:0
    const envelope=[]
    if(source&&tracks.some(c=>c.duck)){
        let last=1
        for(let q=0;q<=Math.ceil(duration*8);q++){
            const i=Math.floor(locate(o.cuts,Math.min(duration,q/8+.10))*4)
            const loud=q/8<videoLength?(levels[i]||0)*source:0
            const next=loud>.018?.28:1
            last+=(next-last)*(next<last?.87:.16)
            envelope.push(last)
        }
    }
    function trackGain(c,t){
        const value=fadeGain(c,t)
        if(!c.duck||!envelope.length)return value
        const i=Math.floor(t*8),a=envelope[i]??1,b=envelope[i+1]??a
        return value*(a+(b-a)*(t*8-i))
    }
    return {duration,source,cues,music,tracks,trackGain,project:m.id,musicGain:t=>tracks.length?trackGain(tracks[0],t):0}
}

// Anchor the mix to the edit clock. Stream long imports to avoid keeping an
// entire concert or podcast as uncompressed float samples in the WebView.
export function previewMixer(video,notify){
    let ac,bus,sourceGain,plan,epoch=0,base=0,rate=1,index=0,started=false
    const connected=new WeakSet()
    function useVideo(next){
        video=next
        if(ac&&!connected.has(video)){
            ac.createMediaElementSource(video).connect(sourceGain)
            connected.add(video)
        }
        video.volume=sourceGain?1:clamp(plan.source,0,1)
    }
    const cache=new Map(),voices=new Set(),scheduled=new Set(),streams=new Map()
    function stop(){
        epoch++;started=false
        for(const v of voices){v.node.onended=null;v.node.stop();v.node.disconnect();v.gain.disconnect()}
        for(const v of streams.values())v.audio.pause()
        voices.clear();scheduled.clear()
    }
    function release(stream){
        stream.audio.pause();stream.audio.removeAttribute('src');stream.audio.load()
        stream.node.disconnect();stream.gain.disconnect()
    }
    function configure(m,o){
        stop()
        plan=soundPlan(m,o)
        const keep=new Set(plan.tracks.map(c=>audioURL(m.id,c.id)))
        for(const url of cache.keys())if(!keep.has(url)&&!url.startsWith('/sound/'))cache.delete(url)
        for(const [idx,s] of streams)if(!plan.tracks[idx]||audioURL(m.id,plan.tracks[idx].id)!==s.url){release(s);streams.delete(idx)}
        video.volume=sourceGain?1:clamp(plan.source,0,1)
        if(sourceGain)sourceGain.gain.value=plan.source
    }
    async function sample(url){
        if(!cache.has(url))cache.set(url,fetch(url).then(r=>{
            if(!r.ok)throw Error('Could not load sound.')
            return r.arrayBuffer()
        }).then(b=>ac.decodeAudioData(b)).catch(e=>{cache.delete(url);throw e}))
        return cache.get(url)
    }
    function voice(c,track){
        const current=epoch
        sample(audioURL(plan.project,c.id)).then(buffer=>{
            if(epoch!==current)return
            const when=base+c.at/rate
            const elapsed=Math.max(0,(ac.currentTime-when)*rate)
            const offset=(c.offset||0)+elapsed
            const length=c.length??buffer.duration
            if(elapsed>=length||!c.loop&&offset>=buffer.duration)return
            const node=ac.createBufferSource(),gain=ac.createGain()
            node.buffer=buffer;node.loop=!!c.loop;node.playbackRate.value=rate
            gain.gain.value=track?plan.trackGain(c,c.at+elapsed):c.volume
            node.connect(gain).connect(bus)
            const entry={node,gain,c:track?c:null}
            voices.add(entry)
            node.onended=()=>{voices.delete(entry);node.disconnect();gain.disconnect()}
            node.start(Math.max(ac.currentTime,when),offset%buffer.duration)
            node.stop(base+(c.at+length)/rate)
        }).catch(err=>{if(epoch===current)notify(err.message)})
    }
    function streamClip(c,i,t){
        const pos=t-c.at
        let v=streams.get(i)
        if(pos<0||pos>=c.length||c.muted){v?.audio.pause();return}
        if(!v){
            const audio=new Audio(),gain=ac.createGain(),url=audioURL(plan.project,c.id)
            const node=ac.createMediaElementSource(audio)
            node.connect(gain).connect(bus)
            audio.preload='auto';audio.src=url
            audio.onerror=()=>{if(streams.get(i)?.audio===audio)notify('Could not read the audio file.')}
            v={audio,node,gain,url};streams.set(i,v)
        }
        const a=v.audio,start=(pos+c.offset)%c.duration
        if(a.paused||!a.seeking&&Math.abs(a.currentTime-start)>.12)a.currentTime=start
        if(a.playbackRate!==rate)a.playbackRate=rate
        a.loop=!!c.loop
        v.gain.gain.setTargetAtTime(plan.trackGain(c,t),ac.currentTime,.012)
        if(a.paused&&!a.error)a.play().catch(()=>{})
    }
    function sync(t,force=false){
        if(!plan||(!plan.cues.length&&!plan.tracks.length&&plan.source<=1&&!ac))return
        if(!ac){
            ac=new AudioContext()
            bus=ac.createGain();sourceGain=ac.createGain()
            const limiter=ac.createDynamicsCompressor()
            limiter.threshold.value=-1;limiter.knee.value=1;limiter.ratio.value=18
            limiter.attack.value=.003;limiter.release.value=.055
            sourceGain.connect(limiter)
            useVideo(video)
            bus.connect(limiter);limiter.connect(ac.destination)
            video.volume=1;sourceGain.gain.value=plan.source
        }
        if(ac.state==='suspended')ac.resume().catch(()=>{})
        if(force||!started||rate!==video.playbackRate||Math.abs((ac.currentTime-base)*rate-t)>.095){
            stop();started=true;index=0
            rate=video.playbackRate;base=ac.currentTime-t/rate
        }
        bus.gain.value=video.muted?0:1
        plan.tracks.forEach((c,i)=>{
            if(c.duration>90&&!findAsset(c.id))return streamClip(c,i,t)
            if(c.muted||scheduled.has(i)||t+.2*rate<c.at||t>=c.at+c.length)return
            scheduled.add(i);voice(c,true)
        })
        for(const {c,gain} of voices)if(c)gain.gain.setTargetAtTime(plan.trackGain(c,Math.max(t,c.at)),ac.currentTime,.008)
        while(index<plan.cues.length&&plan.cues[index].at<t+.12*rate){
            const cue=plan.cues[index++]
            if(cue.end>t)voice(cue,false)
        }
    }
    function close(){
        stop();cache.clear()
        for(const v of streams.values())release(v)
        streams.clear()
        if(ac&&ac.state!=='closed')ac.close().catch(()=>{})
    }
    return {stop,configure,sync,close,useVideo}
}

