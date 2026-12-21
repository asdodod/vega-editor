import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import {searchStock,stockThumb,stockPage,stockSource} from '../stock.mjs'
const folder=path.resolve('tools/check/stock')
fs.mkdirSync(folder,{recursive:true})
await assert.rejects(searchStock({query:''}),/search term/)
assert.throws(()=>stockPage('invalid'),/Refresh/)
const {items}=await searchStock({query:'waterfall',page:1})
console.log(items.length,'results,',items.filter(i=>i.direct).length,'direct')
let thumb=false,photo=false
for(const it of items.slice(0,6)){
    if(!thumb)try{
        const {type,bytes}=await stockThumb(it.id)
        assert.ok(type.startsWith('image/'));thumb=bytes.length>50
        console.log('Thumbnail',type,bytes.length)
    }catch(e){console.log(e.message)}
    if(it.direct&&!photo)try{
        const ref=await stockSource(folder,it.id)
        assert.equal(ref.license,'CC0 1.0');assert.equal(ref.creditURL,stockPage(it.id))
        assert.ok(fs.statSync(path.join(folder,'source-'+ref.id+'.jpg')).size>1024)
        photo=true;console.log('Image with credit',ref.label,ref.creditURL)
    }catch(e){console.log(e.message)}
    if(thumb&&photo)break
}
assert.ok(thumb&&photo)

