//! Private, loopback-only application origin. No file paths are accepted from the WebView.
use anyhow::{Context,Result,ensure,bail};
use base64::{Engine,engine::general_purpose::STANDARD};
use std::{fs::File,io::{Read,Write,Seek,SeekFrom},path::{Path,PathBuf},sync::{Arc,Mutex},thread};
use tiny_http::{Method,Request,Response,ResponseBox,Header,StatusCode,Server};
use serde_json::{Value as V,json};
use crate::{project::{self,Library},edit,ingest,jobs::{Jobs,hidden},worker::Worker};

fn hdr(k:&str,v:&str)->Header{
    Header::from_bytes(k.as_bytes(),v.as_bytes()).expect("Valid Vega response header")
}
fn header<'a>(req:&'a Request,key:&'static str)->Option<&'a str>{
    req.headers().iter().find(|h|h.field.equiv(key)).map(|h|h.value.as_str())
}
fn bytes(data:Vec<u8>,kind:&str,status:u16)->ResponseBox{
    Response::from_data(data).with_header(hdr("Content-Type",kind)).with_status_code(status).boxed()
}
fn json_response(value:&V,status:u16)->ResponseBox{
    bytes(serde_json::to_vec(value).unwrap_or_default(),"application/json; charset=utf-8",status)
}
fn text_response(status:u16)->ResponseBox{json_response(&json!({}),status)}
fn mimetype(file:&Path)->Option<&'static str>{
    Some(match file.extension()?.to_str()?{
        "mjs"=>"text/javascript; charset=utf-8","html"=>"text/html; charset=utf-8","css"=>"text/css; charset=utf-8",
        "jpg"=>"image/jpeg","png"=>"image/png","webp"=>"image/webp","svg"=>"image/svg+xml",
        "woff2"=>"font/woff2","mp4"=>"video/mp4","wav"=>"audio/wav",_=>return None})
}
fn range(s:&str,total:u64)->Option<(u64,u64)>{
    let (a,b)=s.strip_prefix("bytes=")?.split_once('-')?;
    if total==0{return None}
    if a.is_empty(){
        let len=b.parse::<u64>().ok()?;
        if len==0{return None}
        return Some((total.saturating_sub(len),total-1));
    }
    let start=a.parse::<u64>().ok()?;
    let end=if b.is_empty(){total-1}else{b.parse::<u64>().ok()?.min(total-1)};
    (start<=end).then_some((start,end))
}
fn file(req:&Request,path:&Path,is_private:bool)->Result<ResponseBox>{
    let Some(kind)=mimetype(path)else{return Ok(text_response(404))};
    if path.is_symlink(){return Ok(text_response(404))}
    let Ok(mut f)=File::open(path)else{return Ok(text_response(404))};
    let size=f.metadata()?.len();
    let mut headers=vec![hdr("Content-Type",kind),hdr("Accept-Ranges","bytes")];
    let (code,length)=if let Some(requested)=header(req,"Range"){
        let Some((start,end))=range(requested,size)else{
            return Ok(text_response(416).with_header(hdr("Content-Range",&format!("bytes */{size}"))))
        };
        f.seek(SeekFrom::Start(start))?;
        headers.push(hdr("Content-Range",&format!("bytes {start}-{end}/{size}")));
        (206,end-start+1)
    }else{(200,size)};
    if !is_private&&matches!(kind,"image/svg+xml"|"font/woff2"|"image/webp"|"image/png"|"audio/wav"){
        headers.push(hdr("Cache-Control","private, max-age=3600"));
    }else{headers.push(hdr("Cache-Control","no-store"))}
    Ok(Response::new(StatusCode(code),headers,f.take(length),Some(length as usize),None)
       .with_chunked_threshold(usize::MAX).boxed())
}
fn web_path(route:&str)->Option<PathBuf>{
    const FONTS:&str="node_modules/@fontsource";
    match route{
        "/"=>Some("web/index.html".into()),
        "/icons.svg"=>Some("node_modules/lucide-static/sprite.svg".into()),
        "/inter.woff2"=>Some(format!("{FONTS}-variable/inter/files/inter-latin-wght-normal.woff2").into()),
        "/inter-cyrillic.woff2"=>Some(format!("{FONTS}-variable/inter/files/inter-cyrillic-wght-normal.woff2").into()),
        "/sora.woff2"=>Some(format!("{FONTS}/sora/files/sora-latin-700-normal.woff2").into()),
        "/mont-latin.woff2"|"/mont-cyrillic.woff2"=>Some(format!("{FONTS}/montserrat/files/montserrat-{}-800-normal.woff2",&route[6..route.len()-6]).into()),
        "/pop-latin.woff2"|"/pop-cyrillic.woff2"=>Some(format!("{FONTS}/montserrat/files/montserrat-{}-900-normal.woff2",&route[5..route.len()-6]).into()),
        "/art/library.webp"|"/vega.png"|"/tide.svg"=>Some(format!("web{route}").into()),
        _=>{
            let key=route.strip_prefix('/')?;
            let only_name=|s:&str|!s.is_empty()&&s.bytes().all(|b|b.is_ascii_lowercase()||b==b'-');
            let code=key.strip_suffix(".mjs").or_else(||key.strip_suffix(".css")).is_some_and(only_name);
            let art=key.strip_prefix("art/slate-").and_then(|s|s.strip_suffix(".png")).and_then(|s|s.parse::<u32>().ok()).is_some_and(|n|n<16);
            let sound=key.strip_prefix("sound/").and_then(|s|s.strip_suffix(".wav")).and_then(edit::asset).is_some_and(|s|matches!(s,"sound"|"music"));
            (code||art||sound).then(||Path::new("web").join(key))
        }
    }
}
pub struct App{
    pub host:String,
    pub library:Library,
    pub tasks:Jobs,
    pub worker:Worker,
    recording:Mutex<Option<String>>,
}
impl App{
    pub fn new(port:u16,data:&Path)->Result<Arc<Self>>{
        Ok(Arc::new(Self{host:format!("127.0.0.1:{port}"),library:Library::new(data)?,tasks:Jobs::default(),worker:Worker::default(),recording:Mutex::default()}))
    }
    fn get(&self,req:&Request,path:&str)->Result<ResponseBox>{
        if let Some(p)=web_path(path){return file(req,&p,false)}
        if let Some((id,key))=path.strip_prefix("/file/").and_then(|p|p.split_once('/')){
            if project::valid_media(key){
                if let Ok(dir)=self.library.dir(id){return file(req,&dir.join(key),true)}
            }
        }
        if let Some(key)=path.strip_prefix("/preview/").filter(|k|k.len()==13&&k.bytes().all(|b|b.is_ascii_digit())){
            return file(req,&self.library.exports.join(key).join("preview.png"),true)
        }
        if let Some(key)=path.strip_prefix("/speech-preview/").filter(|k|project::valid_id(k)){
            return file(req,&self.library.exports.join(format!("Speech-{key}")).join("out").join("preview.mp4"),true)
        }
        if let Some(key)=path.strip_prefix("/stock-thumb/").filter(|k|project::valid_id(k)){
            if let Ok(result)=self.worker.request("/thumbnail",&json!({"key":key})){
                let mime=result["type"].as_str().unwrap_or("").split(';').next().unwrap_or("").trim();
                if matches!(mime,"image/jpeg"|"image/png"|"image/webp"){
                    let content=STANDARD.decode(result["image"].as_str().unwrap_or(""))?;
                    return Ok(bytes(content,mime,200).with_header(hdr("Cache-Control","private, max-age=3600")))
                }
            }
        }
        Ok(text_response(404))
    }
    fn upload(self:&Arc<Self>,req:&mut Request,query:&str)->Result<V>{
        let size=req.body_length().context("Missing video size.")?;
        let name=url::form_urlencoded::parse(query.as_bytes()).find(|(k,_)|k=="name").map(|(_,v)|project::name(&v)).filter(|s|!s.is_empty()).unwrap_or_else(||"Video".to_owned());
        let temp=self.library.fresh()?;
        let result=ingest::transfer(&temp,req.as_reader(),size).and_then(|_|{
            let dir=temp.clone();let base=self.library.base.clone();
            self.tasks.start("Preparing video",move|job|{
                let result=ingest::prepare(&dir,&name,true,job);
                if result.is_err()&&!dir.join("meta.json").exists(){project::discard_new(&base,&dir)}
                result
            })
        });
        if result.is_err(){project::discard_new(&self.library.base,&temp)}
        result
    }
    fn layer_upload(self:&Arc<Self>,req:&mut Request,query:&str,video:bool)->Result<V>{
        let params=url::form_urlencoded::parse(query.as_bytes()).collect::<std::collections::HashMap<_,_>>();
        let id=params.get("id").context("Open a project before adding media.")?;
        let dir=self.library.dir(id)?;
        ensure!(dir.join("meta.json").is_file(),"Project not found.");
        let size=req.body_length().context("Missing media size.")?;
        ensure!((1..=2_147_483_648).contains(&size),"Choose a file up to 2 GB.");
        ensure!(ingest::free(&dir)? > size as u64+250_000_000,"Not enough space to import media.");
        let name=params.get("name").map(|s|project::name(s)).unwrap_or_else(||"Track".into());
        let key=project::uid();
        let kind=if video {"overlay"}else{"audio"};
        let file=dir.join(format!("{kind}-{key}.upload"));
        let mut w=File::create_new(&file)?;
        let written=std::io::copy(&mut req.as_reader().take(size as u64),&mut w);
        drop(w);
        let result=written.map_err(anyhow::Error::from).and_then(|n|{
            ensure!(n==size as u64,"Incomplete media upload.");
            self.worker.request(if video {"/decode-overlay"}else{"/decode-audio"},&json!({"id":id,"key":key,"name":name}))
        });
        if result.is_err(){let _=std::fs::remove_file(&file);}
        result
    }
    fn action(self:&Arc<Self>,route:&str,data:V)->Result<V>{
        let key=data["job"].as_str().unwrap_or("");
        match route{
            "/blank"=>{
                let seconds=data["duration"].as_u64().filter(|n|(1..=600).contains(n)).context("Choose a duration between 1 and 600 seconds.")?;
                let (w,h)=match data["shape"].as_str(){Some("portrait")=>(720,1280),Some("square")=>(720,720),_=>(1280,720)};
                let title=project::name(data["name"].as_str().unwrap_or("Untitled"));
                let library=self.library.base.clone();
                self.tasks.start("Creating an empty timeline",move|job|{
                    let dir=library.join(project::uid());
                    std::fs::create_dir(&dir)?;
                    let outcome=ingest::blank(&dir,&title,seconds,w,h,job);
                    if outcome.is_err()&&!dir.join("meta.json").exists(){project::discard_new(&library,&dir)}
                    outcome
                })
            }
            "/ping"=>Ok(json!({"name":"Vega","version":env!("CARGO_PKG_VERSION"),"engine":"rust"})),
            "/list"=>Ok(json!({"list":self.library.list()?,"atlas":true,"recording":*self.recording.lock().unwrap(),"engine":"rust"})),
            "/project"|"/save"|"/snapshot"|"/restore"=>self.library.change(route,&data),
            "/load"=>self.library.load(&self.library.dir(data["id"].as_str().unwrap_or(""))?),
            "/cancel"|"/status" if key.starts_with("r-")=>Ok(self.tasks.status(key,route=="/cancel")),
            "/script-save"=>{
                let script=data["text"].as_str().filter(|s|s.chars().count()<=500000).context("Script must be under 500,000 characters.")?;
                let path=self.library.exports.join(format!("Vega-script-{}.txt",project::now()));
                File::create_new(&path)?.write_all(script.as_bytes())?;
                Ok(json!({"file":path}))
            }
            "/export-folder"=>crate::destination::settings(&self.library,&data),
            "/folder"=>{
                let dir=if data["mp4"]==true{crate::destination::checked(&self.library)?}else{self.library.exports.clone()};
                hidden("explorer.exe").arg(dir).spawn()?; Ok(json!({}))
            }
            "/export"=>{
                let mut body=data;
                body["destination"]=json!(crate::destination::checked(&self.library)?);
                self.worker.request(route,&body)
            }
            "/record"=>{
                let mut active=self.recording.lock().unwrap();
                ensure!(active.is_none(),"Recording already in progress.");
                let result=self.worker.request(route,&data)?;
                *active=result["job"].as_str().map(str::to_owned);
                Ok(result)
            }
            "/status"|"/cancel"=>{
                let result=self.worker.request(route,&data)?;
                if result["done"]==true{
                    let mut active=self.recording.lock().unwrap();
                    if active.as_deref()==Some(key){*active=None}
                }
                Ok(result)
            }
            "/sources"|"/area"|"/pause"|"/resume"|"/stop"|"/asset-save"|"/stock-search"|"/stock-page"|"/stock-add"|"/source-add"|
            "/overlay-path"|"/speech-edit"|"/photos"|"/chat"|"/connection"|"/models"|"/ideas"|"/review-chart"|"/review"|"/critique"|"/youtube"|"/blender-open"|"/analyze"|"/sidecar"|"/codex"|"/blender"=>self.worker.request(route,&data),
            _=>bail!("Unknown Vega action.")
        }
    }
    fn request(self:&Arc<Self>,req:&mut Request)->Result<ResponseBox>{
        if header(req,"Host")!=Some(&self.host)||header(req,"Origin").is_some_and(|v|v!=format!("http://{}",self.host))||
           header(req,"Sec-Fetch-Site")==Some("cross-site"){return Ok(text_response(403))}
        let url=req.url().to_owned();let (route,query)=url.split_once('?').unwrap_or((&url,""));
        if matches!(req.method(),Method::Get|Method::Head){return self.get(req,route)}
        if req.method()!=&Method::Post||header(req,"X-Vega")!=Some("1"){return Ok(text_response(403))}
        let v=if route=="/upload"{self.upload(req,query)?}else if matches!(route,"/audio-upload"|"/overlay-upload"){self.layer_upload(req,query,route=="/overlay-upload")?}else{
            const MAX:usize=8_000_000;
            ensure!(req.body_length().unwrap_or_default()<=MAX,"Request too large.");
            let mut buf=vec![];req.as_reader().take(MAX as u64+1).read_to_end(&mut buf)?;
            ensure!(buf.len()<=MAX,"Request too large.");
            let data=if buf.is_empty(){json!({})}else{serde_json::from_slice(&buf)?};
            ensure!(data.is_object(),"Invalid Vega request.");
            self.action(route,data)?
        };
        Ok(json_response(&v,200).with_header(hdr("Cache-Control","no-store")))
    }
    pub fn serve(self:&Arc<Self>)->Result<Arc<Server>>{
        let api=Arc::new(Server::http(&self.host).map_err(|e|anyhow::anyhow!("Could not open the local Vega service. {e}"))?);
        for _ in 0..12{
            let app=self.clone();let service=api.clone();
            thread::spawn(move||{
                while let Ok(mut req)=service.recv(){
                    let response=app.request(&mut req).unwrap_or_else(|e|json_response(&json!({"error":format!("{e:#}")}),400));
                    let _=req.respond(response
                        .with_header(hdr("X-Content-Type-Options","nosniff"))
                        .with_header(hdr("Content-Security-Policy","default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"))
                        .with_header(hdr("Referrer-Policy","no-referrer")));
                }
            });
        }
        Ok(api)
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn seek(){
        assert_eq!(range("bytes=0-",100),Some((0,99)));
        assert_eq!(range("bytes=76-100",100),Some((76,99)));
        assert_eq!(range("bytes=-30",100),Some((70,99)));
        for value in ["bytes=90-20","bytes=100-","bytes=-0","bytes=0-1,3-9"]{assert_eq!(range(value,100),None)}
    }
    #[test]fn routes(){
        for value in ["/../app.mjs","//server.mjs","/..%2fserver.mjs","/sound/../server.wav","/file/x/meta.json","/.env","/assets.mjs/other"]{assert!(web_path(value).is_none())}
        assert!(web_path("/assets.mjs").is_some());
        assert!(web_path("/sound/mouse.wav").is_some());
    }
}

