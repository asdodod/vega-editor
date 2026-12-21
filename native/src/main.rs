#![cfg_attr(not(debug_assertions),windows_subsystem="windows")]
mod edit;
mod destination;
mod ingest;
mod jobs;
mod project;
mod server;
mod window;
mod worker;
use anyhow::{Context,Result,ensure};
use std::{env,fs,io::Write,path::PathBuf,thread,time::Duration};
use windows_sys::{core::w,Win32::UI::WindowsAndMessaging::{MessageBoxW,MB_OK,MB_ICONERROR}};

fn run(args:&[String])->Result<()>{
    let exe=env::current_exe()?;
    let mut root=exe.parent().context("Missing Vega directory.")?;
    if !root.join("web/index.html").is_file()&&root.ends_with("native"){root=root.parent().unwrap();}
    ensure!(root.join("web/index.html").is_file(),"Keep Vega.exe and the web directory together.");
    env::set_current_dir(root)?;
    // Configure child programs before the server or WebView starts any threads.
    let runtime=root.join("runtime");
    if runtime.join("node.exe").is_file(){
        let old=env::var_os("PATH").unwrap_or_default();
        let paths=std::iter::once(runtime.clone()).chain(std::iter::once(runtime.join("dotnet"))).chain(env::split_paths(&old));
        unsafe {
            env::set_var("PATH",env::join_paths(paths)?);
            if runtime.join("dotnet/dotnet.exe").is_file(){
                env::set_var("DOTNET_ROOT_X64",runtime.join("dotnet"));
                env::set_var("DOTNET_ROOT",runtime.join("dotnet"));
            }
            if runtime.join("python/python.exe").is_file()&&env::var_os("VEGA_PYTHON").is_none(){
                env::set_var("VEGA_PYTHON",runtime.join("python/python.exe"));
            }
        }
    }
    let standard=env::var_os("VEGA_DATA").is_none();
    if standard&&exe.file_name().is_some_and(|s|s=="Vega Editor.exe"){
        let profile=PathBuf::from(env::var_os("LOCALAPPDATA").context("Missing Windows profile folder.")?);
        unsafe{env::set_var("VEGA_DATA",profile.join("Vega Editor"));}
    }
    if args.iter().any(|s|s=="--choose-export-folder"){
        let data=env::var_os("VEGA_DATA").map_or_else(||root.to_path_buf(),|s|root.join(s));
        destination::settings(&project::Library::new(&data)?,&serde_json::json!({"mode":"choose"}))?;
        return Ok(())
    }
    let test=args.iter().any(|v|v=="--window-test");
    let serve=args.iter().any(|v|v=="--serve");
    if test{return window::run("http://127.0.0.1:48662/",root.join("tools/check/rust-window"),true)}
    let port=env::var("VEGA_PORT").ok().and_then(|v|v.parse().ok()).unwrap_or(48631u16);
    let standard=port==48631&&standard;
    if !serve&&standard&&window::activate(){return Ok(())}
    let data=env::var_os("VEGA_DATA").map_or_else(||root.to_path_buf(),|s|root.join(s));
    let app=server::App::new(port,&data)?;
    let _server=app.serve()?;
    let origin=format!("http://{}/",app.host);
    let result=if serve{
        println!("Vega {origin}");
        let _=std::io::stdout().flush();
        loop{thread::park()}
    }else{
        let storage=if standard{PathBuf::from(env::var_os("LOCALAPPDATA").context("Missing Windows profile folder.")?).join("Vega/WebView2")}else{data.join("WebView2")};
        window::run(&origin,storage,false)
    };
    app.tasks.shutdown();
    while app.tasks.active(){thread::sleep(Duration::from_millis(25))}
    app.worker.shutdown();
    result
}
fn main(){
    let args:Vec<_>=env::args().collect();
    if let Err(error)=run(&args){
        let message=format!("{error:#}");
        if args.iter().any(|a|a=="--window-test"){
            let _=fs::write("tools/check/rust-failure.txt",&message);
        }else if !args.iter().any(|a|a=="--serve"){
            let wide:Vec<u16>=message.encode_utf16().chain(Some(0)).collect();
            unsafe{MessageBoxW(std::ptr::null_mut(),wide.as_ptr(),w!("Vega"),MB_OK|MB_ICONERROR);}
        }
        eprintln!("{message}");
        std::process::exit(1)
    }
}
