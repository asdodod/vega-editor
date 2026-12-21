import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import path from 'node:path'
import fs from 'node:fs'
export async function service(port,dir='tools/check/test-'+randomUUID(),native=process.env.VEGA_NATIVE_TEST==='1'){
    if(port===48631||!dir)throw Error('Use a dedicated test port and temporary data.')
    const installed=native&&process.env.VEGA_TEST_EXE
    const env={...process.env,VEGA_PORT:String(port),VEGA_DATA:path.resolve(dir)}
    if(installed)env.PATH=path.join(process.env.SystemRoot,'System32')
    const child=spawn(native?(installed||'native/Vega.exe'):process.execPath,native?['--serve']:['server.mjs'],{
        env,stdio:['ignore','pipe','inherit'],windowsHide:true
    })
    child.stdout.resume()
    const www='http://127.0.0.1:'+port
    try{
        for(let i=0;i<150;i++){
            if(child.exitCode!=null||child.signalCode)throw Error('Service stopped on port '+port+' ('+child.exitCode+')')
            if(fs.existsSync(path.join(dir,'library'))){
                const online=await fetch(www+'/',{signal:AbortSignal.timeout(500)}).then(async r=>r.ok&&(await r.text()).includes('<title>Vega</title>')).catch(()=>false)
                if(online)return child
            }
            await wait(80)
        }
        throw Error('Local service timeout')
    }catch(e){child.kill();throw e}
}

