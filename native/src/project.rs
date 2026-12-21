//! Project library. Metadata writes are atomic. Only immutable media is hard linked.
use std::{collections::HashMap, fs::{self,File}, io::{BufWriter,Write}, path::{Path,PathBuf}, sync::Mutex,time::{SystemTime,UNIX_EPOCH}};
use anyhow::{Result,Context,ensure,bail};
use serde_json::{Value as V,json};
use uuid::Uuid;
use crate::edit;

pub fn now()->u64{stamp(SystemTime::now())}
fn stamp(t:SystemTime)->u64{t.duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64}
pub fn uid()->String{Uuid::new_v4().to_string()}
pub fn valid_id(id:&str)->bool{id.len()==36 && id.bytes().all(|b|b.is_ascii_hexdigit()||b==b'-')&&Uuid::try_parse(id).is_ok()}
pub fn id_ok(id:&str)->bool{id=="demo"||valid_id(id)}
pub fn valid_media(file:&str)->bool{
    matches!(file,"source.mp4"|"thumb.jpg"|"cards.jpg")||
        file.strip_prefix("music-").and_then(|v|v.strip_suffix(".wav")).is_some_and(valid_id)||
        file.strip_prefix("overlay-").and_then(|v|v.strip_suffix(".mp4")).is_some_and(valid_id)||
        file.strip_prefix("source-").and_then(|v|v.strip_suffix(".jpg").or_else(||v.strip_suffix(".png"))).is_some_and(valid_id)
}
fn valid_version(k:&str)->bool{k.len()==15&&k.starts_with("v-")&&k[2..].bytes().all(|b|b.is_ascii_digit())}
fn versions(dir:&Path)->Result<Vec<String>>{
    let mut list=Vec::new();
    for file in fs::read_dir(dir)?.flatten(){
        if let Some(name)=file.file_name().to_str().and_then(|n|n.strip_suffix(".json")).filter(|n|valid_version(n)){
            list.push(name.to_owned());
        }
    }
    list.sort_unstable_by(|a,b|b.cmp(a)); Ok(list)
}
pub fn name(value:&str)->String{
    value.split(|c:char|c.is_control()||c.is_whitespace()).filter(|x|!x.is_empty()).collect::<Vec<_>>().join(" ").chars().take(100).collect()
}
pub fn read(dir:&Path,key:&str)->Option<V>{
    let bytes=fs::read(dir.join(format!("{key}.json"))).ok()?;
    serde_json::from_slice(&bytes).ok()
}
pub fn save(dir:&Path,key:&str,data:&V)->Result<()>{
    let tmp=dir.join(format!(".{key}.{}.tmp",uid()));
    let mut out=BufWriter::new(File::create_new(&tmp)?);
    let result=(||->Result<()>{
        serde_json::to_writer(&mut out,data)?;
        out.flush()?;
        drop(out);
        fs::rename(&tmp,dir.join(format!("{key}.json")))?;
        Ok(())
    })();
    if result.is_err(){let _=fs::remove_file(tmp);}
    result
}
pub fn metadata(dir:&Path)->Result<V>{
    let mut m=read(dir,"meta").context("Project not found.")?;
    for k in ["speech","faces"]{
        if let Some(V::Object(v))=read(dir,k){m.as_object_mut().context("Invalid project")?.extend(v)}
    }
    Ok(m)
}
pub fn duration(m:&V)->Result<f64>{
    m["duration"].as_f64().filter(|x|*x>0.).context("Invalid video duration")
}
struct Row{stamp:[Option<SystemTime>;3],value:V}
pub struct Library{
    pub base:PathBuf,
    pub exports:PathBuf,
    index:Mutex<HashMap<String,Row>>,
    writes:Mutex<()>,
}
impl Library{
    pub fn new(data:&Path)->Result<Self>{
        let base=data.join("library");
        // Portable projects stay next to the editor. Exports survive upgrades
        // and uninstall. An explicit VEGA_DATA isolates the entire library.
        let exports=if std::env::var_os("VEGA_DATA").is_some(){
            data.join("Exports")
        }else{
            PathBuf::from(std::env::var_os("LOCALAPPDATA").context("Missing Windows profile folder.")?)
                .join("Vega Editor").join("Exports")
        };
        fs::create_dir_all(&base)?;fs::create_dir_all(&exports)?;
        Ok(Self{base,exports,index:Mutex::new(HashMap::new()),writes:Mutex::new(())})
    }
    pub fn dir(&self,id:&str)->Result<PathBuf>{
        ensure!(id_ok(id),"Project not found.");
        let p=self.base.join(id);
        ensure!(p.is_dir()&&!p.is_symlink(),"Project not found.");
        Ok(p)
    }
    pub fn fresh(&self)->Result<PathBuf>{
        let dir=self.base.join(uid());
        fs::create_dir(&dir)?; Ok(dir)
    }
    fn entry(&self,id:&str,dir:&Path)->Option<V>{
        let stamps=["meta.json","edit.json","project.json"].map(|f|fs::metadata(dir.join(f)).ok()?.modified().ok());
        let source=stamp(stamps[0]?);
        if let Some(row)=self.index.lock().unwrap().get(id).filter(|r|r.stamp==stamps){return Some(row.value.clone())}
        let edited=stamps[1].map(stamp).unwrap_or_default();
        let m=read(dir,"meta")?;
        let e=read(dir,"edit").unwrap_or_default();
        let attrs=read(dir,"project").unwrap_or_default();
        let mode=if e["short"].is_object(){"short"}else if e["style"]=="journal"{"journal"}else{e["editMode"].as_str().unwrap_or("")};
        let (len,count)=if let Some(cuts)=e["cuts"].as_array().filter(|a|!a.is_empty()){
            (cuts.iter().filter_map(|c|Some(c[1].as_f64()?-c[0].as_f64()?)).sum::<f64>(),cuts.len())
        }else{(duration(&m).ok()?,1)};
        let len=e["audioClips"].as_array().into_iter().flatten().fold(len,|end,c|{
            end.max(c["at"].as_f64().unwrap_or(0.)+c["length"].as_f64().unwrap_or(0.))
        });
        let cover=if m["blank"]==true{
            let first=e["scenes"].as_array().and_then(|scenes|scenes.iter().find(|s|s["kind"]=="source"));
            first.and_then(|s|{
                let asset=s["asset"].as_str().filter(|id|valid_id(id))?;
                let image=e["sources"].as_array()?.iter().find(|r|r["id"]==asset)?;
                let ext=if image["png"]==true{"png"}else{"jpg"};
                Some(format!("source-{asset}.{ext}"))
            })
        }else{None};
        let row=json!({"id":id,"name":m["name"],"cover":cover,"created":attrs["created"].as_u64().unwrap_or(source),
            "time":source.max(edited).max(attrs["renamed"].as_u64().unwrap_or_default()),
            "duration":len,"original":m["duration"],"w":m["w"],"h":m["h"],"clips":count,
            "mode":mode,"star":attrs["star"]==true,"archived":attrs["archived"]==true,"version":attrs["from"].is_string()});
        self.index.lock().unwrap().insert(id.to_owned(),Row{stamp:stamps,value:row.clone()});
        Some(row)
    }
    pub fn list(&self)->Result<Vec<V>>{
        let mut list:Vec<_>=fs::read_dir(&self.base)?.flatten().filter_map(|f|{
            let key=f.file_name();let id=key.to_str()?;
            let dir=self.dir(id).ok()?;
            self.entry(id,&dir)
        }).collect();
        list.sort_by_key(|v|std::cmp::Reverse(v["time"].as_u64()));
        Ok(list)
    }
    pub fn load(&self,dir:&Path)->Result<V>{
        let mut result=json!({"versions":versions(dir)?});
        result["m"]=metadata(dir)?;
        result["edit"]=read(dir,"edit").unwrap_or_default();
        Ok(result)
    }
    pub fn change(&self,route:&str,data:&V)->Result<V>{
        let _guard=self.writes.lock().unwrap();
        let id=data["id"].as_str().context("Select a project first.")?;
        let dir=self.dir(id)?;
        let mut m=read(&dir,"meta").context("Could not read the project.")?;
        if route=="/restore"{
            let key=data["key"].as_str().filter(|k|valid_version(k)).context("Invalid version.")?;
            let e=read(&dir,key).context("Missing version.")?;
            edit::validate(duration(&m)?,&e)?;
            return Ok(json!({"edit":e}));
        }
        if matches!(route,"/save"|"/snapshot"){
            let e=&data["edit"];
            edit::validate(duration(&m)?,e)?;
            if route=="/snapshot"{
                let mut n=now();
                while dir.join(format!("v-{n}.json")).exists(){n+=1}
                save(&dir,&format!("v-{n}"),e)?;
                return Ok(json!({"versions":versions(&dir)?}));
            }
            save(&dir,"edit",e)?;
            self.index.lock().unwrap().remove(id);
            return Ok(json!({}))
        }
        let mut attrs=read(&dir,"project").unwrap_or_else(||json!({"created":fs::metadata(dir.join("meta.json")).and_then(|f|f.modified()).map(stamp).unwrap_or_else(|_|now())}));
        let new_name=name(data["name"].as_str().unwrap_or_default());
        match data["action"].as_str().unwrap_or("") {
            "delete"=>{
                ensure!(data["confirm"].as_str()==Some(id)&&m["id"]==id&&valid_id(id),"Confirm the selected project before deleting it.");
                recycle(&self.base,&dir,id)?;
                self.index.lock().unwrap().remove(id);
                return Ok(json!({"deleted":id}));
            }
            "rename"=>{
                ensure!(!new_name.is_empty(),"Enter a project name.");
                m["name"]=V::String(new_name);
                save(&dir,"meta",&m)?;
                attrs["renamed"]=now().into()
            }
            k @ ("star" | "archived")=>attrs[k]=(data["value"]==true).into(),
            "duplicate"=>{
                let out=self.fresh()?;
                let to=out.file_name().unwrap().to_str().unwrap();
                let make_copy=||->Result<V>{
                    for entry in fs::read_dir(&dir)?{
                        let f=entry?;
                        let fname=f.file_name();let n=fname.to_str().unwrap_or_default();
                        if !f.file_type()?.is_file(){continue}
                        if valid_media(n){fs::hard_link(f.path(),out.join(n))?;}
                        let plan=n.strip_prefix("speech-plan-").and_then(|s|s.strip_suffix(".json")).is_some_and(valid_id);
                        if plan||matches!(n,"track.json"|"edit.json"|"speech.json"|"faces.json"|"speech-last.json"|"speech-rms.json"){fs::copy(f.path(),out.join(n))?;}
                    }
                    ensure!(out.join("source.mp4").is_file(),"Original footage is missing.");
                    m["id"]=to.into();
                    m["name"]=if new_name.is_empty(){format!("{} copy",name(m["name"].as_str().unwrap_or("Video")).chars().take(91).collect::<String>())}else{new_name}.into();
                    save(&out,"project",&json!({"created":now(),"from":id}))?;
                    save(&out,"meta",&m)?;
                    self.entry(to,&out).context("Could not read the new project.")
                };
                let res=make_copy();
                if res.is_err(){discard_new(&self.base,&out);}
                return res.context("Could not duplicate this footage. The original project is safe.");
            }
            _=>bail!("Unknown project action.")
        }
        save(&dir,"project",&attrs)?;
        self.index.lock().unwrap().remove(id);
        self.entry(id,&dir).context("Could not read the updated project.")
    }
}
// Only used by the creator of a fresh UUID directory, before it has been published.
pub fn discard_new(base:&Path,dir:&Path){
    if dir.parent()!=Some(base)||dir.is_symlink()||!dir.file_name().and_then(|n|n.to_str()).is_some_and(valid_id){return}
    if let Ok(entries)=fs::read_dir(dir){
        for item in entries.flatten(){
            if item.file_type().is_ok_and(|t|t.is_file()){let _=fs::remove_file(item.path());}
        }
        let _=fs::remove_dir(dir);
    }
}


