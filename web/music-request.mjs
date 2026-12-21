const linkRE=/https?:\/\/[^\s<>"'\u0000-\u001f]+/giu
const fileRE=/\.(?:mp3|wav|m4a|aac|ogg|oga|opus|flac|aiff?)(?:[?#]|$)/iu
const online=/\b(?:web|online|internet|download|royalty[ -]free|cc0)\b|из (?:сети|инета)|в (?:сети|инете)|интернет|онлайн|скачай|скачать/iu
const song=/\b(?:music|bgm|beats?|song|track|soundtrack|audio|lo-?fi)\b|музык|музон|трек|песн|фонограм|бит\b|саундтрек|аудио/iu
const adding=/\b(?:put|use|add|import|insert|download|montage|include|replace|swap|create|make|mix|lay|drop|soundtrack|apply)\b|добав|подбер|подлож|встав|скача|загрузи|налож|смонтир|постав|замени|импортир|используй|закин|сделай|включи/iu
const negative=/\b(?:why|rather than|explain|how (?:do|can|to)|no music|without|don['’]?t|do not|remove|delete|recommend|suggest)\b|не (?:добав|использ|ставь|скач|надо|нужно)|без (?:музык|трека)|почему|посоветуй|объясни|как (?:мне|добавить)|удали|убери/iu
const genreHints=[
    ['lofi',/lo[- ]?fi|ло[у-]?ф[айи]/i],['synthwave',/retro|synth|синт|ретро/i],
    ['cinematic',/cinema|эпич|драмат|кинемат|epic|dramatic|trailer/i],['piano',/piano|пианин|фортепиан/i],
    ['rock',/rock|metal|рок|метал/i],['hip hop',/hip[- ]?hop|хип[- ]?хоп|trap|рэп/i],['jazz',/jazz|джаз/i],
    ['ambient',/ambient|atmospher|эмбиент|атмосфер/i],['chiptune',/8[- ]?bit|chiptune|аркад|пиксел|чиптюн/i],
    ['electronic',/edm|energy|energetic|электрон|энергич|techno|phonk|фонк/i],['upbeat',/upbeat|вес[её]л|бодр/i],
    ['chill',/relax|calm|chill|спокойн|расслаб|чилл/i]
]
export const musicStyles=genreHints.map(([style])=>style)
const cleanLink=s=>s.replace(/[.,;!):\]»”]+$/u,'')
export function privateLinks(text){
    return text.replace(linkRE,full=>{
        const value=cleanLink(full)
        if(fileRE.test(value))return '[audio link]'
        try{
            const u=new URL(value)
            if(u.username||u.password||u.search&&/(?:token|signature|secret|credential|signed|(?:^|[?&])key)=/i.test(u.search))return '[private link]'
        }catch{return '[link]'}
        return full
    })
}
export function musicRequest(message){
    const links=(message.match(linkRE)||[]).map(cleanLink)
    const prose=message.replace(linkRE,' ').replace(/\s+/g,' ').trim()
    const direct=links.filter(s=>fileRE.test(s))
    const lone=direct.length&&(!prose||/^[(<\[\]>)\s.]+$/.test(prose))
    const action=!!lone||adding.test(prose)&&!negative.test(prose)
    const intent=!!(action&&(direct.length||song.test(prose)&&(online.test(prose)||links.length)))
    const url=intent?(direct[0]||links[0]):undefined
    const style=genreHints.find(([,pattern])=>pattern.test(prose))?.[0]
    // Only a single, unambiguous command can bypass the model.
    const fast=intent&&(!!lone||/^(?:please )?(?:add|import|use|download|put|добавь|скачай|загрузи|поставь|вставь|импортируй)(?: (?:это|этот|этот трек|музыку|трек|музыку из интернета|музыку из сети|онлайн музыку|this|music|a track|this song|this track|this music|online music|(?:some )?(?:lo-?fi )?music from (?:the )?internet|lo-?fi music online))?[.!]?$/iu.test(prose))
    return {intent,url,style,fast,multiple:direct.length>1,clean:privateLinks(url?message.replaceAll(url,'[audio link]'):message)}
}
