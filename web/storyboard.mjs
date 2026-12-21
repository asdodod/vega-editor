import {phrases} from './transcript.mjs'
const tidy=s=>s.replace(/\s+/gu,' ').trim()
const lead=(s,n)=>tidy(s).split(' ').slice(0,n).join(' ').replace(/[!?,.:;—-]+$/,'').slice(0,96)
const duration=cuts=>cuts.reduce((total,[a,b])=>total+b-a,0)
const at=(cuts,t)=>cuts.some(([a,b])=>t>=a&&t<b)
function firstAction(m){
    return Math.min(m.duration,...[m.clicks[0]?.[0],m.marks[0],phrases(m)[0]?.start,m.motion.findIndex(v=>v>.045)/2].filter(n=>n>=0))
}


export function journalChapters(o){
    if(o.style!=='journal')return o
    const chapters=(o.chapters||[]).filter(c=>at(o.cuts,c.start)&&c.start>o.cuts[0][0]+2.8)
    const scenes=(o.scenes||[]).filter(s=>!s.generatedChapter)
    if(o.chapterCards!==false)for(const [i,c] of chapters.entries()){
        const cut=o.cuts.find(([a,b])=>c.start>=a&&c.start<b)
        if(!cut||cut[1]-c.start<1.1)continue
        const end=Math.min(cut[1],c.start+1.7)
        if(scenes.some(s=>s.start<end&&s.end>c.start))continue
        scenes.push({kind:'chapter',text:c.title,number:i+1,total:chapters.length,start:c.start,end,x:.5,y:.5,generatedChapter:true})
    }
    return {...o,scenes:scenes.sort((a,b)=>a.start-b.start)}
}
export function experiment(m,o,creator){
    const active=creator?.experiment
    if(!active)return
    const p=phrases(m)
    if(active==='open'){
        const t=firstAction(m),i=o.cuts.findIndex(([a,b])=>a<=t&&t<b)
        if(i>=0&&t>o.cuts[0][0]+.5&&t<m.duration-.3){
            o.cuts=o.cuts.slice(i)
            o.cuts[0][0]=Math.max(o.cuts[0][0],t-.36)
        }
    }
    if(active==='end'){
        const last=Math.max(p.at(-1)?.end||0,m.clicks.at(-1)?.[0]||0,m.marks.at(-1)||0)
        const i=o.cuts.findIndex(([a,b])=>a<=last&&last<b)
        if(i>=0&&last>0&&!m.motion.slice(Math.ceil((last+.9)*2)).some(v=>v>.04)){
            o.cuts=o.cuts.slice(0,i+1)
            o.cuts[i][1]=Math.min(o.cuts[i][1],last+1)
        }
    }
    if(active==='repeat'){
        const norm=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
        for(let i=0;i<p.length-1&&o.cuts.length<180;i++){
            const a=p[i],b=p[i+1]
            if(a.items.length<4||norm(a.text)!==norm(b.text)||b.start-a.end>2)continue
            if(m.marks.some(t=>t>=a.start&&t<=a.end)||m.clicks.some(c=>c[0]>=a.start&&c[0]<=a.end))continue
            const clip=o.cuts.findIndex(([l,r])=>l<=a.start&&r>=b.end)
            if(clip<0)continue
            const [l,r]=o.cuts[clip]
            o.cuts.splice(clip,1,...[[l,a.start-.08],[Math.max(a.end,b.start-.08),r]].filter(([x,y])=>y-x>.09))
        }
    }
}
export function suggestChapters(m,o){
    const p=phrases(m).filter(line=>at(o.cuts,line.start))
    const length=duration(o.cuts)
    const result=[]
    const gap=Math.min(140,Math.max(20,length/13))
    for(const [i,item] of p.entries()){
        const marked=m.marks.some(t=>t<=item.start&&t>item.start-2.4)
        const newTopic=/^(теперь|дальше|следующ|наконец|во-вторых|а что|перв|втор|трет|итак|how |why |now |next |finally |first |second |third )/i.test(item.text)
        const longPause=i>0&&item.start-p[i-1].end>1.7
        if(i===0||(marked||longPause||newTopic)&&item.start-result.at(-1).start>=gap){
            const title=lead(item.text,7)
            result.push({start:i===0?o.cuts[0][0]:item.start,title:title||item.text.slice(0,60)})
            if(result.length>=50)break
        }
    }
    return result
}
export function localJournal(m,o){
    const p=phrases(m,{},12).filter(l=>at(o.cuts,l.start))
    const total=duration(o.cuts),start=o.cuts[0][0]
    const scenes=[]
    const scene=(kind,t,len,text,other={})=>{
        const cut=o.cuts.find(([a,b])=>a<=t&&t<b)
        if(!cut||cut[1]-t<.56||scenes.length>=80)return
        const end=Math.min(cut[1],t+len)
        if(scenes.some(s=>s.start<end+.35&&s.end>t-.35))return
        scenes.push({kind,start:t,end,text,x:.5,y:.5,...other})
    }
    const title=(m.journalTitle??lead(p[0]?.text||'',5)).trim()
    const opening=Math.min(42,Math.max(2.7,total*.125))
    const titleAt=p.find(l=>l.end>=opening+start&&l.end<start+opening*1.7)?.end??(start+opening)
    if(total>8&&title)scene('title',titleAt,Math.min(2.7,1.12+total/100),title,{subtitle:m.journalSub||''})
    let prev=-Infinity
    for(const l of p){
        const t=l.start
        if(t-prev<(total<60?5:17)||l.end-l.start<1||l.items.length<4||l.text.length>150)continue
        if(!/\d|\?|[“«]|вот |главн|важно|оказал|причин|потому|результ|значит|because|found|result|why |turns out|important/i.test(l.text)&&t-start<prev-start+26)continue
        if(t-start<.15||t>m.duration-2)continue
        const n=scenes.length
        scene('quote',t,Math.max(2,Math.min(l.end-t+.38,6.5)),l.text)
        if(scenes.length>n)prev=t
    }
    o.style='journal';o.scenes=scenes.sort((x,y)=>x.start-y.start)
    o.speaker=m.speaker||'auto';o.sources=m.sources||[]
    return o
}
