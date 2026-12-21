//! Only the native folder dialog can set a custom MP4 destination.
use std::path::{Path,PathBuf};
use anyhow::{Context,Result,ensure};
use serde_json::{Value as V,json};
use crate::project::{self,Library};

fn choose(start:&Path)->Result<Option<PathBuf>>{
    use windows::{core::HSTRING,Win32::{Foundation::*,System::Com::*,UI::Shell::*}};
    unsafe {
        CoInitializeEx(None,COINIT_APARTMENTTHREADED).ok()?;
        let result=(||->Result<Option<PathBuf>>{
            let picker:IFileOpenDialog=CoCreateInstance(&FileOpenDialog,None,CLSCTX_INPROC_SERVER)?;
            picker.SetOptions(picker.GetOptions()?|FOS_PICKFOLDERS|FOS_FORCEFILESYSTEM|FOS_PATHMUSTEXIST|FOS_NOCHANGEDIR)?;
            picker.SetTitle(&HSTRING::from("Save Vega videos to"))?;
            picker.SetOkButtonLabel(&HSTRING::from("Choose folder"))?;
            if let Ok(item)=SHCreateItemFromParsingName::<_,_,IShellItem>(&HSTRING::from(start.as_os_str()),None){
                let _=picker.SetFolder(&item);
            }
            let owner=crate::window::owner();
            if let Err(e)=picker.Show((!owner.is_null()).then_some(HWND(owner))){
                if e.code()==ERROR_CANCELLED.to_hresult(){return Ok(None)}
                return Err(e.into())
            }
            let raw=picker.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let text=raw.to_string();
            CoTaskMemFree(Some(raw.0.cast()));
            let path=PathBuf::from(text?);
            ensure!(path.is_absolute()&&path.is_dir(),"Choose an existing folder.");
            Ok(Some(path))
        })();
        CoUninitialize();
        result
    }
}

const KEY:&str=".mp4-folder";
pub fn current(library:&Library)->PathBuf{
    project::read(&library.base,KEY).and_then(|v|v.as_str().map(PathBuf::from))
        .filter(|p|p.is_absolute()).unwrap_or_else(||library.exports.clone())
}
pub fn checked(library:&Library)->Result<PathBuf>{
    let path=current(library);
    ensure!(path.is_dir(),"Export folder unavailable. Choose another folder in Export.");
    Ok(path)
}
pub fn settings(library:&Library,data:&V)->Result<V>{
    let mut path=current(library);
    match data["mode"].as_str(){
        Some("choose")=>{
            if let Some(next)=choose(&path).context("Could not open the Windows folder picker.")?{
                project::save(&library.base,KEY,&json!(next))?;
                path=next;
            }
        }
        Some("reset")=>{
            project::save(&library.base,KEY,&V::Null)?;
            path=library.exports.clone();
        }
        _=>{}
    }
    Ok(json!({"path":path,"custom":path!=library.exports,"available":path.is_dir()}))
}
