using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Vega;

internal static class Program {
    [STAThread]
    static void Main(string[] args) {
        if(args.Length<2||!int.TryParse(args[0],out int port)||port<1024||port>65535||!int.TryParse(args[1],out int server))return;
        ApplicationConfiguration.Initialize();
        Application.Run(new Workspace(port,server));
    }
}
sealed class Workspace: Form {
    [DllImport("user32.dll")] static extern bool ReleaseCapture();
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hwnd,int message,IntPtr w,IntPtr l);
    [DllImport("user32.dll")] static extern bool SetWindowDisplayAffinity(IntPtr hwnd,uint affinity);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd,int attribute,ref int value,int size);
    readonly WebView2 view;
    readonly Uri origin;
    readonly int parent;
    bool compact,maximized,wasMaximized,initial=true;
    Rectangle saved,normal;
    readonly string storage;
    public Workspace(int port,int parent){
        Text="Vega";this.parent=parent;
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        origin=new Uri($"http://127.0.0.1:{port}/");
        storage=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Vega","WebView2");
        if(port!=48631)storage=Path.Combine(Environment.CurrentDirectory,"tools","check","WebView2-"+port);
        FormBorderStyle=FormBorderStyle.None;
        BackColor=Color.FromArgb(245,245,247);
        StartPosition=FormStartPosition.CenterScreen;
        var r=Screen.PrimaryScreen.WorkingArea;
        Size=new Size(Math.Min(r.Width-24,1512), Math.Min(r.Height-24,958));
        MinimumSize=new Size(850,565);
        view=new WebView2{Dock=DockStyle.Fill,DefaultBackgroundColor=BackColor,AllowExternalDrop=true};
        Controls.Add(view);
        Shown+=async (_,_)=>await Boot();
        FormClosing+=(_,e)=>{if(compact&&e.CloseReason==CloseReason.UserClosing){e.Cancel=true;view.CoreWebView2?.PostWebMessageAsString("stop");}};
    }
    void Round(bool on){
        int corner=on?2:1;
        DwmSetWindowAttribute(Handle,33,ref corner,sizeof(int));
    }
    async Task Boot(){
        Round(true);
        try{
            var process=Process.GetProcessById(parent);process.EnableRaisingEvents=true;
            process.Exited+=(_,_)=>{if(IsHandleCreated)BeginInvoke(()=>{compact=false;Close();});};
            var env=await CoreWebView2Environment.CreateAsync(null,storage);
            await view.EnsureCoreWebView2Async(env);
            var web=view.CoreWebView2;
            web.Settings.AreDefaultContextMenusEnabled=false;
            web.Settings.AreDevToolsEnabled=false;web.Settings.IsStatusBarEnabled=false;
            web.Settings.IsZoomControlEnabled=false;web.Settings.IsSwipeNavigationEnabled=false;
            web.Settings.IsBuiltInErrorPageEnabled=false;
            web.Settings.IsGeneralAutofillEnabled=false;web.Settings.IsPasswordAutosaveEnabled=false;
            web.NavigationStarting+=(_,e)=>{
                if(!Uri.TryCreate(e.Uri,UriKind.Absolute,out var u)||u.GetLeftPart(UriPartial.Authority)!=origin.GetLeftPart(UriPartial.Authority))e.Cancel=true;
            };
            web.NewWindowRequested+=(_,e)=>e.Handled=true;
            web.PermissionRequested+=(_,e)=>e.State=CoreWebView2PermissionState.Deny;
            web.WebMessageReceived+=(_,e)=>{
                if(!e.Source.StartsWith(origin.AbsoluteUri,StringComparison.Ordinal))return;
                try{var message=e.TryGetWebMessageAsString();BeginInvoke(()=>Command(message));}catch(ArgumentException){}
            };
            web.ContainsFullScreenElementChanged+=(_,_)=>{
                if(web.ContainsFullScreenElement){wasMaximized=maximized;if(!maximized)Zoom();}
                else if(!wasMaximized&&maximized)Zoom();
            };
            view.NavigationCompleted+=(_,e)=>{
                if(!e.IsSuccess&&initial){Environment.ExitCode=2;Close();}
                initial=false;
            };
            web.Navigate(origin.AbsoluteUri);
        }catch(Exception error){
            Console.Error.WriteLine(error.Message);
            Environment.ExitCode=2;Close();
        }
    }
    void Zoom(){
        if(compact)return;
        if(maximized){Bounds=normal;maximized=false;}
        else{normal=Bounds;Bounds=Screen.FromControl(this).WorkingArea;maximized=true;}
        Round(!maximized);
    }
    void Command(string action){
        if(action=="minimize"){WindowState=FormWindowState.Minimized;return;}
        if(action=="maximize"){Zoom();return;}
        if(action=="close"){Close();return;}
        if(action=="drag"&&!maximized){
            ReleaseCapture();
            SendMessage(Handle,0xA1,2,0);
            return;
        }
        if(action.StartsWith("edge-")&&!maximized&&!compact&&int.TryParse(action.AsSpan(5),out int edge)&&edge>=1&&edge<=8){
            ReleaseCapture();SendMessage(Handle,0x112,0xF000+edge,0);return;
        }
        if(action=="mini"){
            if(compact)return;
            saved=Bounds;wasMaximized=maximized;maximized=false;compact=true;TopMost=true;
            var r=Screen.FromControl(this).WorkingArea;
            double s=DeviceDpi/96.0;
            MinimumSize=new Size(320,52);
            int w=(int)(410*s),h=(int)(62*s);
            Bounds=new Rectangle(r.Left+(r.Width-w)/2,r.Bottom-h-(int)(24*s),w,h);
            Round(true);
            // Exclude Vega's floating stop controls from its own display recording.
            SetWindowDisplayAffinity(Handle,0x11);
        }else if(action=="restore"&&compact){
            SetWindowDisplayAffinity(Handle,0);
            compact=false;TopMost=false;maximized=wasMaximized;
            WindowState=FormWindowState.Normal;MinimumSize=new Size(850,565);Bounds=saved;
            Round(!maximized);Activate();
        }
    }
}
