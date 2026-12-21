import {spokenWindow,wordsFor,phrases,popDefaults} from './transcript.mjs'
import {cleanScreen} from './motion.mjs'
import {drawLayers} from './titles.mjs'

// Saved projects use stable IDs. Settings introduced later remain optional.
export const templates=[
    {id:'popup',name:'Pop-up',group:'Gaming',max:60,accent:'#ffffff',labels:['',''],summary:'One word at a time',note:'Keep the action full screen. Show one outlined word at a time, in sync with the voice. Pause the text between phrases.'},
    {id:'experiment',name:'The test',group:'Gaming',max:18,accent:'#c7a8ff',labels:['',''],summary:'Setup, attempt, result',note:'Pair a short setup with the attempt and its aftermath. F9 markers come first.'},
    {id:'stream',name:'Full HUD',group:'Gaming',max:28,accent:'#7cf3cf',labels:['',''],summary:'Close-up + full view',note:'Keep the entire game visible under a close view of the action.'},
    {id:'clutch',name:'Clutch',group:'Gaming',max:15,accent:'#cbff43',labels:['',''],summary:'Three quick highlights',note:'Up to three highlights with a fast punch-in on each hit. F9 markers take priority.'},
    {id:'rhythm',name:'On beat',group:'Gaming',max:20,accent:'#ff8fa9',labels:['',''],summary:'Cut on sound peaks',note:'Choose separate bursts of sound and movement. Use motion alone for a silent clip.'},
    {id:'story',name:'Show & Tell',group:'Story',max:38,accent:'#ff7956',labels:['',''],summary:'Frame fan and detail',note:'Show examples from the video, then follow an action. Spoken passages take priority.'},
    {id:'reveal',name:'Match cut',group:'Story',max:10,accent:'#ff8054',labels:['',''],summary:'Before and after',note:'Match the start and finish with a clean moving wipe. Type your own labels if needed.'},
    {id:'steps',name:'Screen guide',group:'Screen',max:24,accent:'#c4acff',labels:['','',''],summary:'Three focused steps',note:'Keep the screen in view. Follow each recorded click in a separate detail window.'},
    {id:'take',name:'Soundbite',group:'Story',max:30,accent:'#ffdf4c',labels:['',''],summary:'Tight speech, bold words',note:'Trim long pauses around a complete thought. Use word timing when a transcript is available.'}
]
export const templateById=id=>templates.find(p=>p.id===id)
export function validShort(s){
    const p=templateById(s?.id)
    return !!p&&(s.accent===undefined||/^#[a-f0-9]{6}$/i.test(s.accent))&&Number.isFinite(s.focus)&&s.focus>=0&&s.focus<=100&&Array.isArray(s.labels)&&s.labels.length===p.labels.length&&s.labels.every(x=>typeof x==='string'&&x.length<=72)
}
export function capCuts(cuts,seconds){
    const result=[]
    for(const [a,b] of cuts){
        if(seconds<.08)break
        const end=Math.min(b,a+seconds)
        if(end-a>=.02){result.push([a,end]);seconds-=end-a}
    }
    return result
}
// Score local peaks relative to their surrounding audio, so a sustained loud
// soundtrack does not produce a row of identical cuts. Times are source seconds.
function peaks(m){
    const list=[],d=m.duration,signal=m.audio||[],motion=m.motion||[]
    const amax=signal.reduce((a,b)=>Math.max(a,b),.0001),vmax=motion.reduce((a,b)=>Math.max(a,b),.0001)
    const count=Math.max(signal.length,motion.length*2)
    for(let i=0;i<count&&i*.25<d;i++){
        const a=(signal[i]||0)/amax,v=(motion[i>>1]||0)/vmax
        const recent=((signal[i-1]||0)+(signal[i-2]||0)+(signal[i-3]||0))/(3*amax)
        const rise=Math.max(0,a-recent)
        const score=.42*v+.2*a+.79*rise+.16*Math.max(0,v-(motion[(i>>1)-1]||0)/vmax)
        if(score>.035)list.push([i*.25,score])
    }
    return list.sort((a,b)=>b[1]-a[1])
}
const bounded=(n,a,b)=>Math.max(a,Math.min(b,n))
function actionTimes(m){
    const marks=m.marks.filter(t=>t>=0&&t<m.duration)
    return [...marks,...peaks(m).map(e=>e[0])]
}
function arc(m,o){
    const d=m.duration,t=actionTimes(m)[0]??d*.67
    const approach=Math.max(0,t-4.2)
    const end=Math.min(d,t+4.4)
    const after=Math.min(d,Math.max(end,d-.35))
    let cuts=[]
    if(approach>2.7)cuts.push([0,Math.min(2.7,approach-.2)])
    cuts.push([approach,end])
    if(after-end>2.1)cuts.push([Math.max(end+.16,after-2.6),Math.min(d,after+.35)])
    if(d<=12)cuts=[[0,d]]
    o.cuts=cuts
    const start=Math.max(approach,t-.65),stop=Math.min(end,t+1.1)
    if(stop-start>.35)o.zooms=[[start,stop,.5,.48,1.16,'manual']]
    Object.assign(o,{zoomStyle:'focused',zoomSpeed:146,captionWords:3,captionColor:'#d8c1ff',captionStyle:'impact'})
}
function rhythm(m,o){
    const d=m.duration,peaks=actionTimes(m),hits=[]
    const spacing=d<9?1.1:2.1
    for(const v of peaks){
        if(hits.every(t=>Math.abs(t-v)>=spacing))hits.push(v)
        if(hits.length>=8)break
    }
    if(!hits.length)hits.push(d*.5)
    hits.sort((a,b)=>a-b)
    const list=[],move=[]
    for(const [i,t] of hits.entries()){
        const span=Math.min(d,[1.65,1.35,2.15,1.75][i%4],spacing+.05)
        const l=Math.max(list.at(-1)?.[1]??0,bounded(t-span*.43,0,d-span))
        const r=Math.min(d,l+span,(hits[i+1]??Infinity)-.38)
        if(r-l<.1)continue
        list.push([l,r])
        if(i%2===0&&r-l>.37)move.push([l,r,.5,.5,1.14,'manual'])
    }
    o.cuts=list.length?list:[[0,Math.min(d,4)]]
    Object.assign(o,{zooms:move,zoomStyle:'focused',zoomSpeed:155,captionStyle:'pulse',captionWords:2,captionColor:'#ffa6ba'})
}
function highlights(m){
    const width=Math.min(5,m.duration)
    const ranked=actionTimes(m)
    const segments=[]
    for(const t of ranked){
        if(segments.length===3)break
        const a=Math.max(0,Math.min(m.duration-width,t-width*.68)),b=a+width
        if(segments.some(([u,v])=>a<v&&b>u))continue
        segments.push([a,b,t])
    }
    return segments.sort((a,b)=>a[0]-b[0])
}
export function composeShort(m,p,base,custom){
    const d=m.duration
    const o={...base,ratio:'portrait',fit:'cover',pad:0,radius:0,bg:4,show:false,zooms:[],
        short:custom?.id===p.id?structuredClone(custom):{id:p.id,focus:50,labels:[...p.labels],version:2}}
    if(p.id==='popup'){
        const cuts=d<=p.max?[[0,d]]:spokenWindow(m,p.max)
        Object.assign(o,popDefaults,{cuts:capCuts(cuts,p.max),captions:!!wordsFor(m).length})
    }
    if(p.id==='experiment')arc(m,o)
    if(p.id==='rhythm')rhythm(m,o)
    if(p.id==='story'||p.id==='stream'){
        const spoken=wordsFor(m).length>0
        const cuts=spokenWindow(m,p.max)
        const screen=!!m.track.length
        o.autoFace=true;o.show=screen&&p.id!=='stream'
        o.captionStyle=p.id==='stream'?'impact':'pulse'
        o.captionColor=p.id==='stream'?p.accent:'#ffebaf'
        o.captions=spoken
        o.scenes=[]
        if(p.id==='stream'){
            const first=actionTimes(m)[0]??d/2
            const n=Math.min(d,p.max)
            const a=Math.max(0,Math.min(d-n,first-n*.68))
            o.cuts=[[a,a+n]]
            if(n>2)o.scenes.push({kind:'game',start:Math.max(a,first-1.55),end:Math.min(a+n,first+1.24),x:.5,y:.5,text:''})
        }else{
            const start=spoken?cuts[0][0]:Math.max(0,Math.min(d-p.max,(m.marks[0]??m.clicks[0]?.[0]??0)-4))
            const end=spoken?cuts[0][1]:Math.min(d,start+p.max)
            o.cuts=[[start,end]]
            const span=end-start
            const speaks=phrases(m).filter(l=>l.start>start+1.4&&l.start<start+.23*span)
            const cardStart=speaks[0]?.start??start+Math.min(5,span*.153)
            const cardEnd=Math.min(end-.3,cardStart+Math.min(4.1,span*.19))
            const clicks=m.clicks.filter(([t])=>t>=start&&t<end)
            const shots=[...m.marks.filter(t=>t>=start&&t<end),...clicks.map(c=>c[0]),...m.motion.map((v,i)=>[i*.5,v]).filter(([t,v])=>t>=start&&t<end&&v>.012).sort((a,b)=>b[1]-a[1]).map(v=>v[0])]
            if(shots.length<2)shots.push(start+span*.21,start+span*.53,start+span*.8)
            const examples=[]
            for(const shot of shots){
                if(!examples.some(t=>Math.abs(t-shot)<Math.max(.4,span*.14)))examples.push(Math.min(end-.05,shot+.15))
                if(examples.length>=5)break
            }
            if(span>5&&examples.length>1)o.scenes.push({kind:'cards',start:cardStart,end:cardEnd,examples:examples.sort((a,b)=>a-b),text:'',x:.5,y:.5})
            const action=clicks.find(c=>c[0]>cardEnd+.45&&c[0]<end-1)
            if(action)o.scenes.push({kind:'detail',start:Math.max(cardEnd,action[0]-.62),end:Math.min(end-.24,action[0]+2.5),x:action[1],y:action[2],text:''})
        }
    }
    if(p.id==='clutch'){
        Object.assign(o,{zoomStyle:'focused',zoomSpeed:170,captionStyle:'impact',captionWords:3,captionColor:p.accent})
        const events=highlights(m)
        o.cuts=events.length?events.map(([a,b])=>[a,b]):[[0,Math.min(d,5)]]
        o.zooms=events.map(([a,b,t])=>{
            const hit=Math.min(b-.35,Math.max(a+.35,t))
            return [Math.max(a,hit-.38),Math.min(b,hit+.5),.5,.5,1.2]
        }).filter(([a,b])=>b-a>.45)
    }
    if(p.id==='reveal'){
        const n=Math.min(5,d/2)
        o.cuts=d<.2?[[0,d]]:[[0,n],[d-n,d]]
    }
    if(p.id==='steps'){
        o.fit='contain';o.pad=4;o.radius=22;o.bg=4;o.show=!!m.track.length
        o.captionStyle='clean';o.captionWords=4
        o.cuts=d<.3?[[0,d]]:[]
        if(d>=.3)for(let i=0;i<3;i++){
            const l=d*i/3,r=d*(i+1)/3,span=Math.min(r-l,8)
            const click=m.clicks.find(([t])=>t>=l&&t<r)
            const a=Math.max(l,Math.min(r-span,click?click[0]-1.2:l+(r-l-span)/2))
            o.cuts.push([a,a+span])
        }
    }
    if(p.id==='take'){
        const [window]=spokenWindow(m,p.max)
        const trimmed=base.cuts.map(c=>[Math.max(c[0],window[0]),Math.min(c[1],window[1])]).filter(([a,b])=>b-a>.04)
        o.cuts=wordsFor(m).length?(trimmed.length?trimmed:[window]):capCuts(base.cuts,p.max)
        o.autoFace=true;o.captionStyle='impact';o.captionWords=3;o.captionColor=p.accent
    }
    return cleanScreen(o,m)
}
const clamp=x=>Math.min(1,Math.max(0,x))
function rectangle(g,x,y,w,h,r,c){
    g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=c;g.fill()
}
function text(g,label,x,y,size,color,width,italic=false){
    g.font=(italic?'italic ':'')+'bold '+size+'px Arial'
    g.fillStyle=color
    g.textAlign='center';g.textBaseline='middle'
    g.fillText(label,x,y,width)
}
function lines(g,value,width,max){
    const result=[]
    let row=''
    for(const word of value.trim().split(/\s+/)){
        let trial=(row+' '+word).trim()
        if(row&&g.measureText(trial).width>width&&result.length<max-1){result.push(row);row=word}
        else row=trial
    }
    if(row)result.push(row)
    return result
}
function shade(g,y,top=false){
    const gradient=g.createLinearGradient(0,top?0:1600,0,y)
    gradient.addColorStop(0,'rgba(7,6,16,.91)');gradient.addColorStop(1,'rgba(7,6,16,0)')
    g.fillStyle=gradient;g.fillRect(0,0,900,1600)
}
function modernOverlay(g,w,h,s,t,total,cuts,p){
    const accent=/^#[a-f0-9]{6}$/i.test(s.accent)?s.accent:p.accent
    const opening=Math.min(2.35,total*.36),closing=Math.min(1.9,total*.31)
    const head=t<opening,tail=t>total-closing
    let label=head?s.labels[0]:tail?s.labels[1]:''
    let origin=head?0:total-closing,span=head?opening:closing
    let y=.17,size=7.9,style={clutch:'impact',experiment:'impact',rhythm:'pulse',story:'plain',reveal:'ink',take:'ribbon',stream:'plain',steps:'plain'}[s.id]
    if(s.id==='popup')style='plain'
    if(s.id==='steps'){
        const step=bounded(Math.floor(3*t/total),0,2)
        span=total/3;origin=span*step;label=s.labels[step];size=6.7;y=.187
        g.save()
        const width=w*.22
        for(let i=0;i<3;i++){
            const x=w*.147+i*w*.243
            rectangle(g,x,h*.101,width,h*.004,w*.004,'#e9e3ff43')
            const fill=clamp(t/span-i)
            if(fill>0)rectangle(g,x,h*.101,width*fill,h*.004,w*.004,accent)
        }
        if(!label){
            g.fillStyle=accent;g.font='800 '+w*.063+'px VegaMont, Arial'
            g.textAlign='center';g.textBaseline='middle'
            g.fillText('0'+(step+1)+' / 03',w*.5,h*.171)
        }
        g.restore()
    }
    if(s.id==='reveal'){
        const at=cuts?.length===2?cuts[0][1]-cuts[0][0]:total/2
        const duration=Math.min(.19,total*.115)
        const phase=clamp((t-at+duration)/(duration*2))
        if(phase>0&&phase<1){
            const slide=phase<.5?4*phase**3:1-(-2*phase+2)**3/2
            const x=w*(-1.13+slide*2.26)
            g.save()
            g.transform(1,0,-w*.06/h,1,w*.03,0)
            g.fillStyle='#121316';g.fillRect(x-w*.555,0,w*1.11,h)
            g.fillStyle=accent;g.fillRect(x+w*.51,0,w*.048,h)
            g.restore()
        }
        label=s.labels[t<at?0:1]
        span=t<at?at:total-at;origin=t<at?0:at
        y=.18
    }
    if(!label?.trim())return
    if(label.length>37)size*=.79
    if(s.id!=='steps'){
        g.save()
        const grad=g.createLinearGradient(0,0,0,h*.34)
        grad.addColorStop(0,'#08061399');grad.addColorStop(.46,'#0b081456');grad.addColorStop(1,'#0b081400')
        g.fillStyle=grad;g.fillRect(0,0,w,h*.34);g.restore()
    }
    drawLayers(g,[{kind:'text',style,text:label,x:.48,y,size,accent,color:style==='ink'?'#ffffff':style==='plain'&&!s.accent?'#ffffff':accent,
        start:origin-.085,end:origin+span}],t)
}
export function overlay(g,w,h,s,elapsed,total,cuts){
    let p=templateById(s.id)
    if(!p||total<=0)return
    if(s.version===2||['experiment','rhythm'].includes(s.id))return modernOverlay(g,w,h,s,elapsed,total,cuts,p)
    if(s.accent)p={...p,accent:s.accent}
    if(s.id==='story'||s.id==='stream'){
        const key=elapsed<Math.min(2.4,total*.35)?0:total-elapsed<1.9?1:-1
        const line=s.labels[key]
        if(!line)return
        g.save();g.scale(w/900,h/1600);shade(g,540,true)
        g.font='800 72px VegaMont, Arial';g.shadowColor='#1e0c0e99';g.shadowBlur=14
        g.fillStyle='#fff';g.textAlign='center'
        lines(g,line,710,2).forEach((row,i)=>g.fillText(row,430,229+i*83,709))
        g.restore()
        return
    }
    const u=clamp(elapsed/total)
    const labels=s.labels
    const intro=Math.min(2.6,total*.45),outro=Math.min(1.7,total*.25)
    g.save();g.scale(w/900,h/1600)
    if(s.id==='reveal'){
        const section=u<.5?0:1,label=labels[section]
        const since=elapsed-total*section/2
        if(label){
            shade(g,490,true)
            const y=246+22*(1-clamp(since/.18))
            g.save();g.translate(430,y);g.rotate(-.045)
            const width=Math.min(700,Math.max(230,label.length*49+76))
            rectangle(g,-width/2,-62,width,124,12,section?p.accent:'#fff')
            text(g,label.toUpperCase(),0,5,78,'#171419',width-48,true)
            g.restore()
        }
        const flash=1-clamp(Math.abs(elapsed-total*.5)/Math.min(.14,total*.15))
        if(flash>0){g.fillStyle='rgba(255,255,255,'+flash*.72+')';g.fillRect(0,0,900,1600)}
    }
    if(s.id==='clutch'){
        const label=elapsed<intro?labels[0]:total-elapsed<outro?labels[1]:''
        if(label){
            shade(g,640,true)
            g.save()
            g.translate(423,302);g.rotate(-.065)
            const pop=1+.06*Math.sin(Math.PI*clamp(elapsed/.23))
            g.scale(pop,pop)
            g.font='italic bold 105px Arial'
            const rows=lines(g,label.toUpperCase(),690,3)
            rows.forEach((row,i)=>{
                const y=(i-(rows.length-1)/2)*104
                g.shadowColor='black';g.shadowBlur=15
                g.lineWidth=17;g.lineJoin='round';g.strokeStyle='#0c1015';g.textAlign='center';g.textBaseline='middle'
                g.strokeText(row,0,y,700)
                text(g,row,0,y,105,i===rows.length-1?p.accent:'#fff',700,true)
            })
            g.restore()
        }
    }
    if(s.id==='steps'){
        const index=Math.min(2,Math.floor(u*3))
        const phase=u*3-index
        const label=labels[index]
        shade(g,650,true);shade(g,920)
        if(label){
            rectangle(g,291,226,268,76,38,p.accent)
            text(g,'STEP 0'+(index+1),425,267,40,'#211435',225)
            g.font='bold 74px Arial'
            const rows=lines(g,label,730,2)
            rows.forEach((row,i)=>text(g,row,425,400+i*77+20*(1-clamp(phase*12)),74,'white',730))
        }
        for(let i=0;i<3;i++){
            const x=94+i*226
            rectangle(g,x,1225,208,13,6,'#ffffff45')
            if(i<=index)rectangle(g,x,1225,Math.max(2,208*(i<index?1:phase)),13,6,p.accent)
        }
    }
    if(s.id==='take'){
        const label=elapsed<intro?labels[0]:total-elapsed<outro?labels[1]:''
        if(label){
            shade(g,680)
            const words=label.trim().toUpperCase().split(/\s+/)
            const current=elapsed<intro?Math.min(words.length-1,Math.floor(elapsed*Math.max(3,words.length/intro))):words.length-1
            const group=words.slice(Math.floor(current/3)*3,Math.floor(current/3)*3+3)
            group.forEach((word,i)=>{
                const y=1110+(i-(group.length-1)/2)*101
                const hot=current%3===i
                g.font='bold 89px Arial'
                const width=Math.min(732,g.measureText(word).width+46)
                rectangle(g,425-width/2,y-46,width,94,13,hot?p.accent:'#100f16ed')
                text(g,word,425,y+4,89,hot?'#131313':'white',width-36)
            })
        }
    }
    if(s.id==='reveal'){
        rectangle(g,100,1320,650,9,4,'#100d2088')
        rectangle(g,100,1320,Math.max(3,650*u),9,4,p.accent)
    }
    g.restore()
}
