import fs from 'node:fs'
import {catalogue,findAsset} from '../web/assets.mjs'
import {templates} from '../web/shorts.mjs'
const known=Object.fromEntries([...catalogue,...fs.readdirSync('web/sound').filter(n=>n.endsWith('.wav')).map(n=>findAsset(n.slice(0,-4)))].filter(Boolean).map(o=>[o.id,o.type]))
const text=JSON.stringify({assets:known,shorts:Object.fromEntries(templates.map(t=>[t.id,t.labels.length]))},null,2)+'\n'
const file='native/catalogue.json'
if(!fs.existsSync(file)||fs.readFileSync(file,'utf8')!==text)fs.writeFileSync(file,text)

