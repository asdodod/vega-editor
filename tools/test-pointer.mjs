import {start,root} from '../media.mjs'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import path from 'node:path'
import fs from 'node:fs'
import {createInterface} from 'node:readline'
process.env.VEGA_POINTER_TEST='1'
const window=start(path.join(root,'tools/check/PointerFixture.exe'),[])
const dir=fs.mkdtempSync(path.join(root,'tools/check/pointer-'))
console.log(path.basename(dir))
let proc
try{
    const id=String((await once(window.stdout,'data'))[0]).trim()
    window.stdout.on('data',b=>console.log(b.toString().trim()))
    if(!/^\d+$/.test(id))throw Error("Fixture is not open")
    const prog=process.argv.includes('--stage')?'tools/check/capture-publish':'bin'
    proc=start(path.join(root,prog,'Capture.exe'),['hwnd='+id,'pid='+window.pid,'fps=30',...(process.argv.includes('--system')?['embedded']:[])],dir)
    const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]()
    console.log((await lines.next()).value)
    if((await lines.next()).value!=='ready')throw Error('Fixture capture did not start.')
    proc.stdin.write('start\n')
    console.log('Measuring pointer on the test pattern. No system or microphone audio.')
    lines.next().then(({value})=>{if(value)console.log('Recorder reported',value)})
    for(let n=0;n<550;++n){if(proc.exitCode!==null||fs.existsSync(path.join(dir,'finish')))break;await wait(100)}
    proc.stdin.end('stop\n')
    await proc.done
    const events=fs.readFileSync(path.join(dir,'events.txt'),'utf8').trim().split(/\r?\n/).map(l=>l.split(' '))
    console.log('Samples',events.length,'visible',events.filter(p=>p[4]==='1').length,'clicks',events.filter(p=>p[3]==='1').length)
    console.log(events.slice(0,2),events.slice(-2))
}finally{
    if(proc&&!proc.stdin.destroyed)proc.stdin.end('stop\n')
    window.stdin.end('quit\n')
    await window.done
}
