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
    // Accept conversational commands, but never infer a download from a
    // question about a past action or from a previous chat message.
    const command=prose.replace(/^(?:(?:ok(?:ay)?|hey|ок(?:ей)?)[,]? )?(?:(?:can|could|would) you |можешь )?(?:(?:please|пожалуйста),? )?/iu,'')
        .replace(/(?:,? (?:please|пожалуйста))?[.!?]*$/iu,'')
    const fetchMusic=/^(?:grab|fetch|get|pick|add|use|put|download|import|swap|replace) (?:me )?(?:(?:a |some )?(?:different|new|another|other)|a|some|this|the)? ?(?:background )?(?:(?:lo-?fi|synthwave|cinematic|chill|ambient) )?(?:music|song|track|soundtrack|audio)(?: from (?:the )?(?:internet|web)| online)?$/iu.test(command)
        ||/^(?:возьми|взять|подбери|подобрать|поставь|поставить|скачай|скачать|загрузи|загрузить|добавь|добавить|замени|заменить) (?:мне )?(?:(?:другую|другой|новую|новый) )?(?:музыку|песню|трек)(?: из (?:интернета|сети|инета)| онлайн)?$/iu.test(command)
    const direct=links.filter(s=>fileRE.test(s))
    const lone=direct.length&&(!prose||/^[(<\[\]>)\s.]+$/.test(prose))
    const site=/\b[a-z\d-]+\.(?:org|com|net|io|co|ru|fm|me|dev|music)\b/iu.test(prose)
    const find=/\b(?:search|look up|find|whole web|entire internet)\b|найди|поищи|по всему интернету/iu.test(prose)
    const grab=/^(?:grab|fetch|get|возьми|взять) |(?:and|then) (?:grab|fetch|get) /iu.test(command)
    const action=!!lone||(adding.test(prose)||fetchMusic||grab)&&!negative.test(prose)&&!/^(?:did you|have you|where can i|ты уже|ты смог) /iu.test(command)
    const intent=!!(action&&(direct.length||song.test(prose)&&(online.test(prose)||site||links.length)))
    const url=intent?(direct[0]||links[0]):undefined
    const style=genreHints.find(([,pattern])=>pattern.test(prose))?.[0]
    // Only a single, unambiguous command can bypass the model.
    const fast=intent&&(!!lone||/^(?:please )?(?:add|import|use|download|put|добавь|скачай|загрузи|поставь|вставь|импортируй)(?: (?:это|этот|этот трек|музыку|трек|музыку из интернета|музыку из сети|онлайн музыку|this|music|a track|this song|this track|this music|online music|(?:some )?(?:lo-?fi )?music from (?:the )?internet|lo-?fi music online))?[.!]?$/iu.test(prose))
    const search=intent&&!url&&(find||site||/["«“].+["»”]|\b(?:song|track|music) by\b/iu.test(prose))
    const importPage=!!url&&/^(?:add|import|use|download|grab) (?:music|a track|audio) from$|^(?:добавь|скачай|загрузи) (?:музыку|трек|аудио) (?:с|из)$/iu.test(command)
    return {intent,url,style,search,fast:!search&&(fast||intent&&fetchMusic||importPage),multiple:direct.length>1,clean:privateLinks(url?message.replaceAll(url,'[audio link]'):message)}
}
