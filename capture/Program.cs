using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Runtime.InteropServices;
using System.Text.Json;
using NAudio.Wave;
using NAudio.CoreAudioApi;

class Program {
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    static bool Down(int key) => GetAsyncKeyState(key)<0;
    [STAThread]
    static int Main(string[] args){
        try{Capture(args);return 0;}catch(Exception e){Console.Error.WriteLine(e.Message);return 1;}
    }
    static void Capture(string[] args){
        Application.SetHighDpiMode(HighDpiMode.PerMonitorV2);
        Console.OutputEncoding=System.Text.Encoding.UTF8;
        if(args.Length==1&&(args[0]=="protect"||args[0]=="unprotect")){
            byte[] data=Convert.FromBase64String(Console.In.ReadToEnd());
            var tag=Encoding.UTF8.GetBytes("Vega.YouTube.desktop.v1");
            byte[] result=args[0]=="protect"
                ? ProtectedData.Protect(data,tag,DataProtectionScope.CurrentUser)
                : ProtectedData.Unprotect(data,tag,DataProtectionScope.CurrentUser);
            Console.Write(Convert.ToBase64String(result));
            return;
        }
        if(args.Contains("sources")){Sources.List(args.Contains("windows"));return;}
        if(args.Length>1&&args[0]=="pick"){Sources.Pick(int.Parse(args[1]));return;}
        string Value(string key,string fallback="0")=>args.FirstOrDefault(a=>a.StartsWith(key+"="))?.Substring(key.Length+1)??fallback;
        var hwnd=(IntPtr)long.Parse(Value("hwnd"));
        var display=Screen.AllScreens[int.Parse(Value("display"))].Bounds;
        var screen=display;
        if(hwnd!=IntPtr.Zero){
            if(!Sources.IsWindowVisible(hwnd)||Sources.IsIconic(hwnd)||Sources.ProcessId(hwnd)!=uint.Parse(Value("pid")))throw new InvalidOperationException("The selected window closed or was minimized. Choose it again.");
            screen=Sources.Bounds(hwnd);
        }else if(args.Contains("area")){
            screen=new Rectangle(display.Left+int.Parse(Value("x")),display.Top+int.Parse(Value("y")),int.Parse(Value("w")),int.Parse(Value("h")));
            if(!display.Contains(screen))throw new ArgumentException("The area must be inside the selected display.");
        }
        if(screen.Width<80||screen.Height<64)throw new ArgumentException("Recording area is too small.");
        Console.WriteLine(JsonSerializer.Serialize(new {w=screen.Width,h=screen.Height,left=screen.Left,top=screen.Top,monitor=Sources.Monitor(display).ToString(),right=display.Right-screen.Right,bottom=display.Bottom-screen.Bottom}));
        if(args.Contains("probe"))return;
        var output=new Size(int.Parse(Value("outw",((screen.Width+1)&~1).ToString())),int.Parse(Value("outh",((screen.Height+1)&~1).ToString())));
        var clock=new Stopwatch();
        using var feed=new FrameFeed(hwnd,screen,display,output,int.Parse(Value("fps","30")),args.Contains("hardware"),args.Contains("embedded"));
        var audio=new List<(WasapiCapture,WaveFileWriter)>();
        foreach(var name in new[]{"system","mic"}){
            if(!args.Contains(name))continue;
            WasapiCapture device=name=="system"?new WasapiLoopbackCapture():new WasapiCapture();
            var fmt=device.WaveFormat;
            var writer=new WaveFileWriter(name+".wav",fmt);
            device.DataAvailable+=(_,e)=>{
                lock(writer){
                    long missing=((long)(clock.Elapsed.TotalSeconds*fmt.SampleRate)*fmt.BlockAlign)-writer.Length-e.BytesRecorded;
                    if(missing>fmt.AverageBytesPerSecond*.15){
                        byte[] blank=new byte[fmt.BlockAlign*4096];
                        while(missing>0){
                            int n=(int)Math.Min(missing,blank.Length);
                            writer.Write(blank,0,n);missing-=n;
                        }
                    }
                    writer.Write(e.Buffer,0,e.BytesRecorded);
                }
            };
            audio.Add((device,writer));
        }
        Console.WriteLine("ready");
        if(Console.ReadLine()!="start")return;
        clock.Start();
        using var pointer=new PointerRecorder(hwnd,screen,clock);
        feed.Start(clock);
        foreach(var (device,_) in audio) device.StartRecording();
        var stop=Task.Run(()=>Console.ReadLine());
        bool pausing=Down(0x79);
        while(!stop.IsCompleted){
            if(feed.Finished){Console.WriteLine(feed.Paused?"pause":"stop");break;}
            if(Down(0x77)){Console.WriteLine("stop");break;}
            if(Down(0x79)&&!pausing){Console.WriteLine("pause");break;}
            pausing=Down(0x79);
            if(hwnd!=IntPtr.Zero){
                if(!Sources.IsWindow(hwnd)){Console.WriteLine("stop");break;}
                if(Sources.IsIconic(hwnd)||!Sources.IsWindowVisible(hwnd)){Console.WriteLine("pause");break;}
            }
            Thread.Sleep(6);
        }
        foreach(var (device,writer) in audio){
            device.StopRecording();device.Dispose();
            lock(writer){
                // WASAPI loopback does not send silence when no application is playing.
                var format=writer.WaveFormat;
                long wanted=(long)(clock.Elapsed.TotalSeconds*format.SampleRate)*format.BlockAlign;
                var silence=new byte[format.BlockAlign*4096];
                while(writer.Length<wanted)writer.Write(silence,0,(int)Math.Min(silence.Length,wanted-writer.Length));
                writer.Dispose();
            }
        }
    }
}

