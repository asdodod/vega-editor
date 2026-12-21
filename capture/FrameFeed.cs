using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;
using Windows.Graphics.Imaging;
using WinRT;

// Windows owns the visible capture indicator. We deliberately keep it enabled.
// Only the selected item is requested. A window capture never falls back to a monitor.
sealed class FrameFeed : IDisposable {
    [ComImport,Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IItemInterop {
        IntPtr CreateForWindow(IntPtr hwnd,in Guid iid);
        IntPtr CreateForMonitor(IntPtr monitor,in Guid iid);
    }
    [DllImport("d3d11.dll")] static extern int D3D11CreateDevice(IntPtr adapter,int driver,IntPtr software,uint flags,IntPtr levels,uint count,uint sdk,out IntPtr device,out uint level,out IntPtr context);
    [DllImport("d3d11.dll")] static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgi,out IntPtr device);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd,int attribute,out Rectangle rect,int size);
    [DllImport("winmm.dll")] static extern int timeBeginPeriod(int period);
    [DllImport("winmm.dll")] static extern int timeEndPeriod(int period);
    static IDirect3DDevice Device(){
        Marshal.ThrowExceptionForHR(D3D11CreateDevice(IntPtr.Zero,1,IntPtr.Zero,32,IntPtr.Zero,0,7,out var native,out _,out var context));
        IntPtr dxgi=IntPtr.Zero,device=IntPtr.Zero;
        try{
            var iid=new Guid("54EC77FA-1377-44E6-8C32-88FD5F44C84C");
            Marshal.ThrowExceptionForHR(Marshal.QueryInterface(native,in iid,out dxgi));
            Marshal.ThrowExceptionForHR(CreateDirect3D11DeviceFromDXGIDevice(dxgi,out device));
            return MarshalInterface<IDirect3DDevice>.FromAbi(device);
        }finally{
            if(device!=IntPtr.Zero)Marshal.Release(device);
            if(dxgi!=IntPtr.Zero)Marshal.Release(dxgi);
            Marshal.Release(context);Marshal.Release(native);
        }
    }
    readonly IDirect3DDevice device;
    readonly GraphicsCaptureItem item;
    readonly Direct3D11CaptureFramePool pool;
    readonly GraphicsCaptureSession session;
    readonly Process encoder;
    readonly byte[] pixels;
    readonly Windows.Storage.Streams.IBuffer buffer;
    readonly int fps;
    readonly Size input;
    volatile bool closed=false;
    volatile bool ending=false;
    Task writing;
    public bool Paused {get;private set;}
    public bool Finished=>closed||Paused||writing?.IsCompleted==true;
    public int Count {get;private set;}
    readonly Task<string> errors;
    public FrameFeed(IntPtr hwnd,Rectangle screen,Rectangle display,Size output,int fps,bool hardware,bool embedded){
        if(!GraphicsCaptureSession.IsSupported())throw new Exception("Windows Graphics Capture is unavailable on this PC.");
        this.fps=fps;
        var factory=GraphicsCaptureItem.As<IItemInterop>();
        var iid=new Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760");
        IntPtr raw=hwnd!=IntPtr.Zero?factory.CreateForWindow(hwnd,iid):factory.CreateForMonitor(Sources.Monitor(display),iid);
        try{item=GraphicsCaptureItem.FromAbi(raw);}finally{Marshal.Release(raw);}
        var dimensions=item.Size;
        input=new Size(dimensions.Width,dimensions.Height);
        if(input.Width<=0||input.Height<=0||(long)input.Width*input.Height>34000000)throw new Exception("Unsupported recording size.");
        int left=screen.Left-display.Left,top=screen.Top-display.Top;
        if(hwnd!=IntPtr.Zero){
            if(DwmGetWindowAttribute(hwnd,9,out var frame,16)!=0)throw new Exception("Window bounds are unavailable.");
            left=Math.Max(0,screen.Left-frame.Left);top=Math.Max(0,screen.Top-frame.Top);
        }
        int width=Math.Min(screen.Width,input.Width-left),height=Math.Min(screen.Height,input.Height-top);
        if(width<64||height<48)throw new Exception("The selected area cannot be captured.");
        var start=new ProcessStartInfo("ffmpeg"){UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,RedirectStandardError=true,RedirectStandardOutput=true};
        string crop=$"crop={width}:{height}:{left}:{top},scale={output.Width}:{output.Height}:flags=fast_bilinear,setsar=1";
        foreach(var a in new[]{"-v","error","-y","-f","rawvideo","-pixel_format","bgra","-video_size",input.Width+"x"+input.Height,"-framerate",fps.ToString(),"-i","pipe:0","-vf",crop})
            start.ArgumentList.Add(a);
        var codec=hardware?new[]{"-pix_fmt","nv12","-c:v","h264_mf","-hw_encoding","1","-b:v",Math.Clamp((long)(output.Width*output.Height*.20*fps),4000000,60000000).ToString()}:
            new[]{"-pix_fmt","yuv420p","-c:v","libx264","-threads","6","-preset","ultrafast","-tune","zerolatency","-crf","18"};
        foreach(var a in codec)start.ArgumentList.Add(a);
        start.ArgumentList.Add("video.mkv");
        pixels=new byte[checked(input.Width*input.Height*4)];buffer=pixels.AsBuffer();
        device=Device();
        pool=Direct3D11CaptureFramePool.CreateFreeThreaded(device,DirectXPixelFormat.B8G8R8A8UIntNormalized,2,dimensions);
        session=pool.CreateCaptureSession(item);
        session.IsCursorCaptureEnabled=embedded;
        item.Closed+=(_,_)=>closed=true;
        session.StartCapture();
        var warmup=Stopwatch.StartNew();
        while(!Read()){
            if(closed||Paused||warmup.Elapsed.TotalSeconds>6)throw new Exception("The window is not producing frames. Restore it, then try again.");
            Thread.Sleep(5);
        }
        encoder=Process.Start(start)??throw new Exception("FFmpeg is unavailable");
        errors=encoder.StandardError.ReadToEndAsync();
        timeBeginPeriod(1);
    }
    bool Read(){
        using var first=pool.TryGetNextFrame();
        if(first==null)return false;
        using var second=pool.TryGetNextFrame();
        var frame=second??first;
        if(frame.ContentSize.Width!=input.Width||frame.ContentSize.Height!=input.Height){Paused=true;return false;}
        using var bitmap=SoftwareBitmap.CreateCopyFromSurfaceAsync(frame.Surface,BitmapAlphaMode.Ignore).AsTask().GetAwaiter().GetResult();
        bitmap.CopyToBuffer(buffer);
        return true;
    }
    public void Start(Stopwatch clock){
        writing=Task.Factory.StartNew(()=>{
            var sink=encoder.StandardInput.BaseStream;
            while(!ending&&!closed&&!Paused){
                int target=(int)(clock.Elapsed.TotalSeconds*fps)+1;
                if(target<=Count){Thread.Sleep(1);continue;}
                Read();
                if(target-Count>fps*2)throw new Exception("Encoder cannot keep up. Try recording at 30 fps or use hardware encoding.");
                for(;Count<target;Count++)sink.Write(pixels);
            }
        },TaskCreationOptions.LongRunning);
    }
    public void Dispose(){
        ending=true;
        Exception failure=null;
        try{writing?.GetAwaiter().GetResult();}catch(Exception e){failure=e;}
        session.Dispose();pool.Dispose();device.Dispose();
        timeEndPeriod(1);
        try{encoder.StandardInput.Close();}catch(IOException){}
        if(!encoder.WaitForExit(15000))encoder.Kill();
        var details=errors.GetAwaiter().GetResult();
        var code=encoder.ExitCode;
        encoder.Dispose();
        if(code!=0&&writing!=null)throw new Exception("Recording encoder failed. "+details);
        if(failure!=null&&!closed)throw failure;
    }
}
