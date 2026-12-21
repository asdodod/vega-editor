import os from 'node:os'
import {createInterface} from 'node:readline'
import fs from 'node:fs'
import path from 'node:path'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {cliPath,selection} from './models.mjs'
import {start,root,ff} from './media.mjs'
import {clamp,clockAt,locate,lengthOf} from './web/engine.mjs'
const number={type:'number'},string={type:'string'}
const obj=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const list=properties=>({type:'array',items:obj(properties)})
const oneOf=values=>({type:'string',enum:values})
const strings={type:'array',items:string}
const findings=list({start:number,end:number,observation:string,hypothesis:string,change:string,action:oneOf(['trim','focus','review']),x:number,y:number,scale:number})
const schemas={
    takes:obj({decisions:list({id:string,keep:{type:'boolean'},reason:string,alternative:string,graphic:oneOf(['none','panel','caption','impact']),anchor:string,headline:string,detail:string})}),
    chat:obj({reply:string,operations:list({action:oneOf(['effect','replace_effect','remove_effect','resize_photo','photo','move_photo','remove_photo','cut','keep','zoom','focus','highlight','clear_zooms','title','title_style','short_label','caption','fit','ratio','volume','music','web_music','beat_sync','sound','remove_sound','clear_sounds','move_sound','sound_volume','click_sound','wallpaper','padding','layer_text','layer_box','layer_dot','remove_layer','clear_layers','chapter','pointer','blur','clean_screen']),start:number,end:number,x:number,y:number,value:number,text:string,color:string})}),
    critic:obj({summary:string,strength:string,priority:string,scores:obj({hook:number,clarity:number,pace:number,legibility:number,ending:number}),findings}),
    watch:obj({summary:string,strength:string,findings}),
    director:obj({comment:string,keep:list({start:number,end:number}),zoom:list({start:number,end:number,x:number,y:number,scale:number}),
        chapters:list({start:number,title:string}),scenes:list({start:number,end:number,kind:oneOf(['cards','detail','quote','focus','title','source','stat']),x:number,y:number,text:string,examples:{type:'array',items:number}})}),
    review:obj({summary:string,findings:list({start:number,end:number,observation:string,hypothesis:string,change:string,action:oneOf(['trim','focus','review']),x:number,y:number,scale:number})}),
    ideas:obj({concepts:list({title:string,promise:string,firstFrame:string,hook:string,test:string,payoff:string,fit:string,missing:string})}),
    script:obj({title:string,promise:string,alternate:string,beats:list({seconds:number,heading:string,voice:string,shot:string,sound:string}),shootList:strings})
}
const text=(s,n=1500)=>typeof s==='string'?s.slice(0,n):''
export function creatorData(data){
    if(!data||typeof data!=='object')return undefined
    const out=Object.fromEntries(['makes','audience','needs','goal','voice','avoid','pace','language','experiment'].map(k=>[k,text(data[k],500)]))
    if(Array.isArray(data.approvedEdits))out.examples=data.approvedEdits.slice(0,4).map(e=>({duration:Number(e.seconds)||0,keptPercent:Number(e.keep)||0,shape:text(e.shape,24),cuts:Number(e.pieces)||0,template:text(e.template,32)}))
    return out
}
export async function invoke(kind,evidence,{model='astra',effort='default',images,job={},web}={}){
    if(!Object.hasOwn(schemas,kind))throw Error('Invalid assistant task')
    if(job.cancelled)throw Error('Assistant request cancelled.')
    const selected=await selection({model,effort,images:!!images})
    job.detail=selected.name+(effort&&effort!=='default'?' · '+effort:'')
    const cwd=fs.mkdtempSync(path.join(os.tmpdir(),'vega-'))
    const name=kind==='script'?'ideas':kind==='watch'?'critic':kind
    const instruction=fs.readFileSync(path.join(root,'prompts',name+'.md'),'utf8')+(evidence.style==='journal'?'\n\n'+fs.readFileSync(path.join(root,'prompts','journal.md'),'utf8'):'')
    try{
        const schema=schemas[kind]
        fs.writeFileSync(path.join(cwd,'edit.json'),JSON.stringify(schema))
        const args=['exec','--skip-git-repo-check','--ephemeral','--ignore-user-config','--no-subagents','--sandbox','read-only','--disable','shell_tool','--output-schema','edit.json','-o','result.json']
        if(web===true){
            args.unshift('--search')
            args.push('--json','-c','web_search="live"')
        }
        if(web===false)args.push('-c','web_search="disabled"')
        args.push(...selected.args)
        if(images){
            for(const file of await images(cwd))args.push('--image',file)
        }
        const cli=await cliPath()
        if(job.cancelled)throw Error('Assistant request cancelled.')
        const proc=start(cli,[...args,'-'],cwd)
        let timedOut=false
        const limit=effort==='persistent'?0:['max','ultra'].includes(effort)?1800:600
        const timer=limit?setTimeout(()=>{timedOut=true;proc.kill()},limit*1000):null
        job.cancel=()=>{job.cancelled=true;proc.kill()}
        if(web===true){
            // Only acknowledge a tool event, never the model's own claim of a search.
            createInterface({input:proc.stdout}).on('line',line=>{
                let event
                try{event=JSON.parse(line)}catch{return}
                const type=event.item?.type||event.type||''
                if(/web[_. -]?search/i.test(type)){
                    job.webSearched=true
                    job.detail=selected.name+' · Searching the web…'
                }
                if(type==='agent_message')job.detail=selected.name+' · Checking the plan…'
                job.onTool?.(type)
            })
        }else proc.stdout.resume()
        const prompt=instruction+'\n\nReturn only the requested JSON. Task: '+kind+'\nEvidence and editing preferences:\n'+JSON.stringify(evidence)
        proc.stdin.end(prompt)
        try{await proc.done}
        catch(err){
            if(job.cancelled)throw Error('Assistant request cancelled.')
            if(timedOut)throw Error('The model did not respond within '+(limit/60)+' minutes. Try a smaller request.')
            if(/unsupported.*effort|invalid.*effort|reasoning effort.*not supported/i.test(err.message))throw Error(selected.name+' did not accept '+effort+'. Refresh the model list and try another effort.')
            if(/not supported|model.*not found|access to model|unavailable model/i.test(err.message))throw Error(selected.name+' is unavailable for this account. Check your Codex model access.')
            if(/quota|usage limit|rate limit/i.test(err.message))throw Error('Codex usage limit reached. Check your account.')
            if(/ENOENT/i.test(err.message))throw Error('Install or update the Codex desktop app.')
            if(/auth|login|sign in/i.test(err.message))throw Error('Sign in to the Codex desktop app to continue.')
            throw Error(selected.name+' could not finish this request. Check the connection and account access.')
        }finally{clearTimeout(timer);delete job.cancel}
        const result=JSON.parse(fs.readFileSync(path.join(cwd,'result.json'),'utf8'))
        return result
    }finally{
        // This directory is unique to this invocation. Never delete a project.
        if(path.dirname(cwd)===path.resolve(os.tmpdir())&&path.basename(cwd).startsWith('vega-'))fs.rmSync(cwd,{recursive:true,force:true})
    }
}
export function wordsFor(m,o){
    return o.importedWords||m.words||[]
}
export function transcriptFor(m,o,edited=false){
    let words=wordsFor(m,o)
    const pieces=[]
    let phrase
    for(const [i,[a,b,txt]] of words.entries()){
        if(edited&&!o.cuts.some(([l,r])=>(a+b)/2>=l&&(a+b)/2<r))continue
        const word=o.corrections?.[i]??txt
        if(!word)continue
        const start=edited?clockAt(o.cuts,a):a,end=edited?clockAt(o.cuts,b):b
        if(!phrase||phrase[2].length>125||start-phrase[1]>.8||/[.!?…]$/.test(phrase[2])){
            phrase=[+start.toFixed(2),+end.toFixed(2),word];pieces.push(phrase)
        }else{phrase[1]=+end.toFixed(2);phrase[2]+=' '+word}
    }
    if(JSON.stringify(pieces).length<=105000)return pieces
    const stride=Math.ceil(pieces.length/440)
    return pieces.filter((_,i)=>i%stride===0||i===pieces.length-1).slice(0,475)
}
export async function contactSheet(dir,m,cwd,times){
    const file=path.join(cwd,'samples.jpg')
    if(!times){
        await ff(['-i','source.mp4','-vf','fps='+12/m.duration+':start_time=0:round=up,scale=368:208:force_original_aspect_ratio=decrease,pad=368:208:(ow-iw)/2:(oh-ih)/2,tile=3x4','-frames:v',1,'-q:v',3,file],dir)
        return file
    }
    const canvas=createCanvas(1200,Math.ceil(times.length/3)*260),g=canvas.getContext('2d')
    g.fillStyle='#111016';g.fillRect(0,0,canvas.width,canvas.height)
    for(const [i,[src,out]] of times.entries()){
        const image=path.join(cwd,'sample-'+i+'.jpg')
        try{
            await ff(['-ss',clamp(src,0,Math.max(0,m.duration-.1)),'-i','source.mp4','-vf','scale=396:224:force_original_aspect_ratio=decrease,pad=396:224:(ow-iw)/2:(oh-ih)/2','-frames:v',1,'-q:v',3,image],dir)
            g.drawImage(await loadImage(image),(i%3)*400,Math.floor(i/3)*260)
            g.font='20px Arial';g.fillStyle='#f1edff'
            g.fillText('Edit '+out.toFixed(2)+'s',i%3*400+13,Math.floor(i/3)*260+248)
        }catch{}
    }
    fs.writeFileSync(file,canvas.toBuffer('image/jpeg',90))
    return file
}
function chart(points,duration){
    const canvas=createCanvas(1080,430),g=canvas.getContext('2d')
    g.fillStyle='white';g.fillRect(0,0,1080,430);g.font='20px Arial';g.fillStyle='#171620'
    const max=Math.max(1,...points.map(p=>p[1]))
    const x=t=>88+t*960,y=v=>373-340*v/max
    for(let i=0;i<=4;i++){
        const h=max*i/4
        g.strokeStyle='#d2d3dd';g.beginPath();g.moveTo(88,y(h));g.lineTo(1048,y(h));g.stroke()
        g.fillText((100*h).toFixed(0)+'%',10,y(h)+6)
    }
    for(let i=0;i<=6;i++)g.fillText((i*duration/6).toFixed(1)+'s',x(i/6)-27,410)
    g.strokeStyle='#6944d2';g.lineWidth=4;g.beginPath()
    points.forEach(([a,b],i)=>i?g.lineTo(x(a),y(b)):g.moveTo(x(a),y(b)));g.stroke()
    return canvas.toBuffer('image/png')
}
export async function review(dir,m,o,data,job){
    const duration=lengthOf(o.cuts)
    const points=(data.points||[]).filter(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=0&&p[0]<=1&&p[1]>=0&&p[1]<=50).slice(0,3000).sort((a,b)=>a[0]-b[0])
    const screenshot=data.chart&&/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]{10,3850000}$/.test(data.chart)
    if(points.length<2&&!screenshot)throw Error('Add a retention chart or import a retention CSV first.')
    const confirmed=data.matched===true&&(!data.seconds||Math.abs(data.seconds-duration)<Math.max(.6,duration*.006))
    let worst=.15,drop=0
    for(let i=1;i<points.length;i++){
        const delta=points[i-1][1]-points[i][1]
        if(delta>drop){worst=points[i][0];drop=delta}
    }
    const samples=[0,.04,.1,.25,.5,.7,.86,.98,worst-.08,worst-.025,worst+.025,worst+.08]
        .map(v=>clamp(v,0,.998)*duration).sort((a,b)=>a-b).map(t=>[locate(o.cuts,t),t])
    const evidence={
        duration,matchedVersion:confirmed,editedTimelineSeconds:!data.percentTime,timeUnit:data.percentTime?'percent of video, from 0 to 100':'seconds',reportLanguage:data.language==='ru'?'Russian':'English',
        request:text(data.request),creator:creatorData(data.creator),curve:points.length<=180?points:points.filter((_,i)=>i%Math.ceil(points.length/180)===0),
        sampledSourceFrames:data.frames===true,transcript:data.speech?transcriptFor(m,o,true):undefined,
        quietRegions:quietSpans(m,o)
    }
    const result=await invoke('review',evidence,{model:data.model||'astra',effort:data.effort,job,images:async cwd=>{
        const graph=path.join(cwd,screenshot?'chart.jpg':'chart.png')
        fs.writeFileSync(graph,screenshot?Buffer.from(data.chart.slice(data.chart.indexOf(',')+1),'base64'):chart(points,duration))
        const paths=[graph]
        if(data.frames===true)paths.push(await contactSheet(dir,m,cwd,samples))
        return paths
    }})
    return {summary:text(result.summary,900),matched:confirmed,findings:result.findings.slice(0,5).map(f=>({
        start:clamp(f.start,0,duration),end:clamp(f.end,0,duration),
        observation:text(f.observation,580),hypothesis:text(f.hypothesis,580),change:text(f.change,580),
        action:confirmed?f.action:'review',x:clamp(f.x,0,1),y:clamp(f.y,0,1),scale:clamp(f.scale,1.1,2.3)
    })).filter(f=>f.end>f.start)}
}
export function quietSpans(m,o){
    if(!m.sound)return []
    const out=[]
    for(const [a,b] of o.cuts){
        let start
        for(let i=Math.ceil(a*4);i<=Math.floor(b*4);i++){
            if((m.audio[i]||0)<.004&&i<Math.floor(b*4)){start??=i/4;continue}
            if(start!==undefined&&i/4-start>.65)out.push([clockAt(o.cuts,start),clockAt(o.cuts,i/4)])
            start=undefined
        }
    }
    return out.slice(0,90)
}
export async function idea(data,job){
    const kind=data.kind==='script'?'script':'ideas'
    const evidence={style:data.style==='journal'?'journal':'natural',subject:text(data.subject,1400),format:data.format==='long'?'Long form':'Shorts',language:text(data.language,28),creator:creatorData(data.creator),duration:clamp(Number(data.duration)||30,5,5400)}
    if(kind==='script'&&data.concept)evidence.concept=Object.fromEntries(['title','hook','promise','firstFrame','test','fit','payoff','missing'].map(k=>[k,text(data.concept[k],660)]))
    if(!evidence.subject&&!evidence.creator?.makes)throw Error('Add a topic or a creator brief.')
    return invoke(kind,evidence,{model:data.model||'astra',effort:data.effort,job})
}
