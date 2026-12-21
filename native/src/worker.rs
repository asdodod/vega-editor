//! Private request/response channel for optional integrations and shared video compositing.
//! No TCP listener, child console, or Node startup cost when opening the library.
use std::{collections::HashMap,io::{BufRead,BufReader,Write},process::{Child,ChildStdin,Stdio},sync::{Arc,Mutex,mpsc},thread,time::Duration};
use anyhow::{Context,Result,bail};
use serde_json::{json,Value as V};
use crate::jobs::hidden;
type Replies=Arc<Mutex<HashMap<u64,mpsc::Sender<V>>>>;
struct ChildProcess{
    process:Child,
    input:ChildStdin,
    pending:Replies,
    seq:u64,
}
impl ChildProcess{
    fn open()->Result<Self>{
        let mut process=hidden("node.exe").args(["server.mjs","--worker"]).env("VEGA_DESKTOP_BIN",std::env::current_exe()?)
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn()
            .context("The optional editing tools require Node.js. Check that it is installed.")?;
        let input=process.stdin.take().unwrap();
        let output=process.stdout.take().unwrap();
        let pending=Replies::default();let reader=pending.clone();
        thread::spawn(move||{
            for text in BufReader::new(output).lines().map_while(std::result::Result::ok){
                if let Ok(result)=serde_json::from_str::<V>(&text){
                    if let Some(k)=result["seq"].as_u64(){
                        if let Some(sender)=reader.lock().unwrap().remove(&k){let _=sender.send(result);}
                    }
                }
            }
            reader.lock().unwrap().clear();
        });
        Ok(Self{process,input,pending,seq:0})
    }
    fn send(&mut self,route:&str,data:&V)->Result<(u64,mpsc::Receiver<V>,Replies)>{
        self.seq+=1;
        let key=self.seq;
        let (tx,rx)=mpsc::channel();
        let mut bytes=serde_json::to_vec(&json!({"seq":key,"route":route,"body":data}))?;
        bytes.push(b'\n');
        self.pending.lock().unwrap().insert(key,tx);
        if let Err(e)=self.input.write_all(&bytes){self.pending.lock().unwrap().remove(&key);return Err(e.into())}
        Ok((key,rx,self.pending.clone()))
    }
}
#[derive(Default)]
pub struct Worker(Mutex<Option<ChildProcess>>);
impl Worker{
    pub fn request(&self,route:&str,data:&V)->Result<V>{
        let (key,recv,pending)={
            let mut slot=self.0.lock().unwrap();
            if slot.as_mut().is_none_or(|p|p.process.try_wait().ok().flatten().is_some()){
                *slot=Some(ChildProcess::open()?);
            }
            slot.as_mut().unwrap().send(route,data)?
        };
        let mut message=match recv.recv_timeout(Duration::from_secs(200)){
            Ok(msg)=>msg,Err(e)=>{pending.lock().unwrap().remove(&key);bail!("The editing service stopped responding. {e}")}
        };
        let value=message["value"].take();
        if message["status"].as_u64().unwrap_or_default()>=400{bail!("{}",value["error"].as_str().unwrap_or("That action is unavailable."))}
        Ok(value)
    }
    pub fn shutdown(&self){
        if let Some(mut p)=self.0.lock().unwrap().take(){
            let _=p.input.write_all(b"{\"route\":\"/quit\"}\n");
            drop(p.input);
            for _ in 0..40{
                if p.process.try_wait().ok().flatten().is_some(){return}
                thread::sleep(Duration::from_millis(25));
            }
            // The worker finishes any pending encoder after its input pipe closes.
        }
    }
}

