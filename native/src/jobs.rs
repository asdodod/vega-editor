//! Background operations, with cancellation and real progress independent of the GUI thread.
use std::{collections::HashMap, io::{BufReader,Read},os::windows::process::CommandExt,process::{Command,ChildStdout,Stdio},sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}},thread,time::{Duration,Instant}};
use anyhow::{Result,Context,ensure,bail};
use serde_json::{Value as V,json};
use crate::project::uid;
const CREATE_NO_WINDOW:u32=0x08000000;
pub fn hidden(exe:impl AsRef<std::ffi::OsStr>)->Command{
    let mut cmd=Command::new(exe);
    cmd.creation_flags(CREATE_NO_WINDOW).stdin(Stdio::null());
    cmd
}
pub struct Task{
    state:Mutex<V>,
    pub cancelled:AtomicBool,
    complete:Mutex<Option<Instant>>
}
impl Task{
    pub fn new(title:&str)->Self{
        Self{state:Mutex::new(json!({"title":title,"progress":0,"cancellable":true})),cancelled:AtomicBool::new(false),complete:Mutex::new(None)}
    }
    pub fn check(&self)->Result<()>{
        ensure!(!self.cancelled.load(Ordering::Relaxed),"Task cancelled. Your original file is safe.");
        Ok(())
    }
    pub fn update(&self,title:&str,p:f64,detail:&str){
        let mut s=self.state.lock().unwrap();
        s["title"]=title.into();s["progress"]=p.clamp(0.,1.).into();s["detail"]=detail.into();
    }
    pub fn patch(&self,fields:V){
        if let V::Object(v)=fields{self.state.lock().unwrap().as_object_mut().unwrap().extend(v);}
    }
    fn finish(&self,result:Result<V>){
        let mut s=self.state.lock().unwrap();
        match result{
            Ok(output)=>{s["value"]=output;s["progress"]=1.into()},
            Err(e)=>s["error"]=format!("{e:#}").into()
        }
        s["done"]=true.into();s["cancellable"]=false.into();
        *self.complete.lock().unwrap()=Some(Instant::now());
    }
    fn expired(&self)->bool{self.complete.lock().unwrap().is_some_and(|t|t.elapsed()>Duration::from_secs(120))}
    // stdout is drained independently of cancellation, including while FFmpeg is seeking.
    pub fn run<T>(&self,cmd:&mut Command,parse:impl FnOnce(BufReader<ChildStdout>)->Result<T>+Send)->Result<T>where T:Send{
        self.check()?;
        let mut child=cmd.stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().with_context(||format!("Could not start {}",cmd.get_program().to_string_lossy()))?;
        let out=child.stdout.take().unwrap();
        let mut err=child.stderr.take().unwrap();
        thread::scope(|scope|->Result<T>{
            let errors=scope.spawn(move||{
                let mut keep=Vec::new();
                let mut buf=[0;8192];
                while let Ok(n)=err.read(&mut buf){
                    if n==0{break}
                    if keep.len()+n>16384{let l=keep.len();keep.drain(..l.min(n));}
                    keep.extend_from_slice(&buf[..n]);
                }
                let msg=String::from_utf8_lossy(&keep);
                msg.trim().chars().rev().take(600).collect::<Vec<_>>().into_iter().rev().collect::<String>()
            });
            let output=scope.spawn(||parse(BufReader::with_capacity(256*1024,out)));
            let status=loop{
                if self.cancelled.load(Ordering::Relaxed){let _=child.kill();break child.wait()?}
                if let Some(done)=child.try_wait()?{break done}
                thread::sleep(Duration::from_millis(20));
            };
            let message=errors.join().unwrap_or_default();
            self.check()?;
            let value=output.join().map_err(|_|anyhow::anyhow!("Media analysis interrupted."))?;
            if !status.success(){bail!("{} failed. {}",cmd.get_program().to_string_lossy(),message)}
            value
        })
    }
    pub fn read_json(&self,cmd:&mut Command)->Result<V>{
        self.run(cmd,|mut r|{let mut bytes=vec![];r.read_to_end(&mut bytes)?;
            Ok(serde_json::from_slice(bytes.strip_prefix(&[239,187,191]).unwrap_or(&bytes))?)})
    }
}
#[derive(Default)]
pub struct Jobs(Mutex<HashMap<String,Arc<Task>>>);
impl Jobs{
    pub fn start(&self,title:&str,work:impl FnOnce(&Task)->Result<V>+Send+'static)->Result<V>{
        let key=format!("r-{}",uid());
        let job=Arc::new(Task::new(title));
        {
            let mut map=self.0.lock().unwrap();
            map.retain(|_,s|!s.expired());
            ensure!(map.values().filter(|j|j.complete.lock().unwrap().is_none()).count()<8,"Please wait for another task to finish.");
            map.insert(key.clone(),job.clone());
        }
        thread::spawn(move||{
            let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||work(&job)))
                .unwrap_or_else(|_|Err(anyhow::anyhow!("The task stopped unexpectedly.")));
            job.finish(result)
        });
        Ok(json!({"job":key}))
    }
    pub fn status(&self,key:&str,cancel:bool)->V{
        let mut map=self.0.lock().unwrap();
        let Some(job)=map.get(key).cloned()else{return json!({"error":"Task not found.","done":true})};
        let s=job.state.lock().unwrap();
        if cancel{
            if s["cancellable"]==true{job.cancelled.store(true,Ordering::Relaxed)}
            return json!({})
        }
        if s["done"]==true{map.remove(key);}
        s.clone()
    }
    pub fn shutdown(&self){
        for job in self.0.lock().unwrap().values(){if job.state.lock().unwrap()["cancellable"]==true{job.cancelled.store(true,Ordering::Relaxed)}}
    }
    pub fn active(&self)->bool{self.0.lock().unwrap().values().any(|t|t.complete.lock().unwrap().is_none())}
}

