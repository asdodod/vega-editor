// Decode the first frame after the next gap while the current clip plays.
// Adjacent pieces of one take can stay on the same decoder indefinitely.
const contiguous=(end,start)=>Math.abs(start-end)<.0005
const events=['onclick','onseeked','onloadeddata','onwaiting','onended','onerror']
export function cutBuffer(mix){
    let spare,target
    function release(){
        if(!spare)return
        spare.onloadedmetadata=null
        spare.pause()
        spare.removeAttribute('src')
        spare.load()
        target=undefined
    }
    function prepare(video,cuts,part){
        while(part+1<cuts.length&&contiguous(cuts[part][1],cuts[part+1][0]))part++
        const start=cuts[part+1]?.[0]
        if(start===undefined||!video.src)return
        if(!spare){
            spare=document.createElement('video')
            spare.playsInline=true
            spare.preload='auto'
        }
        if(spare.src===video.src&&target===start)return
        target=start
        spare.muted=true
        if(spare.src!==video.src)spare.src=video.src
        if(spare.readyState)spare.currentTime=start
        else spare.onloadedmetadata=()=>{
            spare.onloadedmetadata=null
            spare.currentTime=target
        }
    }
    function advance(video,cuts,part,failed){
        const start=cuts[part+1][0]
        if(contiguous(cuts[part][1],start))return video
        if(target!==start||spare.src!==video.src||spare.error||spare.readyState<2||
            spare.seeking||Math.abs(spare.currentTime-start)>.002){
            // Short first clip, slow disk or unsupported second decoder.
            video.currentTime=start
            return video
        }
        const next=spare
        spare=video;target=undefined
        video.pause()
        next.muted=video.muted
        next.playbackRate=video.playbackRate
        next.hidden=video.hidden
        video.onloadedmetadata=null
        for(const key of events){next[key]=video[key];video[key]=null}
        if(video.parentNode){
            next.id=video.id;video.removeAttribute('id')
            video.replaceWith(next)
        }
        mix.useVideo(next)
        next.play().catch(err=>{if(!next.paused||err.name!=='AbortError')failed()})
        return next
    }
    return {prepare,advance,release}
}
