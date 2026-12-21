//! Win32 owns placement, system menu, minimize, restore, snapping and taskbar identity.
//! Only the non-client painting is replaced, so the window remains a normal app.
#![allow(unsafe_op_in_unsafe_fn)]
use std::{cell::{Cell,RefCell},num::NonZeroIsize,mem::{size_of,zeroed},path::PathBuf,ptr::null_mut};
use anyhow::{Result,ensure,Context};
use raw_window_handle::{HandleError,HasWindowHandle,RawWindowHandle,Win32WindowHandle,WindowHandle};
use windows_sys::{core::w,Win32::{
    Foundation::*,
    Graphics::{Dwm::*,Gdi::*},
    System::LibraryLoader::GetModuleHandleW,
    UI::{HiDpi::*,Input::KeyboardAndMouse::ReleaseCapture,WindowsAndMessaging::*},
}};
use wry::{WebContext,WebView,WebViewBuilder,WebViewBuilderExtWindows,NewWindowResponse};
const CALL:u32=WM_APP+8;
const RESTORE:u32=WM_APP+9;
const SHOW:usize=1;
const ZOOM:usize=2;
const MIN:usize=3;
const SHUT:usize=4;
const DRAG:usize=5;
const COMPACT:usize=6;
const EXPAND:usize=7;
const SCALE:usize=8;
const TEST:usize=9;
const RESIZE:usize=10;
const THEME:usize=11;
const CLASS: *const u16=w!("VegaDesktopWindowRust");
thread_local!{
    static VIEW:RefCell<Option<WebView>>=const{RefCell::new(None)};
    static PREVIOUS:Cell<Option<WINDOWPLACEMENT>>=const{Cell::new(None)};
    static SCALE_VALUE:Cell<u32>=const{Cell::new(100)};
    static DARK:Cell<bool>=const{Cell::new(false)};
    static HIDDEN:Cell<bool>=const{Cell::new(false)};
    static MAXIMIZED:Cell<bool>=const{Cell::new(false)};
    static BUSY:Cell<bool>=const{Cell::new(false)};
}
struct Frame(HWND);
impl HasWindowHandle for Frame{
    fn window_handle(&self)->Result<WindowHandle<'_>,HandleError>{
        let handle=Win32WindowHandle::new(NonZeroIsize::new(self.0 as isize).ok_or(HandleError::Unavailable)?);
        // This token borrows the top-level window while it remains alive on the UI thread.
        Ok(unsafe {WindowHandle::borrow_raw(RawWindowHandle::Win32(handle))})
    }
}
fn view(f:impl FnOnce(&WebView)){
    VIEW.with(|state|{if let Ok(value)=state.try_borrow(){if let Some(v)=value.as_ref(){f(v)}}});
}
unsafe fn monitor_info_at(monitor:HMONITOR)->MONITORINFO{
    let mut info:MONITORINFO=zeroed();
    info.cbSize=size_of::<MONITORINFO>() as u32;
    GetMonitorInfoW(monitor,&mut info);
    info
}
unsafe fn monitor_info(hwnd:HWND)->MONITORINFO{
    monitor_info_at(MonitorFromWindow(hwnd,MONITOR_DEFAULTTONEAREST))
}
unsafe fn work_area(hwnd:HWND)->RECT{monitor_info(hwnd).rcWork}
unsafe fn window_geometry(h:HWND)->serde_json::Value{
    let mut outer:RECT=zeroed();let mut client:RECT=zeroed();let mut pos:POINT=zeroed();
    GetWindowRect(h,&mut outer);GetClientRect(h,&mut client);ClientToScreen(h,&mut pos);
    let info=monitor_info(h);
    let bounds=|r:RECT| [r.left,r.top,r.right,r.bottom];
    let mut visible=RECT::default();
    DwmGetWindowAttribute(h,DWMWA_EXTENDED_FRAME_BOUNDS as u32,(&mut visible as *mut RECT).cast(),size_of::<RECT>() as u32);
    let mut webview=RECT::default();
    let child=GetWindow(h,GW_CHILD);
    if !child.is_null(){GetWindowRect(child,&mut webview);}
    serde_json::json!({
        "outer":bounds(outer),"visible":bounds(visible),"client":[pos.x,pos.y,pos.x+client.right,pos.y+client.bottom],
        "work":bounds(info.rcWork),"monitor":bounds(info.rcMonitor),"webview":bounds(webview)
    })
}
unsafe fn px(hwnd:HWND,n:i32)->i32{
    (n*(GetDpiForWindow(hwnd).max(96) as i32)+48)/96
}
unsafe fn unminimize(hwnd:HWND){
    if IsIconic(hwnd)!=0{ShowWindow(hwnd,SW_RESTORE);}else{ShowWindow(hwnd,SW_SHOW);}
    SetForegroundWindow(hwnd);
}
pub fn owner()->HWND {
    unsafe { FindWindowW(CLASS,w!("Vega Editor")) }
}
pub fn activate()->bool {
    unsafe {
        let h=owner();
        !h.is_null()&&PostMessageW(h,CALL,SHOW,0)!=0
    }
}
unsafe fn command(h:HWND,code:usize,arg:isize){
    let compact=PREVIOUS.get().is_some();
    match code{
        SHOW=>unminimize(h),
        MIN=>{ ShowWindow(h,SW_MINIMIZE); },
        ZOOM if !compact=>{
            let action=if IsZoomed(h)!=0{SC_RESTORE}else{SC_MAXIMIZE};
            SendMessageW(h,WM_SYSCOMMAND,action as usize,0);
        },
        THEME=>{
            let dark=arg!=0;
            DARK.set(dark);
            let enabled=dark as i32;
            DwmSetWindowAttribute(h,DWMWA_USE_IMMERSIVE_DARK_MODE as u32,(&enabled as *const i32).cast(),4);
            view(|v|{let _=v.set_background_color(if dark{(23,23,25,255)}else{(255,255,255,255)});});
        },
        SHUT=>{PostMessageW(h,WM_CLOSE,0,0);},
        DRAG if IsZoomed(h)==0=>{
            ReleaseCapture();
            SendMessageW(h,WM_SYSCOMMAND,(SC_MOVE|HTCAPTION) as usize,0);
        },
        RESIZE if !compact&&IsZoomed(h)==0&&(1..=8).contains(&arg)=>{
            ReleaseCapture();
            SendMessageW(h,WM_SYSCOMMAND,SC_SIZE as usize+arg as usize,0);
        },
        SCALE if (80..=135).contains(&arg)=>{
            SCALE_VALUE.set(arg as u32);
            if !compact {view(|v|{let _=v.zoom(arg as f64/100.0);});}
        },
        COMPACT if !compact=>{
            let mut old:WINDOWPLACEMENT=zeroed();old.length=size_of::<WINDOWPLACEMENT>() as u32;
            GetWindowPlacement(h,&mut old);
            PREVIOUS.set(Some(old));
            if IsZoomed(h)!=0 {ShowWindow(h,SW_RESTORE);}
            let r=work_area(h);
            let (width,height)=(px(h,420),px(h,66));
            view(|v|{let _=v.zoom(1.0);});
            SetWindowPos(h,HWND_TOPMOST,(r.left+r.right-width)/2,r.bottom-height-px(h,23),width,height,SWP_NOACTIVATE|SWP_SHOWWINDOW);
            SetWindowDisplayAffinity(h,0x11);
        },
        EXPAND if compact=>{
            let old=PREVIOUS.take().unwrap();
            SetWindowDisplayAffinity(h,0);
            SetWindowPos(h,HWND_NOTOPMOST,0,0,0,0,SWP_NOACTIVATE|SWP_NOMOVE|SWP_NOSIZE);
            SetWindowPlacement(h,&old);
            unminimize(h);
            view(|v|{let _=v.zoom(SCALE_VALUE.get() as f64/100.0);});
        },
        TEST=>{
            let a=GetWindowLongW(h,GWL_STYLE) as u32;
            let mut outer:RECT=zeroed();let mut client:POINT=zeroed();
            GetWindowRect(h,&mut outer);ClientToScreen(h,&mut client);
            let inset=client.y-outer.top;
            let single_caption=inset==0;
            let normal=window_geometry(h);
            let b=GetWindowLongW(h,GWL_EXSTYLE) as u32;
            command(h,ZOOM,0);
            let maximize=IsZoomed(h)!=0;
            let expanded=window_geometry(h);
            ShowWindow(h,SW_MINIMIZE);
            let minimize=IsIconic(h)!=0;
            ShowWindow(h,SW_RESTORE);
            let restore=IsIconic(h)==0&&IsWindowVisible(h)!=0;
            if IsZoomed(h)!=0{command(h,ZOOM,0);}
            let restored=window_geometry(h);
            let taskbar=(a&WS_MINIMIZEBOX)!=0&&(a&WS_MAXIMIZEBOX)!=0&&(b&WS_EX_APPWINDOW)!=0;
            let _=std::fs::write("tools/check/native-window.json",serde_json::json!({"normal":normal,"expanded":expanded,"restored":restored,"caption":single_caption,"inset":inset,"max":maximize,"min":minimize,"restore":restore,"taskbar":taskbar,"dpi":GetDpiForWindow(h)}).to_string());
            PostMessageW(h,WM_CLOSE,0,0);
        }
        _=>{}
    }
}
unsafe extern "system" fn wnd(h:HWND,msg:u32,wp:WPARAM,lp:LPARAM)->LRESULT{
    match msg {
        // Retain a normal, animatable top-level frame. The WebView draws the caption.
        // Both NCCALCSIZE forms have the same result, including the very first frame.
        WM_NCCALCSIZE=>{
            if IsZoomed(h)!=0 && IsIconic(h)==0 {
                // Windows keeps an invisible sizing border around maximized overlapped
                // windows. Its outer bounds are not the area available to WebView2.
                let client=if wp!=0{&mut (*(lp as *mut NCCALCSIZE_PARAMS)).rgrc[0]}else{&mut *(lp as *mut RECT)};
                let work=monitor_info_at(MonitorFromRect(client,MONITOR_DEFAULTTONEAREST)).rcWork;
                if work.right>work.left&&work.bottom>work.top{
                    client.left=client.left.max(work.left); client.top=client.top.max(work.top);
                    client.right=client.right.min(work.right); client.bottom=client.bottom.min(work.bottom);
                }
            }
            0
        },
        WM_ERASEBKGND=>{
            let dc=wp as HDC;
            let mut client:RECT=zeroed();
            GetClientRect(h,&mut client);
            let old=SetDCBrushColor(dc,if DARK.get(){0x191717}else{0xffffff});
            FillRect(dc,&client,GetStockObject(DC_BRUSH) as HBRUSH);
            SetDCBrushColor(dc,old);
            1
        },
        WM_NCACTIVATE=>DefWindowProcW(h,msg,wp,-1),
        WM_GETMINMAXINFO=>{
            let mi=&mut *(lp as *mut MINMAXINFO);
            let mini=PREVIOUS.get().is_some();
            // Size the *whole* frame to the monitor work area. Trimming only the
            // client rectangle left the host surface underneath the taskbar.
            let monitor=monitor_info(h);
            let r=monitor.rcWork;
            mi.ptMaxPosition=POINT{x:r.left-monitor.rcMonitor.left,y:r.top-monitor.rcMonitor.top};
            mi.ptMaxSize=POINT{x:r.right-r.left,y:r.bottom-r.top};
            mi.ptMinTrackSize=POINT{x:px(h,if mini{325}else{830}).min(r.right-r.left),y:px(h,if mini{54}else{562}).min(r.bottom-r.top)};
            0
        },
        WM_DPICHANGED=>{
            let r=*(lp as *const RECT);
            SetWindowPos(h,null_mut(),r.left,r.top,r.right-r.left,r.bottom-r.top,SWP_NOZORDER|SWP_NOACTIVATE);0
        },
        WM_SIZE=>{
            let hidden=wp as u32==SIZE_MINIMIZED;
            if HIDDEN.replace(hidden)!=hidden{view(|v|{let _=v.set_visible(!hidden);});}
            if !hidden{
                let max=IsZoomed(h)!=0;
                if MAXIMIZED.replace(max)!=max{PostMessageW(h,RESTORE,0,0);}
            }
            DefWindowProcW(h,msg,wp,lp)
        },
        RESTORE=>{
            view(|v|{let _=v.evaluate_script(if IsZoomed(h)!=0{"document.documentElement.classList.add('maximized')"}else{"document.documentElement.classList.remove('maximized')"});});0
        },
        CALL=>{command(h,wp,lp);0},
        WM_CLOSE if PREVIOUS.get().is_some()=>{
            view(|v|{let _=v.evaluate_script("window.dispatchEvent(new Event('vega-stop'))");});0
        },
        WM_CLOSE if BUSY.get()=>{
            view(|v|{let _=v.evaluate_script("window.dispatchEvent(new Event('vega-busy-close'))");});0
        },
        WM_DESTROY=>{PostQuitMessage(0);0},
        _=>DefWindowProcW(h,msg,wp,lp)
    }
}
pub fn run(origin:&str,storage:PathBuf,test:bool)->Result<()>{
    unsafe{
        let instance=GetModuleHandleW(std::ptr::null());
        let icon=LoadIconW(instance,1usize as *const u16);
        let class=WNDCLASSW{style:CS_DBLCLKS,lpfnWndProc:Some(wnd),hInstance:instance,hCursor:LoadCursorW(null_mut(),IDC_ARROW),hIcon:icon,hbrBackground:null_mut(),lpszClassName:CLASS,..zeroed()};
        ensure!(RegisterClassW(&class)!=0,"Can't register Vega window");
        let r=work_area(null_mut());
        let dpi=GetDpiForSystem() as i32;
        let width=(1460*dpi/96).min(r.right-r.left-30);
        let height=(926*dpi/96).min(r.bottom-r.top-30);
        let hwnd=CreateWindowExW(WS_EX_APPWINDOW,CLASS,if test{w!("Vega window test")}else{w!("Vega Editor")},WS_OVERLAPPEDWINDOW|WS_CLIPCHILDREN,
            (r.right+r.left-width)/2,(r.bottom+r.top-height)/2,width,height,null_mut(),null_mut(),instance,null_mut());
        ensure!(!hwnd.is_null(),"Can't open Vega window");
        SetWindowPos(hwnd,null_mut(),0,0,0,0,SWP_NOMOVE|SWP_NOSIZE|SWP_NOZORDER|SWP_NOACTIVATE|SWP_FRAMECHANGED);
        let corner=2i32;
        DwmSetWindowAttribute(hwnd,DWMWA_WINDOW_CORNER_PREFERENCE as u32,(&corner as *const i32).cast(),4);
        let mut context=WebContext::new(Some(storage));
        let frame=Frame(hwnd);
        let host=origin.to_owned();
        let address=hwnd as usize;
        let web=WebViewBuilder::new_with_web_context(&mut context)
            .with_url(origin).with_devtools(false).with_hotkeys_zoom(false)
            .with_background_color((255,255,255,255))
            .with_browser_accelerator_keys(false)
            .with_default_context_menus(false)
            .with_navigation_handler(move|url|url==host||url.starts_with(&(host.clone()+"#")))
            .with_new_window_req_handler(|_,_|NewWindowResponse::Deny)
            .with_initialization_script("Object.defineProperty(window,'__VEGA_RUST__',{value:true});document.documentElement?.classList.add('desktop')")
            .with_ipc_handler(move|msg|{
                let (cmd,n)=match msg.body().as_str(){
                    "minimize"=>(MIN,0),"maximize"=>(ZOOM,0),"close"=>(SHUT,0),
                    "theme-dark"=>(THEME,1),"theme-light"=>(THEME,0),
                    "mini"=>(COMPACT,0),"restore"=>(EXPAND,0),"drag"=>(DRAG,0),
                    "busy"=>{BUSY.set(true);return},"ready"=>{BUSY.set(false);return},
                    "test-window" if test=>(TEST,0),
                    s if s.starts_with("scale-")=>(SCALE,s[6..].parse().unwrap_or(100)),
                    s if s.starts_with("edge-")=>(RESIZE,s[5..].parse().unwrap_or(0)),
                    _=>return
                };
                PostMessageW(address as HWND,CALL,cmd,n);
            })
            .build(&frame).context("Microsoft Edge WebView2 could not initialize")?;
        VIEW.with(|v|*v.borrow_mut()=Some(web));
        ShowWindow(hwnd,SW_SHOWNORMAL);
        view(|v|{let _=v.focus();});
        if test{SetTimer(hwnd,1,2600,None);}
        let mut event:MSG=zeroed();
        while GetMessageW(&mut event,null_mut(),0,0)>0{
            if test&&event.message==WM_TIMER&&event.hwnd==hwnd&&event.wParam==1{
                KillTimer(hwnd,1);
                PostMessageW(hwnd,CALL,TEST,0);
            }
            TranslateMessage(&event); DispatchMessageW(&event);
        }
        VIEW.with(|v| v.borrow_mut().take());
    }
    Ok(())
}
