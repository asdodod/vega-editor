import {catalogue,findAsset} from './assets.mjs'
import {clockAt,lengthOf} from './engine.mjs'

const round=n=>Math.round(n*1000)/1000
const norm=s=>String(s||'').toLowerCase().replaceAll('ё','е').replace(/[“”"«»]/gu,'').replace(/\s+/gu,' ').trim()
const known=new Map(catalogue.filter(x=>x.type==='sound').map(a=>[norm(a.name),a.id]))
const numbers={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,один:1,два:2,три:3,четыре:4,пять:5,шесть:6,семь:7,восемь:8,девять:9,десять:10}
const plural=/^(?:(?:sound|audio) effects?|sfx|(?:teal|turquoise) (?:clips|sounds|effects|tracks)|звуков(?:ой эффект|ые эффекты|ых эффектов|ых эффекта)|звукоэффекты|сфх|бирюзовы(?:е|х) (?:клипы|клипов|звуки|эффекты|дорожки))$/iu
const implicitClicks=/^(?:(?:automatic |mouse )?click sounds?|sounds? on clicks?|звуки? (?:автоматических )?(?:кликов|клика|нажатий|щелчков)(?: мыши)?|озвучку кликов)$/iu
const preserve=/(?:[,.!]\s*|\s+)(?:(?:but|and|но|а|и)\s+)?(?:(?:keep|leave|preserve) (?:the )?(?:blue )?(?:music|music track|music bed|blue track|background music)(?: (?:alone|unchanged|intact))?|(?:сохрани|оставь|не трогай) (?:музыку|синий трек|синюю дорожку)|музыку (?:оставь|не трогай))$/iu
const prefix=/^(?:remove|delete|clear|take out|убери|удали|сотри|очисти|убрать|удалить|отключи|выключи)\s+/iu

// Only self-contained instructions enter the zero-request path. Unknown
// names, questions, exceptions and compound edits are left for the model.
export function soundCommand(message){
    const line=norm(message).replace(/[.!]+$/u,'').replace(/^(?:please |пожалуйста,? )/u,'')
    if(!prefix.test(line))return null
    let text=line.replace(prefix,'').replace(preserve,'').replace(/[,.\s]+$/gu,'')
    if(/^(?:все звуки,? кроме (?:фоновой )?музыки|all sounds,? (?:but|except) (?:the )?(?:background )?music)$/iu.test(text))
        return {scope:'visible',clicks:true}
    const all=/^(?:all |все )/iu.test(text)
    text=text.replace(/^(?:all |все )/iu,'').replace(/^(?:the |these |эти )/iu,'')
    if(implicitClicks.test(text))return {scope:'clicks'}
    let at
    const time=text.match(/(?:\s+(?:at|на|в)\s+|\s*@\s*)(?:(\d{1,3}):)?(\d{1,5}(?:[.,]\d{1,3})?)\s*(?:s|sec(?:onds?)?|с|сек|секунд[еуы]?)?$/iu)
    if(time){
        if(time[1]&&parseFloat(time[2])>=60)return null
        at=Number(time[1]||0)*60+Number(time[2].replace(',','.'))
        text=text.slice(0,time.index).trim()
    }
    const numbered=text.match(/^(?:sound effect|sfx|звуковой эффект|эффект)\s*(?:#|№)\s*(\d+)$/iu)
    if(numbered&&at===undefined&&!all)return {scope:'index',index:Number(numbered[1])}
    let count
    const token=text.split(' ')[0]
    if(Object.hasOwn(numbers,token)||/^\d{1,4}$/.test(token)){
        count=numbers[token]||Number(token)
        text=text.slice(token.length).trim()
    }
    const specific=/teal|turquoise|бирюзов/iu.test(text)
    const target=text.replace(/^(?:teal|turquoise|бирюзовые|бирюзовых)\s+/iu,'')
    const name=target.replace(/^(?:звук |звуковой эффект |эффект |sound effect |sfx )/iu,'')
        .replace(/ (?:sound effect|sfx|sound|звук)$/iu,'')
    const id=known.get(name)
    if(id)return {scope:'name',id,at,all,count}
    const timed=at!==undefined&&/^(?:звук|звуковой эффект|звукоэффект|sound|sfx|sound effect|audio effect)$/iu.test(target)
    if(!timed&&!plural.test(text)&&!plural.test(target))return null
    const single=timed||/^(?:sound effect|audio effect|звуковой эффект)$/iu.test(target)
    if(single&&at===undefined&&count===undefined&&!all)return null
    // A count, timestamp or colour identifies timeline clips only. General
    // "all sound effects" includes synthesized click sounds explicitly.
    return {scope:'visible',all:!single||all,at,count,clicks:all&&!specific&&at===undefined&&count===undefined}
}

export function effectInventory(o){
    const d=lengthOf(o.cuts)
    return (o.sounds||[]).map((cue,i)=>{
        const asset=findAsset(cue.id)
        const visible=o.cuts.some(([a,b])=>cue.start>=a&&cue.start<b)
        const at=clockAt(o.cuts,cue.start)
        return {index:i+1,id:cue.id,name:asset?.name||cue.id,visible,
            start:visible?round(at):null,end:visible?round(Math.min(d,at+(cue.length??asset?.duration??0))):null,
            volume:cue.volume}
    })
}
// These permissions come from the current message, never assistant history.
// Colour references describe a lane. Teal clips and blue audio are distinct.
export function protectAudio(plan,request,o){
    const s=norm(request)
    const sounds=/\bsfx\b|sound effects?|audio effects?|teal (?:clips|sounds)|(?:звуков(?:ы|о)|бирюзов)\S* (?:эффект|клип|звук)|звукоэффект/u.test(s)||
        (o.sounds||[]).some(c=>{const name=findAsset(c.id)?.name;return name&&s.includes(norm(name))})
    if(!sounds)return plan
    const keep=/\b(?:keep|preserve|don't touch|leave|do not (?:change|remove)) (?:the )?(?:blue |background )?(?:music|track|audio)|(?:оставь|сохрани|не трогай|не меняй|не удаляй) (?:фоновую |синюю )?(?:музык|дорожк)|музыку (?:не трогай|не меняй|оставь)/u.test(s)
    const musicAllowed=!keep&&/\b(?:music|song|soundtrack|bgm)\b|музык|песн|саундтрек/u.test(s)
    const visualAllowed=/\b(?:visual|overlay|webcam|video effects?|vfx|text|highlight|border)\b|визуал|оверлей|вебк|рамк|подсвет|надпис|видеоэффект/u.test(s)
    const next=plan.operations.filter(item=>{
        if(item.action==='music'&&!musicAllowed||item.action==='web_music'&&keep)return false
        if(['remove_effect','clear_layers','remove_layer'].includes(item.action)&&!visualAllowed)return false
        if(item.action==='volume'&&!/\b(?:recording|voice|source|original audio)\b|голос|запис|исходн/u.test(s))return false
        return true
    })
    return {...plan,operations:next}
}
export function applySoundCommand(o,command,request=''){
    const ru=/[а-яё]/iu.test(request)
    const noChange=(en,rus)=>({reply:ru?rus:en,edit:null,changes:[],skipped:[],local:true})
    const clicks=!!o.soundFx&&(command.scope==='clicks'||command.clicks===true)
    let match=command.scope==='clicks'?[]:effectInventory(o).filter(e=>e.visible)
    if(command.scope==='name')match=match.filter(e=>e.id===command.id)
    if(command.scope==='index')match=match.filter(e=>e.index===command.index)
    if(command.at!==undefined){
        const start=match.filter(e=>Math.abs(e.start-command.at)<=.06)
        match=start.length?start:match.filter(e=>command.at>=e.start&&command.at<e.end)
        if(match.length>1&&!command.all)return noChange('More than one effect at this time. Use its name or number.','Здесь несколько звуков. Укажи название или номер.')
    }
    if(command.count!==undefined&&command.count!==match.length)
        return noChange('Found '+match.length+' matching effects. No clips removed.','Найдено эффектов — '+match.length+'. Ничего не удалено.')
    if(command.scope==='name'&&!command.all&&command.count===undefined&&match.length>1)
        return noChange('More than one match. Add the time or say “all”.','Таких звуков несколько. Укажи время или напиши «все».')
    const remove=new Set(match.map(e=>e.index))
    if(!remove.size&&!clicks)return noChange('No matching effects on this timeline.','На таймлайне нет подходящих звуковых эффектов.')
    const edit={...o}
    if(remove.size)edit.sounds=o.sounds.filter((_,i)=>!remove.has(i+1))
    if(clicks)edit.soundFx=false
    const reply=[]
    if(remove.size)reply.push(ru?'Удалено звуковых эффектов — '+remove.size+'.':'Removed '+remove.size+' sound effect'+(remove.size===1?'':'s')+'.')
    if(clicks)reply.push(ru?'Звуки кликов выключены.':'Turned off click sounds.')
    reply.push(ru?'Музыка и исходный звук сохранены.':'Music and source audio are unchanged.')
    return {reply:reply.join(' '),edit,changes:[...match.map(()=>'remove_sound'),...(clicks?['click_sound']:[])],skipped:[],local:true}
}
