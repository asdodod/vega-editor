//! Import without decoding the same source once for each analysis stream.
//! The visuals are split in FFmpeg. Rust consumes only small frames and mono PCM.
use std::{fs::{self,File},io::{self,Read,BufRead,BufReader,Write},os::windows::ffi::OsStrExt,path::Path,process::Command,time::Instant};
use anyhow::{Result,Context,ensure,bail};
use image::{codecs::jpeg::JpegEncoder,imageops::FilterType};
use serde_json::{Value as V,json};
use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
use crate::{jobs::{Task,hidden},project};

pub fn free(dir:&Path)->Result<u64>{
    let path:Vec<u16>=dir.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut bytes=0;
    if unsafe{GetDiskFreeSpaceExW(path.as_ptr(),&mut bytes,std::ptr::null_mut(),std::ptr::null_mut())}==0{return Err(io::Error::last_os_error().into())}
    Ok(bytes)
}
pub fn ffmpeg(dir:&Path)->Command{
    let mut cmd=hidden("ffmpeg.exe");
    cmd.current_dir(dir).args(["-hide_banner","-loglevel","error","-nostdin","-y","-protocol_whitelist","file,pipe"]);
    cmd
}
fn number(v:&V)->Option<f64>{v.as_f64().or_else(||v.as_str()?.parse().ok()).filter(|x|x.is_finite())}
struct Info{meta:V,container:bool}
fn probe(dir:&Path,file:&str,job:&Task)->Result<Info>{
    let info=job.read_json(hidden("ffprobe.exe").current_dir(dir).args(["-v","error","-protocol_whitelist","file,pipe","-show_streams","-show_format","-of","json",file])).context("Vega couldn't open this video. Try an MP4 or MOV file.")?;
    let streams=info["streams"].as_array().context("No media streams.")?;
    let video=streams.iter().find(|s|s["codec_type"]=="video"&&s["disposition"]["attached_pic"]!=1).context("This file has no video track.")?;
    let audio=streams.iter().find(|s|s["codec_type"]=="audio");
    let w=video["width"].as_u64().unwrap_or_default();
    let h=video["height"].as_u64().unwrap_or_default();
    let duration=number(&video["duration"]).filter(|d|*d>0.).or_else(||number(&info["format"]["duration"])).context("Could not read the video length.")?;
    ensure!(duration>=0.02&&w>=2&&h>=2&&w.saturating_mul(h)<=34000000,"This video is too short or the resolution is unsupported.");
    let fps=video["avg_frame_rate"].as_str().and_then(|s|s.split_once('/')).and_then(|(a,b)|Some(a.parse::<f64>().ok()?/b.parse::<f64>().ok()?)).filter(|n|n.is_finite()&&*n>=1.).unwrap_or(30.).round() as u64;
    let compatible=video["codec_name"]=="h264"&&video["pix_fmt"]=="yuv420p"&&audio.is_none_or(|s|s["codec_name"]=="aac")&&
        !video["side_data_list"].as_array().is_some_and(|a|a.iter().any(|k|number(&k["rotation"]).unwrap_or_default()!=0.));
    let container=info["format"]["format_name"].as_str().is_some_and(|s|s.split(',').any(|f|f=="mp4"))&&streams.len()==if audio.is_some(){2}else{1}&&info["format"]["tags"]["major_brand"]!="qt  ";
    Ok(Info{meta:json!({"w":w,"h":h,"fps":fps,"duration":duration,"sound":audio.is_some(),"compatible":compatible}),container})
}
pub fn clock(t:f64)->String{let s=t.max(0.) as u64;format!("{:02}:{:02}",s/60,s%60)}
fn standardize(dir:&Path,info:Info,job:&Task)->Result<(V,f64)>{
    let copy=info.meta["compatible"]==true;
    let duration=project::duration(&info.meta)?;
    if copy&&info.container{
        fs::rename(dir.join("input"),dir.join("source.mp4"))?;
        return Ok((info.meta,0.01))
    }
    let needed=dir.join("input").metadata()?.len()+160_000_000;
    ensure!(free(dir)?>needed,"This file needs extra space to convert for playback.");
    let weight=if copy{0.12}else{0.70};
    let title=if copy{"Preparing video"}else{"Converting for smooth playback"};
    job.update(title,0.01,"Keeping the original file intact.");
    let mut cmd=ffmpeg(dir);
    cmd.args(["-progress","pipe:1","-nostats","-i","input","-map","0:V:0","-map","0:a:0?"]);
    if copy{cmd.args(["-c","copy"]);}else{
        cmd.args(["-vf","scale=trunc(iw/2)*2:trunc(ih/2)*2","-pix_fmt","yuv420p","-c:v","libx264","-threads","6","-preset","veryfast","-crf","18","-c:a","aac","-b:a","192k"]);
    }
    cmd.args(["-movflags","faststart","source.mp4"]);
    job.run(&mut cmd,|out|{
        for line in out.lines().map_while(Result::ok){
            if let Some(t)=line.strip_prefix("out_time_us=").and_then(|v|v.parse::<f64>().ok()){
                let s=t/1e6;
                job.update(title,0.01+(weight-0.01)*(s/duration).clamp(0.,1.),&format!("{} of {}",clock(s),clock(duration)));
            }
        }
        Ok(())
    })?;
    let ready=probe(dir,"source.mp4",job)?;
    fs::remove_file(dir.join("input"))?;
    Ok((ready.meta,weight))
}
const TITLE:&str="Analyzing motion and audio";
const SAMPLES:usize=64*36;
fn scan(dir:&Path,meta:&V,offset:f64,job:&Task,hardware:bool)->Result<Vec<f64>>{
    let duration=project::duration(meta)?;
    let mut ff=ffmpeg(dir);
    if hardware{ff.args(["-hwaccel","d3d11va"]);}
    let graph=format!("[0:v:0]split=2[s][f];[s]fps=2:start_time=0:round=up,scale=64:36:flags=area,format=gray[small];[f]fps={:.12}:start_time=0:round=up,scale=448:252:flags=bicubic:force_original_aspect_ratio=decrease,pad=448:252:(ow-iw)/2:(oh-ih)/2,setsar=1,tile=18x1[cards]",18./duration);
    ff.args(["-threads","6","-i","source.mp4","-filter_complex_threads","3","-filter_complex",&graph,"-map","[small]","-an","-threads:v","1","-pix_fmt","gray","-f","rawvideo","pipe:1","-map","[cards]","-frames:v","1","-q:v","3","-threads:v","1","cards.jpg"]);
    if meta["sound"]==true{ff.args(["-map","0:a:0","-vn","-ac","1","-ar","4000","-f","s16le","probe.pcm"]);}
    let mut last_report=Instant::now();
    job.run(&mut ff,|mut out|{
        let mut motion=Vec::with_capacity((duration*2.).min(500000.)as usize+1);
        let mut frame=[0u8;SAMPLES];let mut prior=frame;
        loop{
            match out.read_exact(&mut frame){
                Ok(())=>{},
                Err(e) if e.kind()==io::ErrorKind::UnexpectedEof=>break,
                Err(e)=>return Err(e.into())
            }
            let sum:u32=if motion.is_empty(){0}else{frame.iter().zip(&prior).map(|(&a,&b)|a.abs_diff(b)as u32).sum()};
            motion.push(sum as f64/(255.*SAMPLES as f64));
            std::mem::swap(&mut prior,&mut frame);
            if last_report.elapsed().as_millis()>165||motion.len()==1{
                let t=(motion.len()as f64*0.5).min(duration);
                job.update(TITLE,offset+(0.97-offset)*t/duration,&format!("{} of {} · Finding scene changes",clock(t),clock(duration)));
                last_report=Instant::now();
            }
        }
        ensure!(!motion.is_empty(),"No frames could be decoded.");
        Ok(motion)
    })
}
fn audio_levels(dir:&Path)->Result<Vec<f64>>{
    let mut pcm=BufReader::with_capacity(65536,File::open(dir.join("probe.pcm"))?);
    let mut bytes=[0u8;2000];let mut levels=vec![];
    loop{
        match pcm.read_exact(&mut bytes){
            Ok(())=>{},
            Err(e)if e.kind()==io::ErrorKind::UnexpectedEof=>break,
            Err(e)=>return Err(e.into())
        }
        let power=bytes.chunks_exact(2).map(|v|{let x=i16::from_le_bytes([v[0],v[1]])as f64/32768.;x*x}).sum::<f64>();
        levels.push((power/1000.).sqrt());
    }
    Ok(levels)
}
pub fn prepare(dir:&Path,name:&str,raw:bool,job:&Task)->Result<V>{
    job.update("Reading your recording",0.005,"Checking the video and audio tracks…");
    let (mut meta,offset)=if raw{standardize(dir,probe(dir,"input",job)?,job)?}else{(probe(dir,"source.mp4",job)?.meta,0.02)};
    job.check()?;
    job.update(TITLE,offset,"Preparing the timeline…");
    let hardware=std::env::var("VEGA_DECODE").is_ok_and(|s|s=="d3d11va");
    let motion=match scan(dir,&meta,offset,job,hardware){
        Ok(v)=>v,
        Err(_)if hardware=>{job.check()?;scan(dir,&meta,offset,job,false)?},
        Err(e)=>return Err(e),
    };
    job.check()?;
    job.update("Building the timeline",0.98,"Finishing previews…");
    let audio=if meta["sound"]==true{let v=audio_levels(dir)?;fs::remove_file(dir.join("probe.pcm"))?;v}else{vec![]};
    let cards=image::open(dir.join("cards.jpg")).context("No preview frames were generated.")?;
    let thumb=cards.resize_exact(2880,90,FilterType::Triangle);
    JpegEncoder::new_with_quality(File::create(dir.join("thumb.jpg"))?,89).encode_image(&thumb)?;
    let mut track=project::read(dir,"track").unwrap_or_else(||json!({}));
    let events=track["track"].take();
    meta["id"]=dir.file_name().unwrap().to_string_lossy().into_owned().into();
    meta["name"]=name.to_string().into();
    meta["hasCards"]=true.into();
    meta["motion"]=motion.into();
    meta["audio"]=audio.into();
    meta["marks"]=if track["marks"].is_array(){track["marks"].take()}else{json!([])};
    meta["clicks"]=V::Array(events.as_array().into_iter().flatten().filter(|t|(t[3]==1||t[3]==true)&&(t[4]==1||t[4]==true)).cloned().collect());
    meta["track"]=if events.is_array(){events}else{json!([])};
    job.check()?;
    job.patch(json!({"cancellable":false}));
    project::save(dir,"meta",&meta)?;
    Ok(meta)
}
pub fn transfer(dir:&Path,stream:&mut dyn Read,expected:usize)->Result<()>{
    ensure!(expected>0,"Choose a non-empty video.");
    ensure!(free(dir)?>(expected as u64).saturating_add(250_000_000),"Not enough free space to import this file.");
    let mut f=File::create_new(dir.join("input"))?;
    let mut block=vec![0;1024*1024];let mut left=expected;
    while left!=0{
        let len=block.len().min(left);let n=stream.read(&mut block[..len])?;
        if n==0{bail!("Upload interrupted. The original file is safe.")}
        f.write_all(&block[..n])?;
        left-=n;
    }
    Ok(())
}

