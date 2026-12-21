// Analysis uses integer 10 ms hops. A transcript is evidence for meaning, never
// the sole source of a cut boundary.
export const hop=.01
export const round=x=>Math.round(x*10000)/10000
const clip=(v,a,b)=>Math.min(b,Math.max(a,v))
export function speechMask(env,threshold=-30){
    const n=env.length,peaks=new Float32Array(n),speech=new Uint8Array(n)
    for(let i=0;i<n;i++){
        let max=-120
        for(let j=Math.max(0,i-3);j<Math.min(n,i+4);j++)max=Math.max(max,env[j])
        peaks[i]=max
    }
    for(let i=0;i<n;){
        if(peaks[i]<threshold){i++;continue}
        let j=i+1
        while(j<n&&peaks[j]>=threshold)j++
        if(j-i>=11){
            // Extend through short endings but never consume the next sustained
            // phrase. Otherwise the 250 ms look-ahead erases every 160–249 ms gap.
            let stop=j
            while(stop<n){
                let next=stop
                while(next<n&&peaks[next]<threshold&&next-stop<25)next++
                if(next>=n||next-stop>=25)break
                let tail=next
                while(tail<n&&peaks[tail]>=threshold)tail++
                if(tail-next>=11)break
                stop=tail
            }
            speech.fill(1,i,stop)
            j=stop
        }
        i=j
    }
    return speech
}
export function intervals(mask,value=1){
    const result=[]
    for(let i=0;i<mask.length;){
        if(mask[i]!==value){i++;continue}
        let j=i+1
        while(mask[j]===value)j++
        result.push([i,j]);i=j
    }
    return result
}
export function silenceStats(env){
    const mask=speechMask(env),silences=intervals(mask,0)
    const n=silences.reduce((sum,[a,b])=>sum+b-a,0)
    return {totalMs:n*10,longestMs:silences.reduce((max,[a,b])=>Math.max(max,(b-a)*10),0),
        longGaps:silences.filter(([a,b])=>b-a>=100).length,totalSeconds:round(env.length*hop)}
}
export const normalized=s=>String(s||'').normalize('NFKC').toLocaleLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'')
export function wordAnchor(words,word,n=1,offset=0){
    const key=normalized(word)
    if(!key)return null
    let count=0
    for(const [a,,label] of words)if(normalized(label)===key&&++count===n)return round(a+offset)
    return null
}
function tokens(s){return String(s).split(/\s+/).map(normalized).filter(Boolean)}
const accept=/^(?:вот это хорошо|вот так хорошо|этот вариант|хороший (?:вариант|дубль)|that was good|keep that|use that take)(?: |$)/u
const reject=/^(?:не не пойд[её]т|не пойд[её]т|нет не то|стоп|заново|ещ[её] раз|давай заново|неудачный дубль|start over|bad take|cut that|nope)(?: |$)/u
const filler=/^(?:ээ+|эм+|м+|ну|короче|типа|uh+|um+|erm+|hmm+)$/u
function buildPhrase(words,first,last,a,b){
    const subset=words.slice(first,last)
    return {in:round(a),out:round(b),text:subset.map(w=>w[2]).join(' '),first,last,keep:true,note:'Complete phrase',warning:'',rejected:[]}
}
export function takeCandidates(words,mask,duration,options={}){
    const groups=[],regions=intervals(mask)
    if(!regions.length)throw Error('No sustained speech above −30 dBFS. Check the microphone level or use a louder recording.')
    // Long silent gaps are reviewed separately even when the recognizer merged two takes.
    const parts=[]
    for(const [a,b] of regions){
        const prev=parts.at(-1)
        if(prev&&a-prev[1]<100)prev[1]=b
        else parts.push([a,b])
    }
    let wi=0
    const pauses=intervals(mask,0).filter(([l,r])=>r-l>=100)
    for(const [j,[a,b]] of parts.entries()){
        const first=wi
        const lo=j?((parts[j-1][1]+a)/2)*hop:0
        const hi=j===parts.length-1?duration:((b+parts[j+1][0])/2)*hop
        while(wi<words.length&&words[wi][0]<hi)wi++
        const before=groups.length
        if(first===wi){
            groups.push({...buildPhrase(words,first,wi,Math.max(lo,a*hop-.02),Math.min(hi,b*hop+.03)),keep:false,note:'Sound without recognized words',warning:'Listen for noise or missed speech.'})
            continue
        }
        let from=first,left=lo
        for(let i=first;i<wi;i++){
            const w=words[i],next=words[i+1]
            const split=i===wi-1||next[0]-w[1]>.61||/[.!?…]["'»”)]?$/.test(w[2])||
                i-from>=23&&next[0]-w[1]>.13||i-from>=43
            if(!split)continue
            let right=hi
            if(i<wi-1){
                const mid=(w[1]+next[0])*.5
                let best=mid,score=Infinity
                const start=Math.max(Math.ceil((w[0]+.03)/hop),Math.round((mid-.2)/hop))
                for(let k=start;k<=Math.min(mask.length-1,Math.floor((next[0]+.12)/hop));k++){
                    const s=(mask[k]?1:0)+Math.abs(k*hop-mid)
                    if(s<score){score=s;best=k*hop}
                }
                right=clip(best,left+.04,hi)
            }
            if(right>left+.019){
                const l=buildPhrase(words,from,i+1,left,right)
                const slice=mask.subarray(Math.round(left/hop),Math.min(mask.length,Math.round(right/hop)))
                const start=slice.indexOf(1),end=slice.lastIndexOf(1)
                if(start>=0){
                    l.in=round(Math.max(left,left+start*hop-.02))
                    l.out=round(Math.min(right,left+(end+1)*hop+.03))
                }else l.warning='Weak signal. Listen before trimming.'
                if(options.fillers==='remove'&&tokens(l.text).every(t=>filler.test(t))){
                    l.keep=false;l.note='Filler only'
                }
                groups.push(l)
            }
            from=i+1;left=right
        }
        if(j>0&&groups[before])groups[before].warning='After a pause of '+round((a-parts[j-1][1])*hop)+' s. Check for a repeated take.'
    }
    for(let i=0;i<groups.length;i++){
        const g=groups[i],previous=groups[i-1],text=tokens(g.text).join(' ')
        g.id='S'+(i+1)
        if(!text)continue
        if(accept.test(text)&&previous){
            g.keep=false;g.note='Speaker approves the preceding take'
            previous.keep=true;previous.note='Approved by the speaker';previous.preferred=true;continue
        }
        if(reject.test(text)||text==='нет'){
            g.keep=false;g.note='Possible retake instruction'
            if(previous&&!previous.preferred&&previous.keep&&tokens(previous.text).length){
                previous.keep=false;previous.note='Speaker stopped or restarted';previous.warning='Check before removing this take.'
            }
            continue
        }
        const list=tokens(text)
        if(list.length>=3){
            for(let k=i-1;k>=Math.max(0,i-5);k--){
                const other=groups[k],old=tokens(other.text)
                if(old.length<3||!old.slice(0,3).every((word,i)=>word===list[i]))continue
                if(old.join(' ')===text||old.length<list.length&&old.every((w,i)=>w===list[i])){
                    const rejected=other.preferred?g:other
                    rejected.keep=false;rejected.note='Repeated or incomplete take'
                    const chosen=other.preferred?other:g
                    chosen.rejected.push(rejected.id+' · '+rejected.note)
                    if(!chosen.preferred)chosen.note='Complete version of '+rejected.id
                }else g.warning='Similar opening to '+other.id+'. Compare both.'
                break
            }
        }
    }
    return {groups,longGaps:pauses.map(([a,b])=>[round(a*hop),round(b*hop)])}
}

export function speechCuts(groups,mask,duration,fps,options={},words=[]){
    const natural=options.density==='natural',minimum=natural?40:16,retained=natural?.220:.050
    const cuts=[]
    const frameCount=Math.floor(duration*fps+.001)
    const frame=t=>clip(Math.round(t*fps),0,frameCount)
    function add(a,b){
        const start=frame(a),end=frame(b),last=cuts.at(-1)
        if(end<=start)return
        if(last&&start<=last[1])last[1]=Math.max(end,last[1])
        else cuts.push([start,end])
    }
    for(const g of groups){
        if(!g.keep)continue
        const first=Math.max(0,Math.round(g.in/hop)),slice=mask.subarray(first,Math.round(g.out/hop))
        let l=slice.indexOf(1),r=slice.lastIndexOf(1)
        if(l<0){add(g.in,g.out);continue}
        let start=Math.max(g.in,(first+l)*hop-.02)
        const end=Math.min(g.out,(first+r+1)*hop+.03)
        const holes=[]
        for(const [a,b] of intervals(slice,0))if(a>l&&b<=r&&b-a>=minimum)holes.push([(first+a)*hop+retained/2,(first+b)*hop-retained/2])
        if(options.fillers==='remove')for(let i=g.first;i<g.last;i++){
            if(!filler.test(normalized(words[i]?.[2])))continue
            const [a,b]=words[i],before=words[i-1]?.[1]??start,after=words[i+1]?.[0]??end
            // Do not cut a filler that is fused to the next word.
            if(a-before<.05||after-b<.05)continue
            const left=slice.lastIndexOf(0,Math.max(0,Math.round(a/hop)-first))
            const right=slice.indexOf(0,Math.max(0,Math.round(b/hop)-first))
            if(left>=0&&right>left&&a-(first+left)*hop<.18&&(first+right)*hop-b<.18)holes.push([(first+left)*hop,(first+right)*hop])
        }
        for(const [a,b] of holes.sort((a,b)=>a[0]-b[0])){
            if(a>start)add(start,a)
            start=Math.max(start,b)
        }
        if(end>start)add(start,end)
    }
    const out=cuts.filter(([a,b])=>b-a>=Math.max(1,Math.ceil(.02*fps))).map(([a,b])=>[a/fps,b/fps])
    if(!out.length)throw Error('Keep at least one spoken phrase.')
    return out
}
export function retimeWords(words,cuts){
    const result=[]
    let time=0,i=0
    for(const [a,b] of cuts){
        while(i<words.length&&words[i][0]<b){
            const [start,end,word]=words[i++]
            if(end<=a||start<a-.18)continue
            const l=Math.max(time,time+start-a),r=Math.min(time+b-a,time+end-a)
            if(r>l)result.push([round(l),round(r),word])
        }
        time+=b-a
    }
    return result
}