// Delete an exact, already confirmed project using the Windows shell's Recycle Bin.
// Never use a caller-supplied path, never retry with permanent filesystem removal.
fn recycle(base:&Path,dir:&Path,id:&str)->Result<()>{
    use std::os::windows::fs::MetadataExt;
    use windows::{core::HSTRING,Win32::{System::Com::*,UI::Shell::*}};
    ensure!(dir.parent()==Some(base)&&dir.file_name().and_then(|v|v.to_str())==Some(id)&&dir.is_dir(),"Invalid project path.");
    ensure!(fs::symlink_metadata(dir)?.file_attributes()&0x400==0&&dir.canonicalize()?==base.canonicalize()?.join(id),"Linked folders cannot be removed.");
    let path=HSTRING::from(dir.as_os_str());
    unsafe{
        CoInitializeEx(None,COINIT_APARTMENTTHREADED).ok()?;
        let result=(||->Result<()>{
            let shell:IFileOperation=CoCreateInstance(&FileOperation,None,CLSCTX_INPROC_SERVER)?;
            shell.SetOperationFlags(FOF_SILENT|FOF_NOCONFIRMATION|FOF_NOERRORUI|FOFX_RECYCLEONDELETE|FOF_ALLOWUNDO|FOFX_ADDUNDORECORD)?;
            let item:IShellItem=SHCreateItemFromParsingName(&path,None)?;
            shell.DeleteItem(&item,None)?;
            shell.PerformOperations()?;
            ensure!(!shell.GetAnyOperationsAborted()?.as_bool()&&!dir.exists(),"Windows could not move the project to the Recycle Bin.");
            Ok(())
        })();
        CoUninitialize();
        result.context("Couldn't move the project to the Recycle Bin. Close any apps using its files and retry.")?
    }
    Ok(())
}

