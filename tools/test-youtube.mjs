import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import path from 'node:path'
import fs from 'node:fs'
process.env.VEGA_DATA=path.join('tools','check','oauth',randomUUID())
const {youtubeService,toSeconds,clientDetails}=await import('../youtube.mjs')
let authURL, reportCalls=0
const profile=randomUUID()
const scope='https://www.googleapis.com/auth/yt-analytics.readonly https://www.googleapis.com/auth/youtube.readonly'
const json=value=>({ok:true,json:async()=>value})
const fake=async(url,opt)=>{
    const u=new URL(url)
    if(u.pathname==='/token'){
        assert.equal(opt.body.get('code'),'test-only')
        assert.ok(opt.body.get('code_verifier')?.length>=43)
        return json({access_token:'TEST_ACCESS',refresh_token:'TEST_REFRESH',scope,expires_in:3600})
    }
    if(u.pathname==='/revoke')return json({})
    assert.equal(opt.headers.Authorization,'Bearer TEST_ACCESS')
    if(u.pathname.endsWith('/channels'))return json({items:[{id:'test',snippet:{title:'Vega test channel'}}]})
    if(u.pathname.endsWith('/videos'))return json({items:[{id:'abcdef12345',snippet:{title:'Test video'},contentDetails:{duration:'PT2M34S'}}]})
    if(u.pathname.endsWith('/reports')){
        reportCalls++
        assert.equal(u.searchParams.get('ids'),'channel==MINE')
        if(u.searchParams.get('dimensions')==='elapsedVideoTimeRatio')return json({columnHeaders:[{name:'elapsedVideoTimeRatio'},{name:'audienceWatchRatio'}],rows:[[.5,.67],[.01,1.09]]})
        return json({columnHeaders:[{name:'video'},{name:'views'}],rows:[['abcdef12345',30]]})
    }
    throw Error('Unexpected test call')
}
assert.equal(toSeconds('PT7M3S'),423)
assert.throws(()=>clientDetails({web:{client_id:'invalid'}}))
const svc=youtubeService({openExternal:url=>{authURL=new URL(url)},fetchData:fake})
const send=(op,params={})=>svc({op,profile,...params})
assert.equal((await send('state')).linked,false)
await send('configure',{config:{installed:{client_id:'test-only.apps.googleusercontent.com',client_secret:'NOT_A_REAL_SECRET'}}})
await send('authorize')
assert.equal(authURL.origin,'https://accounts.google.com')
assert.equal(authURL.searchParams.get('scope'),scope)
assert.equal(authURL.searchParams.get('code_challenge_method'),'S256')
const cb=new URL(authURL.searchParams.get('redirect_uri'))
assert.equal(cb.hostname,'127.0.0.1')
const response=await fetch(cb+'?state=other&code=ignore')
assert.equal(response.status,400)
cb.searchParams.set('state',authURL.searchParams.get('state'))
cb.searchParams.set('code','test-only')
assert.equal((await fetch(cb)).status,200)
const state=await send('state')
assert.equal(state.channel,'Vega test channel')
assert.ok(!JSON.stringify(state).includes('TEST_'))
for(const f of fs.readdirSync(process.env.VEGA_DATA).filter(f=>f.endsWith('.json'))){
    const data=fs.readFileSync(path.join(process.env.VEGA_DATA,f),'utf8')
    assert.ok(!data.includes('TEST_REFRESH')&&!data.includes('NOT_A_REAL_SECRET'))
}
assert.equal((await send('report')).rows[0].duration,154)
assert.deepEqual((await send('retention',{video:'abcdef12345'})).points,[[.01,1.09],[.5,.67]])
await assert.rejects(send('retention',{video:'invalid'}))
assert.equal(reportCalls,2)
assert.equal((await send('disconnect',{revoke:true})).revoked,true)
assert.equal((await send('state')).linked,false)
console.log('OAuth loopback, channel mapping, DPAPI, reporting, retention and disconnect passed against fixtures')
