import fs from 'node:fs'
import {normalized,round} from './voice.mjs'
import {clockAt} from '../web/engine.mjs'
export function excerptPlan(plan,cuts,duration){
    const excerpts=[]
    for(const span of plan.groups.filter(g=>g.keep)){
        let a=round(clockAt(cuts,span.in))
        const b=round(Math.min(duration,clockAt(cuts,span.out)))
        while(b-a>.08){
            // Break long phrases on word boundaries, never beyond five seconds.
            let end=b
            if(b>a+5){
                const split=plan.words.findLast(w=>w[1]<=span.out&&w[1]>span.in&&clockAt(cuts,w[1])<=a+4.97)
                end=split?clockAt(cuts,split[1]):a+4.95
                if(end<=a+2)end=a+4.95
            }
            excerpts.push([a,round(end)]);a=round(end)
        }
    }
    return {duration,excerpts}
}
export function audit(check){
    const report=check.report,items=[]
    const sections=['lint','runtime','layout','motion','contrast','craft','audio']
    const audited=[]
    if(report)for(const key of sections){
        const section=report[key]
        if(!section||section.enabled===false)continue
        audited.push(key)
        for(const f of section.findings||[])items.push({key,severity:f.severity,code:f.code,message:f.message})
    }
    const problems=items.filter(x=>x.severity!=='info')
    if(!report||report.browserSkipped||!check.ok&&!problems.length)problems.push({key:'check',severity:'error',message:'The full project check did not finish. See check.log.'})
    return {ok:check.ok&&!problems.length&&!!report?.ok,sections:audited,count:problems.length,findings:problems}
}
export function fastStart(file){
    const fd=fs.openSync(file,'r'),buffer=Buffer.alloc(16)
    try{
        const size=fs.fstatSync(fd).size
        for(let i=0;i<size;){
            if(fs.readSync(fd,buffer,0,16,i)<8)return false
            const type=buffer.toString('ascii',4,8)
            if(type==='moov')return true
            if(type==='mdat')return false
            let n=buffer.readUInt32BE(0)
            if(n===1)n=Number(buffer.readBigUInt64BE(8))
            if(n<8||!Number.isSafeInteger(n))return false
            i+=n
        }
        return false
    }finally{fs.closeSync(fd)}
}
export function speechReport(expected,observed,complete){
    const tokens=list=>list.flatMap(w=>w[2].split(/\s+/u)).map(normalized).filter(Boolean)
    const compare=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i])
    const full=tokens(observed.words),master=tokens(complete.words),raw=tokens(expected)
    const checks=observed.excerpts.map(row=>{
        const original=tokens(expected.filter(w=>(w[0]+w[1])/2>=row.start&&(w[0]+w[1])/2<row.end))
        const got=row.text.split(/\s+/u).map(normalized).filter(Boolean)
        return {...row,expected:original.join(' '),match:compare(original,got)}
    })
    return {expected:raw.length,cut:full.length,master:master.length,cutMatches:compare(raw,full),masterMatches:compare(raw,master),
        mismatches:checks.filter(s=>!s.match).length,excerpts:checks}
}
export function verify(qa,settings){
    const issues=[],{video,rate,duration,frames,size,audio,silence,check,transcript}=qa
    if(video.frames!==frames||Math.abs(video.duration-duration)>.055||!video.audio||Math.abs(video.audio-duration)>.055)issues.push('Check the final clip. Stream durations differ from the take list.')
    if(Math.abs(video.fps-rate.value)>.01||video.w!==size[0]||video.h!==size[1])issues.push('The video format differs from the project.')
    if(!qa.fastStart)issues.push('Fast start could not be verified.')
    if(Math.abs(audio.loudness+14)>.5||audio.peak> -1)issues.push('Check the loudness and peak values before saving.')
    if(silence.longestMs>(settings.density==='tight'?150:400))issues.push('Listen for a longer pause between takes.')
    if(!transcript.cutMatches||!transcript.masterMatches||transcript.mismatches)issues.push('Some words differ on transcription. Listen to the flagged passages.')
    if(!check.ok)issues.push('Inspect the graphics. HyperFrames reported '+check.count+' item(s).')
    return issues
}
export function writeUp(plan,qa,clips,published=false){
    const lines=[
        '# Vega · Speech edit','',published?'Approved master in out/master.mp4.':'Review out/preview.mp4 in Vega before approving the master.',
        '', '## Edit the project','',
        'Open project/ in HyperFrames. The source video and voice mix are in project/cut.mp4. The original recording remains in the Vega library.',
        'Edit headlines and layout in project/composition.json. Change word anchors and occurrence numbers in project/cues.json. After a new cut, update project/transcript.json with word timings in seconds.',
        'Run node build.mjs inside project/ to regenerate index.html and the scene files. Direct HTML edits are replaced when rebuilding. Return to Vega for a fresh checked preview after changing the take list.',
        '', '## Measurements','',
        qa.video.w+' × '+qa.video.h+' · '+qa.rate.label+' fps · '+qa.video.frames+' frames · '+qa.video.duration+' s',
        'Voice gaps '+qa.silence.totalMs+' ms total, longest '+qa.silence.longestMs+' ms.',
        'Final mix '+qa.audio.loudness+' LUFS, true peak '+qa.audio.peak+' dBTP. High-pass 80 Hz, two-pass normalization and 15 ms fades at cuts.',
        qa.mix.duck?'Sidechain music ducking, target gap '+qa.mix.targetGap+' dB.':'No audible background music.',
        'Fast start '+(qa.fastStart?'verified.':'unverified.'),
        'HyperFrames checked '+qa.check.sections.join(', ')+'. Findings '+qa.check.count+'.',
        'Local faster-whisper verified the cut and final mix. '+qa.transcript.master+' words on playback. '+qa.transcript.excerpts.length+' isolated excerpts, '+qa.transcript.mismatches+' for review.',
        ...qa.issues.map(s=>'- '+s),'','## Scene list','',
        ...clips.map(c=>'- '+c.start+'–'+c.end+' s · '+c.kind+' · '+c.headline+' · '+c.anchor),
        '','## Takes in source time','',
        ...plan.groups.map(g=>'- '+(g.keep?'Keep':'Remove')+' · '+g.in+'–'+g.out+' s · '+g.text+' · '+g.note),
        '','The SRT and JSON transcripts use seconds measured from the start of their respective video. QA details are in quality.json.']
    return lines.join('\n')+'\n'
}
