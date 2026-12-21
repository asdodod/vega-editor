import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {musicRequest,privateLinks} from '../web/music-request.mjs'
import {videoPath,stripVideoPaths} from '../web/effects.mjs'
import {addBed,audioLink,gameAudio,gameItems,publicAddress,pageAudio} from '../web-audio.mjs'
import {chat} from '../assistant.mjs'
import {defaults} from '../web/engine.mjs'

const url='https://music.example.net/audio.mp3?token=private123'
const grab='okay can you please grab another music from the internet?'
for(const text of [grab,'Could you get me a different track online?', 'Grab another synthwave song from the web, please!', 'можешь взять другой трек из интернета?','подбери другую музыку из интернета']){
    assert.ok(musicRequest(text).fast,text)
}
for(const text of ['Did you grab another music from the internet?', 'Do not grab music online', 'grab the music', 'Where can I get a track online?', 'не бери музыку из интернета']){
    assert.equal(musicRequest(text).intent,false,text)
}
const file='C:\\Videos\\Example.mp4'
assert.equal(videoPath(file),file)
assert.equal(videoPath('https://example.net/foo.mp4'),undefined)
assert.equal(stripVideoPaths('attach "'+file+'" then zoom'), 'attach [local video] then zoom')
assert.equal(privateLinks('play '+url),'play [audio link]')
for(const q of ['добавь музыку из интернета','add some music from the internet','загрузи '+url,url]){
    const m=musicRequest(q)
    assert.equal(m.intent,true,q)
    assert.equal(m.fast,true,q)
}
for(const q of ['добавь зум и подбери музыку из интернета','make a cool montage with a webcam and music from internet','zoom here then add '+url]){
    const m=musicRequest(q)
    assert.ok(m.intent&&!m.fast,q)
}
for(const q of ['How do I add music from the web?', 'почему ты не поставил музыку из интернета?', 'do not add music online','добавь зум без музыки из сети','recommend a track from the internet','Use a web camera']){
    assert.equal(musicRequest(q).intent,false,q)
}
assert.ok(musicRequest(url+' '+url).multiple)
assert.ok(!musicRequest('add '+url+' see https://example.net/page?signature=private123').clean.includes('private123'))
for(const ip of ['127.0.0.1','10.0.1.1','172.18.0.4','192.168.100.1','169.254.169.254','0.0.0.0','::1','::ffff:127.0.0.1','fe80::1','fd00::beef','2001:db8::1','2002:7f00:1::1']){
    assert.equal(publicAddress(ip),false,ip)
}
for(const ip of ['1.1.1.1','2606:4700:4700::1111'])assert.equal(publicAddress(ip),true,ip)
for(const u of ['http://example.org/f.mp3','file:///file.wav','https://127.0.0.1/f.mp3','https://token@example.org/f.wav','https://sub.local/f.wav','https://host.example.net:1234/f.mp3']){
    assert.throws(()=>audioLink(u))
}
assert.equal(audioLink(url+'#start').href,url)
const page='https://example.org/track'
const mp3='https://example.org/MixedCase.mp3'
assert.equal(pageAudio('<a href="/demo.ogg"><a download href="MixedCase.mp3">',page),mp3)
assert.equal(pageAudio('<a href="song.wav?a=1&amp;b=2">',page),'https://example.org/song.wav?a=1&b=2')
assert.throws(()=>pageAudio('<script><a href="/test.mp3"></script><a href="https://localhost/song.wav">',page),/No downloadable/)
assert.throws(()=>pageAudio('<a href="/a.wav"><a href="/b.wav">',page),/several tracks/)
const title='<div class="art-preview-title"><a href="/content/chill">Chill</a></div>'
const list=gameItems('<option value="4" selected>CC0</option>'+title)
assert.equal(list.length,1)
assert.equal(gameItems(title).length,0)
const license='<div class="field-name-field-art-licenses"><a href="https://creativecommons.org/publicdomain/zero/1.0/"><div class="license-name">CC0</div></a></div>'
const files='<div class="field-name-field-art-files "><a href="https://opengameart.org/sites/default/files/chill.mp3" download data-size="length=100000">File</a></div>'
assert.equal(gameAudio(list[0],files),undefined)
assert.equal(gameAudio(list[0],license.replace('CC0','CC-BY')+files),undefined)
assert.equal(gameAudio(list[0],license+files).license,'CC0')
const encodings=license+files+files.replace('chill.mp3','chill.ogg')
assert.equal(pageAudio(encodings,list[0].source),'https://opengameart.org/sites/default/files/chill.mp3')
assert.ok(musicRequest('Add music from '+list[0].source).fast)

