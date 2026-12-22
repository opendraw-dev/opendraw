// Control experiment for the OLE tests: the smallest possible .NET local COM server. olecheck registers it
// for the current user and asks Windows to start it on demand, with options that copy one start-up step of
// OpenDraw's helper at a time, to find which step (if any) makes Windows ignore the server's registration.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Windows.Forms;

[ComImport, Guid("00000001-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IClassFactory
{
    [PreserveSig] int CreateInstance(IntPtr outer, ref Guid riid, out IntPtr obj);
    [PreserveSig] int LockServer(bool l);
}

[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public class Thing : StandardOleMarshalObject { }

[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public class Factory : StandardOleMarshalObject, IClassFactory
{
    public int CreateInstance(IntPtr outer, ref Guid riid, out IntPtr obj)
    {
        Mini.Log("CreateInstance");
        obj = IntPtr.Zero; var unk = Marshal.GetIUnknownForObject(new Thing());
        try { return Marshal.QueryInterface(unk, ref riid, out obj); } finally { Marshal.Release(unk); }
    }
    public int LockServer(bool l) { return 0; }
}

static class Mini
{
    public static readonly Guid CLSID = new Guid("5E1D7C3B-2A4F-4B8E-9C61-0F3A2B7D9E14");
    static readonly string LogFile = Path.Combine(Path.GetTempPath(), "miniserver.log");
    public static void Log(string s) { try { File.AppendAllText(LogFile, DateTime.Now.ToString("HH:mm:ss.fff") + " [" + System.Diagnostics.Process.GetCurrentProcess().Id + "] " + s + "\r\n"); } catch { } }
    [DllImport("ole32.dll")] static extern int CoRegisterClassObject(ref Guid c, [MarshalAs(UnmanagedType.IUnknown)] object f, uint ctx, uint flags, out uint cookie);
    [DllImport("ole32.dll")] static extern int CoRevokeClassObject(uint cookie);
    [DllImport("ole32.dll")] static extern int OleInitialize(IntPtr r);
    [DllImport("ole32.dll")] static extern int CoInitializeSecurity(IntPtr sd, int n, IntPtr a, IntPtr r, int authn, int imp, IntPtr auth, int caps, IntPtr r2);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args)
    {
        string opts = string.Join(" ", args).ToLowerInvariant();
        Log("started: " + string.Join(" ", args));
        if (opts.Contains("dpi")) { SetProcessDPIAware(); Log("dpi aware"); }
        if (opts.Contains("ole")) Log("OleInitialize " + OleInitialize(IntPtr.Zero).ToString("X"));
        if (opts.Contains("sec")) Log("CoInitializeSecurity " + CoInitializeSecurity(IntPtr.Zero, -1, IntPtr.Zero, IntPtr.Zero, 1, 3, IntPtr.Zero, 0, IntPtr.Zero).ToString("X"));
        if (opts.Contains("ui")) { var c = new Control(); c.CreateControl(); var h = c.Handle; Log("control"); }
        Guid g = CLSID; foreach (var a in args) { Guid x; if (Guid.TryParse(a, out x)) g = x; }
        Log((Environment.Is64BitProcess ? "64" : "32") + "-bit process, class " + g.ToString("B")); uint cookie;
        int hr = CoRegisterClassObject(ref g, new Factory(), 4, 1, out cookie);
        Log("CoRegisterClassObject " + hr.ToString("X"));
        var t = new Timer { Interval = 30000 }; t.Tick += (s, e) => Application.ExitThread(); t.Start();
        Application.Run();
        CoRevokeClassObject(cookie); Log("exits");
        return 0;
    }
}
