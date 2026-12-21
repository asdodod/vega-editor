using System.Diagnostics;
using System.Runtime.InteropServices;

// Capture pointer motion independently of GPU readback, audio callbacks and stdin.
// Store only client-relative positions inside the selected source. Hidden periods,
// occlusion and moving outside the chosen window reset the track without leaking
// coordinates or button activity. No hooks or input injection.
sealed class PointerRecorder : IDisposable {
    [StructLayout(LayoutKind.Sequential)]
    struct NativePoint {
        public int X,Y;
        public Point Location => new Point(X,Y);
    }
    [StructLayout(LayoutKind.Sequential)]
    struct CursorData {
        public int Size, Flags;
        public IntPtr Handle;
        public NativePoint Position;
    }
    [DllImport("user32.dll")] static extern bool GetPhysicalCursorPos(out NativePoint point);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out NativePoint point);
    [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CursorData data);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    readonly ManualResetEventSlim ending=new(false);
    readonly Task sampling;
    public PointerRecorder(IntPtr hwnd,Rectangle area,Stopwatch clock){
        sampling=Task.Factory.StartNew(()=>Sample(hwnd,area,clock),CancellationToken.None,
            TaskCreationOptions.LongRunning,TaskScheduler.Default);
    }
    void Sample(IntPtr hwnd,Rectangle area,Stopwatch clock){
        using var events=new StreamWriter("events.txt");
        bool held=false,marked=false,visible=false,initial=true;
        Point previous=Point.Empty;
        string lastKind="";
        int total=0,inside=0,shownCount=0,infoCount=0,positionCount=0,distinct=0,disagree=0;
        long flushed=0;
        while(!ending.IsSet){
            var time=clock.ElapsedMilliseconds;
            if(hwnd!=IntPtr.Zero){
                if(!Sources.IsWindow(hwnd)||Sources.IsIconic(hwnd)||!Sources.IsWindowVisible(hwnd))break;
                area=Sources.Bounds(hwnd);
            }
            total++;
            bool mark=GetAsyncKeyState(0x78)<0;
            if(mark&&!marked)events.WriteLine($"{time} mark");
            marked=mark;
            var cur=new CursorData{Size=Marshal.SizeOf<CursorData>()};
            bool info=GetCursorInfo(ref cur);
            if(info)infoCount++;
            bool position=GetPhysicalCursorPos(out var pos)||GetCursorPos(out pos);
            if(position)positionCount++;
            var point=position?pos.Location:cur.Position.Location;
            bool within=(position||info)&&area.Contains(point)&&Sources.PointsTo(hwnd,point);
            if(within){
                inside++;
                if(info&&position&&point!=cur.Position.Location)disagree++;
            }
            // CURSOR_SUPPRESSED or intentionally hidden (e.g. a game's camera).
            bool shown=within&&(!info||(cur.Flags&3)==1);
            bool pressed=GetAsyncKeyState(1)<0||GetAsyncKeyState(2)<0;
            var local=shown?new Point(point.X-area.Left,point.Y-area.Top):Point.Empty;
            var kind=shown&&info?Sources.Kind(cur.Handle):"arrow";
            if(shown)shownCount++;
            if(initial||shown!=visible||(shown&&(local!=previous||pressed!=held||kind!=lastKind))){
                bool click=shown&&pressed&&!held;
                if(shown&&local!=previous)distinct++;
                events.WriteLine($"{time} {local.X} {local.Y} {(click?1:0)} {(shown?1:0)} {kind} {(shown&&pressed?1:0)} {area.Width} {area.Height}");
                previous=local;visible=shown;lastKind=kind;initial=false;
            }
            held=pressed;
            if(time-flushed>=750){events.Flush();flushed=time;}
            Thread.Sleep(5);
        }
        // No artificial position events while still. They would prevent idle hiding.
        events.WriteLine($"{clock.ElapsedMilliseconds} samples {total} {inside} {shownCount} {positionCount} {infoCount} {distinct} {disagree}");
    }
    public void Dispose(){
        ending.Set();
        try{sampling.GetAwaiter().GetResult();}finally{ending.Dispose();}
    }
}
