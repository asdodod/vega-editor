const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
export const wantsBeat=s=>/\b(?:beats?|bpm|rhythm|tempo|downbeats?)\b|ритм|темп музыки|(?:под|на|в) бит|битам|удар[ыа]/iu.test(s)
export const wantsCaptions=s=>/\b(?:captions?|subtitles?|transcribe|subs)\b|субтитр|сабы|субтит|расшифруй|транскриб/iu.test(s)
export const popStyle=s=>/pop[ -]?(?:up|out)|one word|shorts|по слову|одному слову|шортс|поп[ -]?[ау]п/iu.test(s)
// Simple commands can run entirely offline. Creative briefs still go to Astra.
export function audioCommand(s){
    const cmd=s.trim().toLowerCase().replace(/^(?:please |пожалуйста,? )/u,'').replace(/[.!]+$/u,'').replace(/\s+/gu,' ')
    if(/^(?:(?:add|use|insert) (?:this |the )?(?:voice ?(?:over|line)|audio|track)(?: and|,) )?(?:(?:add|generate|create|make|show|enable) )?(?:auto[ -]?)?(?:pop[ -]?(?:up|out) )?(?:captions|subtitles|subs)(?: (?:like in shorts|for (?:this |the )?(?:voice ?(?:over|line)|audio|track)|one word at a time))?$/u.test(cmd)||
        /^(?:(?:добавь|сделай|создай|включи) )?(?:авто[ -]?)?(?:поп[ -]?[ау]п )?(?:субтитры|сабы)(?: (?:как в шортсах|по одному слову|по слову|для озвучки|к озвучке|для голоса))?$/u.test(cmd))
        return popStyle(cmd)?'popup':'captions'
    if(/^(?:(?:sync|cut|edit|montage)(?: (?:this|it|the video))? (?:to|on) (?:the )?(?:beat|beats|music)|beat sync|(?:(?:сделай |добавь )?монтаж |смонтируй |синхронизируй )?(?:в бит|под (?:бит|музыку|ритм)))$/u.test(cmd))return 'beat'
    return ''
}
export function syncVoice(o){
    const voice=o.voiceSource
    if(!voice?.id||!Array.isArray(voice.words))return o
    const clips=(o.audioClips||[]).filter(c=>c.id===voice.id&&!c.muted).sort((a,b)=>a.at-b.at)
    const signature=JSON.stringify([o.cuts,clips.map(c=>[c.at,c.offset,c.length,c.loop])])
    if(voice.signature===signature)return o
    const words=[],duration=o.cuts.reduce((d,[a,b])=>d+b-a,0)
    const sourceAt=(t,end)=>{
        for(const [a,b] of o.cuts){
            if(t<b-a||end&&t<=b-a+.000001)return Math.min(b,a+Math.max(0,t))
            t-=b-a
        }
        return o.cuts.at(-1)[1]
    }
    for(const c of clips){
        if(!(c.duration>=.01)||!voice.words.length)continue
        const end=Math.min(duration,c.at+c.length)
        for(let origin=c.at-c.offset;origin<end;origin+=c.duration){
            for(const [i,[a,b,text,p]] of voice.words.entries()){
                const start=Math.max(c.at,origin+a),stop=Math.min(end,origin+b)
                if(start>=end||words.length>=45000)break
                // Keep a single cue across picture cuts, including non-contiguous source ranges.
                if(stop-start>.008)words.push([sourceAt(start,false),sourceAt(stop,true),text,p,start,stop,i])
            }
            if(!c.loop||words.length>=45000)break
        }
    }
    words.sort((a,b)=>a[0]-b[0])
    const fixes=new Map(Object.entries(o.corrections||{}).map(([k,v])=>[o.importedWords?.[k]?.[6],v]))
    const corrections={}
    for(const [i,word] of words.entries())if(fixes.has(word[6]))corrections[i]=fixes.get(word[6])
    return {...o,voiceSource:{...voice,signature},corrections,importedWords:words}
}
export const wordsFor=(m,o)=>o?.importedWords||m.importedWords||m.words||[]
export const wordText=(m,o,i)=>o?.corrections?.[i]??m.corrections?.[i]??wordsFor(m,o)[i]?.[2]??''
export function phrases(m,o={},max=16){
    const out=[]
    let line
    for(const [i,[a,b,,confidence]] of wordsFor(m,o).entries()){
        const txt=wordText(m,o,i).trim()
        if(!txt)continue
        if(!line||a-line.end>.68||line.items.length>=max||/[.!?…]["'»”)]?$/.test(line.text)){
            line={start:a,end:b,text:'',items:[]};out.push(line)
        }
        line.end=b;line.items.push({i,a,b,txt,confidence})
        line.text+=(line.text?' ':'')+txt
    }
    return out
}


const cache=new WeakMap()
export const popDefaults=Object.freeze({captions:true,captionStyle:'popup',captionSize:100,captionColor:'#ffffff',captionY:58})
export function captionPreset(o,style){
    if(style==='popup')return {...o,...popDefaults}
    const next={...o,captionStyle:style,captions:true}
    if(o.captionStyle==='popup'){
        for(const k of ['captionY','captionColor','captionSize'])if(next[k]===popDefaults[k])delete next[k]
    }
    return next
}
export function cueAt(m,o,elapsed){
    const current=cache.get(o)
    const input=wordsFor(m,o)
    if(!current||current.words!==input||current.cuts!==o.cuts||current.corrections!==o.corrections||current.count!==o.captionWords||current.style!==o.captionStyle||current.ratio!==o.ratio){
        cache.set(o,{items:cues(m,o),words:input,cuts:o.cuts,corrections:o.corrections,count:o.captionWords,style:o.captionStyle,ratio:o.ratio})
    }
    const list=cache.get(o).items
    let lo=0,hi=list.length
    while(lo<hi){const middle=(lo+hi)>>>1;if(list[middle].end<=elapsed)lo=middle+1;else hi=middle}
    return list[lo]?.start<=elapsed?list[lo]:null
}
// Each word gets its own clock. No fades across words, even at a fast cut.
export function drawPopWord(g,text,age,span,o={}){
    const {width:w,height:h}=g.canvas
    const size=(o.captionSize||100)*.01*Math.min(w,h)*(h>w?.087:.073)
    const p=clamp(age/Math.min(.145,Math.max(.05,span*.76)),0,1)
    const spring=1+(2.6*(p-1)**3+1.6*(p-1)**2)*.21
    g.save()
    g.font='900 '+size+'px VegaPop, Arial'
    const fit=Math.min(1,w*.83/(g.measureText(text).width+size*.28))
    const y=clamp(h*(o.captionY??58)*.01,size*.68,h-size*.68)
    g.translate(w*.5,y)
    g.scale(fit*spring,fit*spring)
    g.textAlign='center';g.textBaseline='alphabetic';g.lineJoin='round'
    g.strokeStyle='#08080b';g.lineWidth=.245*size
    g.shadowColor='#000000ab';g.shadowOffsetY=.066*size;g.shadowBlur=.089*size
    g.strokeText(text,0,size*.33)
    g.shadowColor='transparent';g.fillStyle=o.captionColor||'#fff'
    g.fillText(text,0,size*.33)
    g.restore()
}
export function drawCaptions(g,m,o,elapsed,place){
    if(!o.captions)return
    const cue=cueAt(m,o,elapsed)
    if(!cue)return
    const {width:w,height:h}=g.canvas,tall=h>w
    const style=o.captionStyle||(tall?'pulse':'clean')
    if(style==='popup')return drawPopWord(g,cue.text,elapsed-cue.start,cue.end-cue.start,o)
    const active=cue.words.findLast(item=>item.start<=elapsed)
    const label=item=>['pulse','impact'].includes(style)?item.text.toUpperCase():item.text
    const animated=style==='pulse'||style==='impact'
    const size=(o.captionSize||100)*.01*Math.min(w,h)*(tall?.077:.047)
    const color=o.captionColor||(o.style==='journal'?'#52d9ae':'#ffe86c')
    const center=tall?w*.469:w*.5
    let y=h*(o.captionY?o.captionY/100:(place??(tall?.695:.855)))
    g.save()
    const width=w*(tall?.80:.865)
    let font=size,lines
    const measure=()=>{
        g.font='800 '+font+'px VegaMont, Arial'
        lines=[{items:[],w:0}]
        for(const word of cue.words){
            const text=label(word),ww=g.measureText(text).width
            let line=lines.at(-1)
            if(line.items.length&&line.w+ww+font*.265>width){
                line={items:[],w:0};lines.push(line)
            }
            line.w+=ww+(line.items.length?font*.265:0)
            line.items.push({word,text,ww})
        }
    }
    measure()
    while(font>size*.5&&(lines.length>2||lines.some(l=>l.w>width))){font*=.94;measure()}
    if(lines.length>3){g.restore();return}
    const gap=font*1.14
    y=clamp(y,gap*lines.length/2,h-(gap*lines.length/2))
    const u=clamp((elapsed-cue.start)/.15,0,1)
    g.translate(center,y+(animated?font*.17*(1-u)**2:0))
    const pop=animated?1+.036*Math.sin(Math.PI*u):1
    g.scale(pop,pop)
    g.textAlign='left';g.textBaseline='middle';g.lineJoin='round'
    if(style==='clean'||style==='karaoke'){
        const max=Math.min(width,Math.max(...lines.map(l=>l.w)))+font*.87
        const height=lines.length*gap+font*.48
        g.beginPath();g.roundRect(-max/2,-height/2,max,height,font*.28)
        g.fillStyle='#101019ce';g.fill()
    }
    for(const [i,line] of lines.entries()){
        const baseline=(i-(lines.length-1)/2)*gap+font*.036
        let x=-Math.min(width,line.w)*.5
        for(const {word,text,ww} of line.items){
            const hot=word===active&&style!=='clean'
            if(animated){
                g.lineWidth=font*(style==='impact'?.18:.12);g.strokeStyle='#111017f5'
                g.shadowColor='#090b18b5';g.shadowBlur=font*.19;g.shadowOffsetY=font*.088
                g.strokeText(text,x,baseline,width)
                g.shadowColor='transparent'
            }
            g.fillStyle=hot?color:'#fff'
            g.fillText(text,x,baseline,width)
            x+=ww+font*.265
        }
    }
    g.restore()
}
export function spokenWindow(m,budget=36){
    const p=phrases(m,{},32)
    if(!p.length||m.duration<=budget)return [[0,Math.min(m.duration,budget)]]
    let best=-1,range
    for(let i=0;i<p.length;i++){
        const start=Math.max(0,p[i].start-.14)
        let count=0,end=start,complete=0
        for(let j=i;j<p.length;j++){
            if(p[j].end>start+budget-.18)break
            end=p[j].end;count+=p[j].items.length
            if(/[.!?…]["'»”)]?$/.test(p[j].text))complete=end
        }
        if(complete>start+.57*budget)end=complete
        if(end<=start)continue
        const marks=m.marks.filter(t=>t>=start&&t<=end).length
        const events=m.clicks.filter(p=>p[0]>=start&&p[0]<=end).length
        const score=.53*(end-start)/budget+.19*Math.min(1,count/(budget*2.5))+
            (i===0?.13:0)+.35*Math.min(2,marks)+Math.min(.15,events*.05)+
            (/\?/.test(p[i].text)?.15:0)+(complete===end?.19:0)
        if(score>best){best=score;range=[start,Math.min(m.duration,end+.16)]}
    }
    if(range)return [range]
    const words=wordsFor(m)
    const a=Math.max(0,words[0][0]-.12)
    const b=words.findLast(w=>w[1]<a+budget-.06)?.[1]
    return [[a,Math.min(m.duration,b?b+.06:a+budget)]]
}
export function timedWords(m,o){
    const result=[]
    let offset=0,cut=0
    const words=wordsFor(m,o)
    for(const [i,[a,b]] of words.entries()){
        if(o.voiceSource&&words[i].length>=6){
            const text=wordText(m,o,i).trim(),start=words[i][4],end=words[i][5]
            if(text)result.push({i,cut:o.cuts.length-1,start,end,text})
            else if(result.length&&start-result.at(-1).end<=.48)result.at(-1).end=end
            continue
        }
        const center=(a+b)/2
        while(cut<o.cuts.length&&o.cuts[cut][1]<=center){
            offset+=o.cuts[cut][1]-o.cuts[cut][0];cut++
        }
        if(cut>=o.cuts.length)break
        const [l,r]=o.cuts[cut]
        if(center<l)continue
        const text=wordText(m,o,i).trim()
        const start=offset+Math.max(0,a-l),end=offset+Math.min(r,b)-l
        if(text)result.push({i,cut,start,end,text})
        else if(result.at(-1)?.cut===cut&&start-result.at(-1).end<=.48)result.at(-1).end=end
    }
    return result
}
export function cues(m,o){
    const short=o.ratio==='portrait',pop=o.captionStyle==='popup',per=pop?1:o.captionWords||(short?3:7)
    const all=timedWords(m,o),list=[]
    let line
    for(const w of all){
        if(pop&&/\s/u.test(w.text)){
            // A correction can turn a single ASR token into several words.
            const parts=w.text.split(/\s+/u),span=w.end-w.start
            let start=w.start,n=0
            const count=parts.reduce((sum,x)=>sum+x.length+1,0)
            for(const [part,text] of parts.entries()){
                n+=text.length+1
                const end=w.start+span*n/count,word={...w,start,end,text,part}
                list.push({cut:w.cut,start,end,text,words:[word]})
                start=end
            }
            continue
        }
        if(!line||w.cut!==line.cut||w.start-line.end>.48||line.words.length>=per||line.text.length+w.text.length>(short?24:53)||/[.!?…]$/.test(line.text)){
            line={cut:w.cut,start:w.start,end:w.end,text:'',words:[]};list.push(line)
        }
        line.end=w.end;line.text+=(line.text?' ':'')+w.text;line.words.push(w)
    }
    let length=0
    const ends=o.cuts.map(([a,b])=>length+=b-a)
    for(let i=0;i<list.length;i++){
        const line=list[i],limit=Math.min(ends[line.cut],list[i+1]?.start??Infinity)
        if(pop){
            const next=list[i+1]
            const join=next?.cut===line.cut&&next.start-line.end<.23
            line.end=join?limit:Math.min(limit,Math.max(line.start+.12,line.end+.075))
        }else line.end=Math.min(limit,Math.max(line.start+.16,line.end+.13))
    }
    return list.filter(line=>line.end>line.start)
}
export function parseSubs(text,duration){
    const out=[]
    const stamp=v=>v.replace(',','.').split(':').reduce((a,b)=>60*a+Number(b),0)
    const rows=text.replace(/^\uFEFF/,'').replace(/\r/g,'').split(/\n\s*\n/)
    let last=0
    for(const row of rows){
        const lines=row.split('\n'),idx=lines.findIndex(l=>l.includes('-->'))
        if(idx<0)continue
        const time=lines[idx].match(/([\d:]+[,.]\d+)\s*-->\s*([\d:]+[,.]\d+)/)
        if(!time)continue
        const a=clamp(stamp(time[1]),last,duration),b=clamp(stamp(time[2]),0,duration)
        if(!(b>a))continue
        const words=lines.slice(idx+1).join(' ').replace(/<[^>]+>/g,'').replaceAll('&amp;','&').trim().split(/\s+/).filter(Boolean)
        const size=words.reduce((s,w)=>s+w.length+1,0)
        let prev=a
        for(const w of words){
            const next=Math.min(b,prev+(b-a)*(w.length+1)/size)
            out.push([prev,next,w.slice(0,120),1]);prev=next
        }
        last=b
    }
    if(!out.length)throw Error('No timed subtitles overlap this video. Use a UTF-8 SRT or VTT file in original source time.')
    if(out.length>45000)throw Error('Please split the subtitle file into shorter sessions.')
    return out
}
export function subtitles(m,o){
    const stamp=t=>{
        const ms=Math.round(1000*t)
        return [Math.floor(ms/3600000),Math.floor(ms/60000)%60,Math.floor(ms/1000)%60].map(x=>String(x).padStart(2,'0')).join(':')+','+String(ms%1000).padStart(3,'0')
    }
    return cues(m,o).map((c,i)=>(i+1)+'\n'+stamp(c.start)+' --> '+stamp(c.end)+'\n'+c.text+'\n').join('\n')
}
