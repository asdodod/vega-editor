import {analyze} from './analysis.mjs'
import {lengthOf,clockAt,locate} from './web/engine.mjs'
import {audioItems,newAudio,withAudio} from './web/mixer.mjs'
import {captionPreset,syncVoice} from './web/transcript.mjs'
import {findAsset} from './web/assets.mjs'
import {validate} from './media.mjs'
import {addBed} from './web-audio.mjs'

function pick(o,kind,index){
    const all=audioItems(o)
    if(Number.isInteger(index))return all[index]
    const active=all.filter(c=>!c.muted&&c.volume)
    if(kind==='beat')return active.find(c=>c.webBed||c.loop||findAsset(c.id)?.type==='music')||
        active.sort((a,b)=>b.length-a.length)[0]
    const voices=active.filter(c=>!c.webBed&&!c.loop&&!findAsset(c.id))
    return voices.findLast(c=>/elevenlabs|voice|speech|narrat|голос|озвуч/i.test(c.name))||voices.at(-1)
}
export function timelineBeats(o,clip,beats){
    const end=lengthOf(o.cuts),list=[]
    if(!clip){
        for(const [t,v] of beats)if(o.cuts.some(([a,b])=>t>=a&&t<b))list.push([clockAt(o.cuts,t),v])
    }else{
        for(let start=clip.at-clip.offset;start<Math.min(end,clip.at+clip.length);start+=clip.duration){
            for(const [time,v] of beats){
                const t=start+time
                if(t>=clip.at&&t<Math.min(end,clip.at+clip.length))list.push([+t.toFixed(3),v])
            }
            if(!clip.loop||!beats.length||list.length>4000)break
        }
    }
    return list
}
export async function rhythmFor(dir,m,o,clip,job){
    const {rhythm}=await analyze(dir,m,{audioId:clip?.id,rhythm:true},job)
    if(!rhythm)return null
    const hits=timelineBeats(o,clip,rhythm.beats)
    return {...rhythm,hits}
}
export function beatEdit(o,clip,map){
    if(!map?.bpm||map.hits.length<2)throw Error('No clear beat in this section. Select a music track with a steady pulse.')
    const period=60/map.bpm,d=lengthOf(o.cuts)
    const accents=[]
    for(const [t,level] of map.hits){
        if(t<.18||d-t<.24||t-(accents.at(-1)?.[0]??-10)<period*1.75)continue
        if(level<.12&&accents.length&&t-accents.at(-1)[0]<period*3.7)continue
        accents.push([t,level])
        if(accents.length>=96)break
    }
    const cuts=o.cuts.map(c=>c.slice()),zooms=o.zooms.slice()
    let count=0
    for(const [t,level] of accents){
        const a=locate(o.cuts,t),i=cuts.findIndex(([l,r])=>l<=a&&a<r)
        if(i<0)continue
        const [l,r]=cuts[i]
        if(cuts.length<200&&a-l>.09&&r-a>.14){cuts.splice(i,1,[l,a],[a,r]);count++}
        const b=Math.min(r,a+Math.max(.34,period*1.1))
        if(b-a<.19||zooms.length>=1000||zooms.some(z=>z[0]<b&&z[1]>a))continue
        zooms.push([a,b,.5,.5,1.1+Math.min(.15,level*.22),'manual'])
        count++
    }
    if(!count)throw Error('These beats already overlap cuts or zooms. Try another section.')
    const edit={...o,cuts,zooms:zooms.sort((a,b)=>a[0]-b[0])}
    if(clip)edit.audioClips=audioItems(o).map(c=>c===clip?{...c,bpm:map.bpm,beatTimes:map.beats.map(b=>b[0])}:c)
    return {edit:syncVoice(edit),reply:map.bpm+' BPM · '+accents.length+' accents. Kept the full recording and audio.',changes:['beat_sync'],skipped:[],local:true}
}
export async function autoWords(dir,m,o,clip,style,lang,job){
    let next=captionPreset(o,style)
    if(!clip&&o.importedWords?.length&&!o.voiceSource)return next
    const {words}=await analyze(dir,m,{speech:true,audioId:clip?.id,lang:lang||'auto'},job)
    if(!words?.length)throw Error('No speech detected. Choose the voice track in Audio or change the speech language.')
    next.corrections={}
    if(clip){
        next.voiceSource={id:clip.id,words}
        next=syncVoice(next)
    }else{
        delete next.voiceSource
        next.importedWords=words
    }
    if(!next.importedWords.length)throw Error('No spoken words fall inside this video. Move the voice clip onto the timeline.')
    return next
}
export async function localAudioEdit(dir,m,current,data,audio,action,job){
    let o=current,clip
    if(audio.length){
        if(action==='beat'){
            o=addBed(o,audio[0])
            clip=audioItems(o).at(-1)
        }else{
            const track=newAudio(audio[0],0,100)
            track.length=Math.min(track.duration,lengthOf(o.cuts))
            o=withAudio(o,[...audioItems(o),track])
            clip=track
        }
    }else clip=pick(o,action,data.audioIndex)
    if(Number.isInteger(data.audioIndex)&&!clip)throw Error('Select the audio clip again.')
    if(clip?.muted)throw Error('Unmute the selected track first.')
    if(!clip&&!m.sound&&!o.importedWords?.length)throw Error('Attach a recording or choose an audio clip first.')
    if(action==='beat'){
        const result=beatEdit(o,clip,await rhythmFor(dir,m,o,clip,job))
        validate(m,result.edit)
        return result
    }
    const edit=await autoWords(dir,m,o,clip,action==='popup'?'popup':'clean',data.lang,job)
    const changes=audio.length?['voice','caption']:['caption']
    return {edit:validate(m,edit),changes,skipped:[],local:true,position:clockAt(edit.cuts,edit.importedWords[0][0]),
        reply:(audio.length?'Added the voice line. ':'')+edit.importedWords.length+' words · '+(action==='popup'?'Pop-up':'Clean')+' captions from '+(clip?.name||'the recording')+'.'}
}
export const musicTrack=o=>pick(o,'beat')
export const voiceTrack=o=>pick(o,'captions')
