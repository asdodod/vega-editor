//! Validate untrusted editor requests before they can replace a project or version.
use std::sync::LazyLock;
use anyhow::{Result,ensure};
use serde_json::Value as V;
use crate::project::valid_id;

static INDEX:LazyLock<V>=LazyLock::new(||serde_json::from_str(include_str!("../catalogue.json")).unwrap());
fn color(s:&str)->bool{s.len()==7&&s.starts_with('#')&&s[1..].bytes().all(|b|b.is_ascii_hexdigit())}
pub fn asset(id:&str)->Option<&'static str>{INDEX["assets"][id].as_str()}
fn fits(v:&V,low:f64,high:f64)->bool{v.as_f64().is_some_and(|n|n.is_finite()&&n>=low&&n<=high)}
fn opt(v:&V,key:&str,low:f64,high:f64)->bool{v.get(key).is_none_or(|x|fits(x,low,high))}
fn text(v:&V,key:&str,n:usize)->bool{v.get(key).is_none_or(|x|x.as_str().is_some_and(|t|t.chars().count()<=n))}
fn within(v:&V,key:&str,n:usize,check:impl Fn(&V)->bool)->bool{
    v.get(key).is_none_or(|a|a.as_array().is_some_and(|a|a.len()<=n&&a.iter().all(check)))
}
fn reference(v:&V,key:&str,kind:&str)->bool{
    v.get(key).is_none_or(|x|x.is_null()||x==""||x.as_str().and_then(asset)==Some(kind))
}
fn short(s:&V)->bool{
    let Some(n)=s["id"].as_str().and_then(|id|INDEX["shorts"][id].as_u64())else{return false};
    s.get("accent").is_none_or(|v|v.as_str().is_some_and(color))&&
    fits(&s["focus"],0.,100.)&&s["labels"].as_array().is_some_and(|a|a.len()==n as usize&&a.iter().all(|x|x.as_str().is_some_and(|s|s.chars().count()<=72)))
}
pub fn validate(d:f64,o:&V)->Result<()>{
    const CLIPS:&str="Check edit settings and clip boundaries.";
    ensure!(o.is_object()&&o.get("short").is_none_or(short)&&
        matches!(o["ratio"].as_str(),Some("source"|"wide"|"portrait"|"square"))&&
        matches!(o["fit"].as_str(),Some("contain"|"cover"))&&
        o["title"].is_string()&&text(o,"title",180),CLIPS);
    let Some(cuts)=o["cuts"].as_array()else{anyhow::bail!(CLIPS)};
    ensure!(!cuts.is_empty()&&cuts.len()<=if o["speech"]["id"].as_str().is_some_and(valid_id){1600}else{200},CLIPS);
    let mut last=0.;
    for c in cuts{
        ensure!(fits(&c[0],last,d)&&fits(&c[1],c[0].as_f64().unwrap()+0.02,d+0.001),CLIPS);
        last=c[1].as_f64().unwrap();
    }
    ensure!(o["zooms"].is_array()&&within(o,"zooms",1000,|z|
        fits(&z[0],0.,d)&&fits(&z[1],z[0].as_f64().unwrap(),d+0.01)&&fits(&z[2],0.,1.)&&fits(&z[3],0.,1.)&&fits(&z[4],1.,3.)
        &&z.get(5).is_none_or(|v|v=="auto"||v=="manual")&&z.get(6).is_none_or(V::is_boolean)),CLIPS);
    ensure!(["size","volume","radius","bg","smooth","blur"].iter().all(|k|fits(&o[*k],0.,250.))&&fits(&o["pad"],0.,30.),CLIPS);
    for (key,lo,hi) in [("zoomBlur",0.,100.),("panBlur",0.,100.),("zoomSpeed",40.,240.),("zoomScale",1.,3.),("shadow",0.,100.),("idle",0.,10.),("musicVolume",0.,100.),("clickVolume",0.,100.),("captionSize",45.,180.),("captionY",5.,95.),("captionWords",1.,14.)]{
        ensure!(opt(o,key,lo,hi),"Invalid {key} value.")
    }
    ensure!(reference(o,"music","music")&&reference(o,"wallpaper","background")&&within(o,"sounds",1000,|c|c["id"].as_str().and_then(asset)==Some("sound")&&fits(&c["start"],0.,d)&&fits(&c["volume"],0.,100.)),"Check music and effects.");
    ensure!(within(o,"audioClips",64,|clip|{
        let Some(id)=clip["id"].as_str() else{return false};
        (asset(id)==Some("music")||valid_id(id)) && text(clip,"name",120) &&
        fits(&clip["duration"],0.01,14400.)&&fits(&clip["at"],0.,86400.)&&
        fits(&clip["offset"],0.,14400.)&&fits(&clip["length"],0.01,86400.)&&
        fits(&clip["volume"],0.,200.)&&opt(clip,"fadeIn",0.,60.)&&opt(clip,"fadeOut",0.,60.)&&
        ["muted","loop","duck"].iter().all(|k|clip.get(*k).is_none_or(V::is_boolean))&&
        (clip["loop"]==true||clip["length"].as_f64().unwrap()+clip["offset"].as_f64().unwrap()<=clip["duration"].as_f64().unwrap()+0.001)&&
        clip.get("peaks").is_none_or(|p|p.is_array()&&within(clip,"peaks",4096,|v|fits(v,0.,255.)))
    }),"Check the audio track and trim points.");
    if let Some(words)=o.get("importedWords"){
        let Some(list)=words.as_array()else{anyhow::bail!("Invalid subtitles.")};
        let mut prev=0.;
        ensure!(list.len()<=45000,"Too many subtitles.");
        for v in list{
            ensure!(fits(&v[0],prev,d)&&fits(&v[1],v[0].as_f64().unwrap(),d+0.001)&&v[2].as_str().is_some_and(|s|s.chars().count()<=120),"Invalid subtitle timing.");
            prev=v[0].as_f64().unwrap();
        }
    }
    ensure!(o.get("corrections").is_none_or(|v|v.as_object().is_some_and(|a|a.iter().all(|(k,n)|!k.is_empty()&&k.len()<=6&&k.bytes().all(|b|b.is_ascii_digit())&&n.as_str().is_some_and(|s|s.chars().count()<=150)))),"Invalid transcript correction.");
    ensure!(within(o,"layers",120,|s|matches!(s["kind"].as_str(),Some("text"|"box"|"dot"))&&fits(&s["start"],0.,d)&&fits(&s["end"],s["start"].as_f64().unwrap()+0.01,d+0.001)&&fits(&s["x"],0.,1.)&&fits(&s["y"],0.,1.)&&fits(&s["size"],1.,100.)&&text(s,"text",300)&&s["color"].as_str().is_some_and(|v|v.len()==7&&v.starts_with('#')&&v[1..].bytes().all(|b|b.is_ascii_hexdigit()))),"Invalid graphic layer.");
    ensure!(within(o,"chapters",100,|s|fits(&s["start"],0.,d)&&s["title"].as_str().is_some_and(|t|!t.is_empty()&&t.chars().count()<=130)),"Invalid chapter.");
    ensure!(within(o,"videos",16,|v|v["id"].as_str().is_some_and(valid_id)&&text(v,"name",120)&&fits(&v["duration"],0.01,14400.)&&fits(&v["w"],2.,8192.)&&fits(&v["h"],2.,8192.)),"Invalid overlay video.");
    ensure!(within(o,"effects",80,|e|{
        e["kind"]=="effect"&&text(e,"name",64)&&fits(&e["start"],0.,d)&&fits(&e["end"],e["start"].as_f64().unwrap()+0.01,d+0.001)&&
        fits(&e["x"],0.,1.)&&fits(&e["y"],0.,1.)&&fits(&e["size"],2.,250.)&&opt(e,"offset",0.,14400.)&&
        e["nodes"].as_array().is_some_and(|nodes|!nodes.is_empty()&&nodes.len()<=32&&nodes.iter().all(|n|{
            matches!(n["kind"].as_str(),Some("video"|"source"|"photo"|"shape"|"text"|"spotlight"|"progress"|"line"|"path"))&&
            opt(n,"w",0.005,5.)&&opt(n,"h",0.005,5.)&&opt(n,"x",-4.,4.)&&opt(n,"y",-4.,4.)&&opt(n,"stroke",0.,40.)&&
            text(n,"text",300)&&n.get("keys").is_none_or(|a|a.as_array().is_some_and(|keys|keys.len()<=40))&&
            (n["kind"]!="video"||o["videos"].as_array().is_some_and(|a|a.iter().any(|v|v["id"]==n["asset"])))&&
            (n["kind"]!="photo"||o["sources"].as_array().is_some_and(|a|a.iter().any(|v|v["id"]==n["asset"])))
        }))
    }),"Invalid effect or missing video layer.");
    ensure!(within(o,"sources",30,|s|s["id"].as_str().is_some_and(valid_id)&&text(s,"label",128)&&text(s,"note",520)),"Invalid source.");
    ensure!(within(o,"scenes",200,|s|{
        let kind=s["kind"].as_str().unwrap_or("");
        matches!(kind,"title"|"chapter"|"source"|"stat"|"detail"|"quote"|"focus"|"cards"|"game")&&
        fits(&s["start"],0.,d)&&fits(&s["end"],s["start"].as_f64().unwrap()+0.01,d+0.001)&&
        fits(&s["x"],0.,1.)&&fits(&s["y"],0.,1.)&&opt(s,"scale",1.,3.)&&opt(s,"photoScale",0.025,1.)&&text(s,"text",220)&&text(s,"subtitle",128)&&text(s,"label",128)&&
        within(s,"examples",5,|t|fits(t,0.,d))&&(kind!="cards"||s["examples"].as_array().is_some_and(|v|v.len()>=2))&&
        (kind!="source"||o["sources"].as_array().is_some_and(|a|a.iter().any(|n|n["id"]==s["asset"])))&&
        s.get("presentation").is_none_or(|v|matches!(v.as_str(),Some("fit"|"fill"|"overlay")))&&
        s.get("mark").is_none_or(|m|m.is_null()||m.as_array().is_some_and(|a|a.len()==4&&a.iter().all(|n|fits(n,0.,1.))&&a[2].as_f64()>a[0].as_f64()&&a[3].as_f64()>a[1].as_f64()))
    }),"Invalid scene. Check the source and timing.");
    ensure!(text(o,"journalTitle",100)&&text(o,"journalSub",100)&&o.get("captionColor").is_none_or(|c|c.as_str().is_some_and(|c|c.len()==7&&c.starts_with('#')&&c[1..].bytes().all(|b|b.is_ascii_hexdigit()))),"Invalid caption settings.");
    Ok(())
}
#[cfg(test)]
mod tests{
    use super::*;
    use serde_json::json;
    #[test]fn photo_and_short_settings(){
        let mut o=json!({"ratio":"portrait","fit":"cover","title":"","cuts":[[0,2]],"zooms":[],"size":120,"volume":100,"radius":16,"pad":9,"bg":0,"smooth":65,"blur":60,
            "short":{"id":"experiment","labels":["One","Two"],"focus":50,"accent":"#ad22fc"},
            "sources":[{"id":"5c777779-d1bd-446c-80af-ab8766ff4761"}],
            "scenes":[{"start":0,"end":1,"x":0.5,"y":0.5,"kind":"source","presentation":"overlay","asset":"5c777779-d1bd-446c-80af-ab8766ff4761"}]});
        assert!(validate(2.,&o).is_ok());
        o["short"]["id"]=json!("rhythm");assert!(validate(2.,&o).is_ok());
        o["short"]["accent"]=json!("#xxeeee");assert!(validate(2.,&o).is_err());
        o["short"]["accent"]=json!("#88eeFF");o["scenes"][0]["presentation"]=json!("unknown");assert!(validate(2.,&o).is_err());
    }
    #[test]fn reject_invalid_timings(){
        let mut o=json!({"ratio":"source","fit":"contain","title":"","cuts":[[0,1],[2,3]],"zooms":[],"size":120,"volume":100,"radius":16,"pad":9,"bg":0,"smooth":65,"blur":60});
        assert!(validate(3.,&o).is_ok());o["cuts"][1][0]=json!(0.4);
        assert!(validate(3.,&o).is_err());o["cuts"][1][0]=json!(1.1);
        o["sounds"]=json!([{"id":"mouse","start":1.5,"volume":80}]);
        assert!(validate(3.,&o).is_ok());o["sounds"][0]["id"]=json!("../music");
        assert!(validate(3.,&o).is_err());
    }
}

