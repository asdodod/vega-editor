import {sourceFile} from './web/editing.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {randomUUID} from 'node:crypto'
import {project,read,save,library} from './media.mjs'
import {editDuration} from './web/mixer.mjs'
const index=new Map()
const clean=name=>String(name||'').trim().replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').slice(0,100)
function mtime(dir,key){
    try{return fs.statSync(path.join(dir,key+'.json')).mtimeMs}catch{return 0}
}
function entry(id,dir){
    const source=mtime(dir,'meta')
    if(!source)return
    const changed=mtime(dir,'edit'),info=mtime(dir,'project')
    const stamp=[source,changed,info].join('_')
    if(index.get(id)?.stamp===stamp)return index.get(id).row
    const meta=read(dir,'meta')
    if(!meta)return
    const edit=read(dir,'edit'),attrs=read(dir,'project',{})
    const row={id,name:meta.name,created:attrs.created||source,time:Math.max(changed,source,attrs.renamed||0),
        duration:edit?.cuts?.length?editDuration(edit):meta.duration,original:meta.duration,
        w:meta.w,h:meta.h,clips:edit?.cuts?.length||1,mode:edit?.short?'short':edit?.style==='journal'?'journal':edit?.editMode||'',
        star:!!attrs.star,archived:!!attrs.archived,version:!!attrs.from}
    if(meta.blank){
        const scene=edit?.scenes?.find(s=>s.kind==='source')
        const ref=edit?.sources?.find(r=>r.id===scene?.asset)
        if(ref)row.cover=sourceFile(ref)
    }
    index.set(id,{stamp,row})
    return row
}
export function listProjects(){
    const ids=fs.readdirSync(library).filter(id=>/^(demo|[a-f0-9-]{36})$/.test(id))
    return ids.map(id=>entry(id,project(id))).filter(Boolean).sort((a,b)=>b.time-a.time)
}
export function modifyProject({id,action,name,value}){
    const dir=project(id),meta=read(dir,'meta')
    if(!meta)throw Error('Project not found.')
    const p=read(dir,'project',{created:mtime(dir,'meta')})
    if(action==='rename'){
        if(!clean(name))throw Error('Enter a project name.')
        save(dir,'meta',{...meta,name:clean(name)})
        p.renamed=Date.now()
    }else if(action==='star'||action==='archived'){
        p[action]=value===true
    }else if(action==='duplicate'){
        const to=randomUUID(),out=project(to)
        fs.mkdirSync(out)
        try{
            // Media is immutable. A hard link to each media file keeps the data on disk once.
            for(const f of fs.readdirSync(dir)){
                if(/^(source\.mp4|thumb\.jpg|cards\.jpg|music-[a-f0-9-]{36}\.wav|overlay-[a-f0-9-]{36}\.mp4|source-[a-f0-9-]{36}\.(?:jpg|png))$/.test(f))fs.linkSync(path.join(dir,f),path.join(out,f))
                if(/^(track|edit|speech|speech-rms|speech-last|speech-plan-[a-f0-9-]{36}|faces)\.json$/.test(f))fs.copyFileSync(path.join(dir,f),path.join(out,f))
            }
            if(!fs.existsSync(path.join(out,'source.mp4')))throw Error('Missing video')
            save(out,'project',{created:Date.now(),from:id})
            save(out,'meta',{...meta,id:to,name:clean(name)||clean(meta.name).slice(0,91)+' copy'})
            return entry(to,out)
        }catch{
            if(path.dirname(out)===path.resolve(library)&&path.basename(out)===to)fs.rmSync(out,{force:true,recursive:true})
            throw Error('The working drive could not link this footage. Your project is unchanged.')
        }
    }else throw Error('Unknown project action.')
    save(dir,'project',p)
    index.delete(id)
    return entry(id,dir)
}