const m={w:1280,h:720,duration:12,clicks:[],track:[],motion:[],marks:[],sound:false,audio:[]}
const o=defaults(m)
const clip={id:randomUUID(),name:'My audio',duration:4,at:6,volume:20,length:4,offset:0,peaks:[142]}
const bed={id:randomUUID(),name:'Test track',sourceInfo:{provider:'Fixture',license:'CC0'},duration:9,peaks:[68,70]}
o.audioClips=[clip]
const result=addBed(addBed(o,bed,19),bed,22)
assert.equal(result.audioClips.length,2)
assert.deepEqual(result.audioClips[0],clip)
assert.equal(result.audioClips[1].volume,22)
assert.ok(result.audioClips[1].loop)
assert.equal(result.audioClips[1].length,12)
let calls=0,downloads=0
const stub=async (kind,e,opts)=>{
    calls++
    assert.ok(!JSON.stringify(e).includes('private123'))
    assert.equal(opts.web,true)
    if(e.request==='What would you change?')return {reply:'Try a shorter intro.',operations:[]}
    return {reply:'',operations:[{action:'web_music',text:'https://unused.example.org/test.mp3',value:18}]}
}
const download=async(_,request)=>{downloads++;assert.equal(request.url,url);return bed}
const ask=(message,web=true)=>chat('.',m,o,{message,web,frames:false,history:[{role:'user',text:url}]},{},stub,download)
await assert.rejects(ask(url,false),/Turn on Web/)
assert.equal(downloads,0)
const direct=await ask(url)
assert.equal(direct.messageForHistory,'[audio link]')
assert.ok(direct.edit.audioClips[1].webBed)
assert.equal(calls,0)
assert.equal(downloads,1)
await ask('Add music from '+url+' and change the background')
assert.equal(calls,1)
assert.equal(downloads,2)
const unrelated=await ask('What would you change?')
assert.equal(unrelated.edit,null)
assert.equal(downloads,2)
assert.equal(calls,2)
const before={...o,soundFx:true,clickVolume:34,sounds:[{id:'mouse',start:2,volume:30}],audioClips:[clip,
    {id:'groove',name:'Lo-fi groove',at:0,offset:0,duration:10.66,length:12,loop:true,volume:14,duck:true}]}
const replace=web=>chat('.',m,before,{message:grab,web,frames:true,vision:'timeline'},{},stub,async(_,request)=>{
    assert.equal(request.url,undefined)
    downloads++
    return bed
})
await assert.rejects(replace(false),/Turn on Web/)
const changed=await replace(true)
assert.equal(calls,2)
assert.equal(downloads,3)
assert.equal(changed.edit.audioClips.length,2)
assert.deepEqual(changed.edit.audioClips[0],clip)
assert.equal(changed.edit.audioClips[1].id,bed.id)
assert.equal(changed.edit.audioClips[1].volume,14)
assert.equal(changed.edit.clickVolume,34)
assert.deepEqual(changed.edit.sounds,before.sounds)
assert.equal(before.audioClips[1].id,'groove')
assert.match(changed.reply,/Imported Test track.*14%/)
const query='Search the whole internet and grab an ambient track'
for(const text of [query,'Search the web and add synthwave music','найди в интернете и поставь другой трек','поищи по всему интернету и добавь музыку','add music from example.org']){
    assert.ok(musicRequest(text).search&&!musicRequest(text).fast,text)
}
const search=(link,live=true)=>chat('.',m,before,{message:query,web:true,frames:false},{},async(_,e,{job})=>{
    assert.equal(e.web.enabled,true)
    job.webSearched=live
    return {operations:[{action:'web_music',text:link,value:0}],reply:''}
},async(_,r)=>{
    downloads++
    assert.equal(r.url,mp3)
    assert.ok(r.searched)
    return bed
})
await assert.rejects(search('unavailable'),/No matching/)
assert.equal(downloads,3)
assert.ok(!(await search(mp3,false)).searched)
const found=await search(mp3)
assert.ok(found.searched)
assert.equal(found.edit.audioClips[1].volume,14)
assert.equal(downloads,5)
const history=[{role:'user',text:'Replace the music with synthwave at 14%'},{role:'assistant',text:'Which source?'}]
const tried=[]
const follow=(message,web=true)=>chat('.',m,before,{message,history,web,frames:false},{},async(_,e)=>{
    assert.deepEqual(e.history,history)
    assert.equal('musicRequested' in e.web,false)
    return {reply:'',operations:[page,mp3+'?id=42','synthwave'].map(text=>({action:'web_music',text,value:0}))}
},async(_,r)=>{
    tried.push(r.url)
    if(r.url===page)throw Error('HTTP 403')
    return bed
})
assert.equal((await follow('from the internet',false)).edit,null)
assert.equal(tried.length,0)
for(const prompt of ['from the internet','из интернета','давай второй','use that one and keep the click sounds']){
    const r=await follow(prompt)
    assert.equal(r.edit.audioClips.length,2)
    assert.deepEqual(r.edit.sounds,before.sounds)
    assert.match(r.reply,/Imported Test track.*14%/)
    assert.deepEqual(tried.splice(0),[page,mp3+'?id=42'])
}
console.log('Passed: shortcuts, chat context, Web toggle, alternate sources, URL checks, mix and request counts.')
