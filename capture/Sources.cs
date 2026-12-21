using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;

static class Sources {
    delegate bool EnumCallback(IntPtr window, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumCallback cb, IntPtr param);
    [DllImport("user32.dll")] internal static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] internal static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] internal static extern bool IsWindow(IntPtr window);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr window,StringBuilder value,int n);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr window,out Rectangle area);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr window,ref Point point);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point point,int flags);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window,int flags);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window,int attribute,out int cloaked,int size);
    [DllImport("user32.dll")] static extern IntPtr LoadCursor(IntPtr instance, IntPtr name);
    static readonly IntPtr hand=LoadCursor(IntPtr.Zero,32649), text=LoadCursor(IntPtr.Zero,32513);
    public static string Kind(IntPtr handle)=>handle==hand?"hand":handle==text?"text":"arrow";
    public static bool PointsTo(IntPtr window,Point pos)=>window==IntPtr.Zero||GetAncestor(WindowFromPoint(pos),2)==window;
    public static uint ProcessId(IntPtr window){GetWindowThreadProcessId(window,out uint pid);return pid;}
    public static Rectangle Bounds(IntPtr window){
        var point=Point.Empty;
        if(!GetClientRect(window,out var r)||!ClientToScreen(window,ref point))return Rectangle.Empty;
        return new Rectangle(point,r.Size);
    }
    public static IntPtr Monitor(Rectangle rect)=>MonitorFromPoint(new Point(rect.Left+1,rect.Top+1),0);
    public static void List(bool windows){
        var displays=Screen.AllScreens.Select((s,i)=>new {i,x=s.Bounds.X,y=s.Bounds.Y,w=s.Bounds.Width,h=s.Bounds.Height,primary=s.Primary,monitor=Monitor(s.Bounds).ToString()}).ToArray();
        var list=new List<object>();
        if(windows)EnumWindows((hwnd,_)=>{
            if(!IsWindowVisible(hwnd)||IsIconic(hwnd))return true;
            var title=new StringBuilder(240);
            if(GetWindowText(hwnd,title,title.Capacity)<1||title.ToString()=="Program Manager")return true;
            if(DwmGetWindowAttribute(hwnd,14,out int cloak,4)==0&&cloak!=0)return true;
            var r=Bounds(hwnd);
            if(r.Width>=80&&r.Height>=64)
                list.Add(new{hwnd=hwnd.ToString(),pid=ProcessId(hwnd),title=title.ToString(),w=r.Width,h=r.Height});
            return true;
        },IntPtr.Zero);
        Console.WriteLine(JsonSerializer.Serialize(new {displays,windows=list}));
    }
    public static void Pick(int display){
        var screen=Screen.AllScreens[display].Bounds;
        using var form=new Selection(screen);
        if(form.ShowDialog()==DialogResult.OK){
            var r=form.RegionBox;
            Console.WriteLine(JsonSerializer.Serialize(new {x=r.X,y=r.Y,w=r.Width,h=r.Height}));
        }else Console.WriteLine("null");
    }
    private sealed class Selection:Form{
        Point anchor;
        bool dragging;
        public Rectangle RegionBox;
        public Selection(Rectangle display){
            Text="Vega • Select area";TopMost=true;ShowInTaskbar=false;StartPosition=FormStartPosition.Manual;
            FormBorderStyle=FormBorderStyle.None;Bounds=display;Cursor=Cursors.Cross;DoubleBuffered=true;
            BackColor=Color.FromArgb(13,9,21);Opacity=.54;TransparencyKey=Color.Lime;
            KeyPreview=true;KeyDown+=(_,e)=>{if(e.KeyCode==Keys.Escape)DialogResult=DialogResult.Cancel;};
            MouseDown+=(_,e)=>{
                if(e.Button!=MouseButtons.Left){DialogResult=DialogResult.Cancel;return;}
                dragging=true;anchor=e.Location;Capture=true;
            };
            MouseMove+=(_,e)=>{
                if(!dragging)return;
                int x=Math.Clamp(e.X,0,ClientSize.Width),y=Math.Clamp(e.Y,0,ClientSize.Height);
                RegionBox=new Rectangle(Math.Min(anchor.X,x),Math.Min(anchor.Y,y),Math.Abs(anchor.X-x)&~1,Math.Abs(anchor.Y-y)&~1);
                Invalidate();
            };
            MouseUp+=(_,e)=>{
                if(!dragging)return;
                dragging=false;Capture=false;
                if(RegionBox.Width>=80&&RegionBox.Height>=64)DialogResult=DialogResult.OK;
            };
            Shown+=(_,_)=>Activate();
        }
        protected override void OnPaint(PaintEventArgs e){
            base.OnPaint(e);
            using var pen=new Pen(Color.FromArgb(195,163,255),4);
            using var font=new Font("Segoe UI",16,FontStyle.Bold);
            if(RegionBox.Width>0){
                e.Graphics.FillRectangle(Brushes.Lime,RegionBox);e.Graphics.DrawRectangle(pen,RegionBox);
            }
            var label=dragging?$"{RegionBox.Width} × {RegionBox.Height}":"Vega    ·    Drag to select an area    ·    Esc to cancel";
            var box=e.Graphics.MeasureString(label,font);
            var x=dragging?Math.Min(RegionBox.Left,Width-(int)box.Width-25):(Width-(int)box.Width)/2;
            var y=dragging?Math.Max(12,RegionBox.Top-48):48;
            e.Graphics.FillRectangle(Brushes.Black,x-10,y-6,box.Width+20,box.Height+12);
            e.Graphics.DrawString(label,font,Brushes.White,x,y);
        }
    }
}

