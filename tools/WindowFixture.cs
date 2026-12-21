using System;
using System.Drawing;
using System.Windows.Forms;
public class WindowFixture : Form{
    protected override bool ShowWithoutActivation{get{return true;}}
    Timer animation=new Timer();
    int offset=0;
    public WindowFixture(){
        Text="Vega capture test pattern";ClientSize=new Size(640,360);
        StartPosition=FormStartPosition.Manual;Location=new Point(60,75);
        DoubleBuffered=true;ShowInTaskbar=Environment.GetEnvironmentVariable("VEGA_POINTER_TEST")=="1";BackColor=Color.FromArgb(36,25,71);
        if(ShowInTaskbar){
            int moves=0,clicks=0;
            MouseMove+=delegate(object _,MouseEventArgs e){moves++;Cursor=e.X>320?Cursors.Hand:Cursors.Arrow;};
            MouseDown+=delegate{clicks++;};
            FormClosing+=delegate{Console.WriteLine("Fixture events: "+moves+" moves, "+clicks+" presses");};
        }
        animation.Interval=16;
        animation.Tick+=delegate{offset=(offset+5)%550;Invalidate();};
        Shown+=delegate{Console.WriteLine(Handle.ToInt64());animation.Start();};
        var watcher=new System.Threading.Thread(new System.Threading.ThreadStart(delegate{
            Console.ReadLine();
            if(IsHandleCreated)BeginInvoke((MethodInvoker)delegate{Close();});
        }));watcher.IsBackground=true;watcher.Start();
    }
    protected override void OnPaint(PaintEventArgs e){
        e.Graphics.FillRectangle(Brushes.Coral,0,0,40,40);
        e.Graphics.FillRectangle(Brushes.Coral,600,320,40,40);
        using(var f=new Font("Segoe UI",32,FontStyle.Bold))e.Graphics.DrawString("Vega   /   window test",f,Brushes.White,68,80);
        e.Graphics.FillEllipse(Brushes.Plum,offset,210,76,76);
    }
    [STAThread] public static void Main(){Application.EnableVisualStyles();Application.Run(new WindowFixture());}
}
