import fs from 'node:fs'
import path from 'node:path'
import {mediaRun,probe} from '../speech/processing.mjs'
import {packageProject,checkProject,renderProject,write} from '../speech/hyperframes.mjs'
const tmp=process.argv[2]?path.resolve(process.argv[2]):fs.mkdtempSync(path.resolve('tools/check/hf-'))
console.log(tmp)
const project=path.join(tmp,'project'),job={}
fs.mkdirSync(project,{recursive:true})
const src=path.resolve('tools/check/spoken-test/source.mp4')
if(!fs.existsSync(path.join(project,'cut.mp4')))await mediaRun(tmp,['-i',src,'-t',4,'-c:v','copy','-c:a','aac','-movflags','+faststart','project/cut.mp4'],job)
const spec={w:960,h:540,fps:30,duration:4,lang:'ru',accent:'#c8623c',clips:[
 {id:'p1',kind:'panel',anchor:'выберем',headline:'Сначала выберем лучшие дубли',detail:'',start:.08,end:1.98},
 {id:'p2',kind:'caption',anchor:'субтитры',headline:'Теперь добавим субтитры и музыку',detail:'',start:2.05,end:3.97}
]}
const words=[[0,.54,'Сначала'],[.54,1.12,'выберем'],[1.12,1.56,'лучшие'],[1.56,2.02,'дубли.'],[2.05,2.45,'Теперь'],[2.45,2.87,'добавим'],[2.87,3.3,'субтитры'],[3.3,3.37,'и'],[3.37,3.98,'музыку.']]
packageProject(project,spec,{p1:{word:'Выберем',pre:.46,post:1.44},p2:{word:'субтитры.',pre:.82,post:1.1}},words)
const check=await checkProject(tmp,job)
console.log(check.ok,Object.keys(check.report||{}),check.summary)
if(!process.env.ONLY_CHECK){
    await renderProject(tmp,tmp,spec,job)
    console.log(await probe(tmp,'render.mp4'))
    await mediaRun(tmp,['-ss',1.6,'-i','render.mp4','-frames:v',1,'measured.jpg'],job)
}
