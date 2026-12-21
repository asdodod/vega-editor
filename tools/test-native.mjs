import {spawn} from 'node:child_process'
import fs from 'node:fs'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const server=spawn(process.execPath,['server.mjs'],{env:{...process.env,VEGA_PORT:'48662',VEGA_DATA:'tools/check/window-preview'},windowsHide:true,stdio:['ignore','pipe','inherit']})
await once(server.stdout,'data')
try{
    const at=Date.now()
    const window=spawn('native/Vega.exe',['--window-test'],{windowsHide:true,stdio:'inherit'})
    const max=setTimeout(()=>window.kill(),20000)
    const [status]=await once(window,'exit')
    clearTimeout(max)
    console.log('Native exit',status)
    const out='tools/check/native-window.json'
    if(fs.existsSync('tools/check/rust-failure.txt')&&fs.statSync('tools/check/rust-failure.txt').mtimeMs>=at)throw Error(fs.readFileSync('tools/check/rust-failure.txt','utf8'))
    assert.ok(fs.statSync(out).mtimeMs>=at)
    const p=JSON.parse(fs.readFileSync(out))
    console.log(p)
    assert.ok(p.caption&&p.max&&p.min&&p.restore&&p.taskbar)
    // A standard top-level window has invisible hit margins while maximized.
    // DWM's extended frame measures the actual pixels seen on the desktop.
    for(const state of [p.normal,p.expanded,p.restored]){
        assert.deepEqual(state.client,state.visible,'Windows caption or non-client gap is visible')
        assert.deepEqual(state.webview,state.client,'WebView does not fill the window')
    }
    assert.deepEqual(p.expanded.visible,p.expanded.work,'Maximized Vega must leave space for the taskbar')
    assert.deepEqual(p.expanded.webview,p.expanded.work,'Every visible pixel needs to belong to the editor')
    assert.deepEqual(p.restored.outer,p.normal.outer,'Restore must return to the previous rectangle')
}finally{server.kill()}