pub fn blank(dir:&Path,title:&str,d:u64,w:u32,h:u32,job:&Task)->Result<V>{
    let id=dir.file_name().unwrap().to_string_lossy();
    let label=if title.is_empty(){"Untitled"}else{title};
    let mut command=ffmpeg(dir);
    let src=format!("color=c=0x17181b:size={w}x{h}:rate=30:duration={d}");
    command.args(["-f","lavfi","-i",&src,"-an","-c:v","libx264","-threads","4","-crf","21","-preset","ultrafast","-pix_fmt","yuv420p","-g","30","-movflags","faststart","-progress","pipe:1","source.mp4"]);
    job.run(&mut command,|r|{
        for line in r.lines().map_while(Result::ok){
            if let Some(v)=line.strip_prefix("out_time_us=").and_then(|s|s.parse::<f64>().ok()){
                job.update("Creating an empty timeline",v/(1e6*d as f64),"Preparing a blank canvas…");
            }
        }
        Ok(())
    })?;
    let thumb=image::RgbImage::from_pixel(2880,90,image::Rgb([23u8,24,27]));
    thumb.save(dir.join("thumb.jpg"))?;
    let meta=json!({"name":label,"id":id,"w":w,"h":h,"fps":30,"duration":d,"sound":false,"blank":true,
       "compatible":true,"hasCards":false,"motion":vec![0;d as usize*2],"audio":[],"track":[],"marks":[],"clicks":[]});
    job.check()?;
    project::save(dir,"meta",&meta)?;
    Ok(meta)
}

