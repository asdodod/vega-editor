import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {musicRequest,privateLinks} from '../web/music-request.mjs'
import {videoPath,stripVideoPaths} from '../web/effects.mjs'
import {addBed,audioLink,gameAudio,gameItems,publicAddress} from '../web-audio.mjs'
import {chat} from '../assistant.mjs'
import {defaults} from '../web/engine.mjs'

const url='https://music.example.net/audio.mp3?token=private123'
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
for(const u of ['http://example.org/f.mp3','file:///file.wav','https://127.0.0.1/f.mp3','https://token@example.org/f.wav','https://sub.local/f.wav','https://host.example.net:1234/f.mp3','https://youtu.be/test']){
    assert.throws(()=>audioLink(u))
}
assert.equal(audioLink(url+'#start').href,url)
const title='<div class="art-preview-title"><a href="/content/chill">Chill</a></div>'
const list=gameItems('<option value="4" selected>CC0</option>'+title)
assert.equal(list.length,1)
assert.equal(gameItems(title).length,0)
const license='<div class="field-name-field-art-licenses"><a href="https://creativecommons.org/publicdomain/zero/1.0/"><div class="license-name">CC0</div></a></div>'
const files='<div class="field-name-field-art-files "><a href="https://opengameart.org/sites/default/files/chill.mp3" download data-size="length=100000">File</a></div>'
assert.equal(gameAudio(list[0],files),undefined)
assert.equal(gameAudio(list[0],license.replace('CC0','CC-BY')+files),undefined)
assert.equal(gameAudio(list[0],license+files).license,'CC0')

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
console.log('Offline checks passed: audio links, no silent fallback, CC0, explicit intent, history, URL checks, mix and request counts.')
