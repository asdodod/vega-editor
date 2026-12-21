use std::{env,path::PathBuf,process::Command};

fn main() {
    println!("cargo:rerun-if-changed=../Vega.ico");
    println!("cargo:rerun-if-changed=vega.rc");
    println!("cargo:rerun-if-changed=vega.manifest");
    let dest=PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("vega-icon.o");
    let command=Command::new("windres.exe")
        .args(["-i","vega.rc","-O","coff","-o"]).arg(&dest)
        .status().expect("Windows resource compiler (windres)");
    assert!(command.success(),"Could not embed the Vega icon.");
    println!("cargo:rustc-link-arg={}",dest.display());
}

