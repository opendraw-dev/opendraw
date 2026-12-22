// olecheck: a small OLE container that does what Word does with an OpenDraw object, step by step,
// and writes a JSON report. It is a stand-in for Word, not Word itself.
//
//   paste:   OleGetClipboard -> OleQueryCreateFromData -> OleCreateFromData into a compound file
//   show:    OleDraw (from the picture cached in the document, like Word before the server runs)
//   edit:    OleRun -> DoVerb(primary) -> the editor changes the drawing -> SaveObject / OnViewChange
//   save:    OleSave + Commit, close
//   reopen:  OleLoad from the file with no OpenDraw process running -> OleDraw shows the edited picture
//   edit 2:  edit the reopened object again
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Management;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using IDataObject = System.Runtime.InteropServices.ComTypes.IDataObject;
using STATSTG = System.Runtime.InteropServices.ComTypes.STATSTG;

namespace OleCheck
{
    [StructLayout(LayoutKind.Sequential)] public struct SIZEL { public int cx, cy; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int left, top, right, bottom; }

    [ComImport, Guid("0000000b-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IStorage
    {
        [PreserveSig] int CreateStream([MarshalAs(UnmanagedType.LPWStr)] string name, uint mode, uint r1, uint r2, out IStream stm);
        [PreserveSig] int OpenStream([MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr r1, uint mode, uint r2, out IStream stm);
        [PreserveSig] int CreateStorage([MarshalAs(UnmanagedType.LPWStr)] string name, uint mode, uint r1, uint r2, out IStorage stg);
        [PreserveSig] int OpenStorage([MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr prio, uint mode, IntPtr excl, uint r, out IStorage stg);
        [PreserveSig] int CopyTo(uint ciid, IntPtr rgiid, IntPtr snb, IStorage dest);
        [PreserveSig] int MoveElementTo([MarshalAs(UnmanagedType.LPWStr)] string name, IStorage dest, [MarshalAs(UnmanagedType.LPWStr)] string newName, uint flags);
        [PreserveSig] int Commit(uint flags);
        [PreserveSig] int Revert();
        [PreserveSig] int EnumElements(uint r1, IntPtr r2, uint r3, out IEnumSTATSTG e);
        [PreserveSig] int DestroyElement([MarshalAs(UnmanagedType.LPWStr)] string name);
        [PreserveSig] int RenameElement([MarshalAs(UnmanagedType.LPWStr)] string oldName, [MarshalAs(UnmanagedType.LPWStr)] string newName);
        [PreserveSig] int SetElementTimes([MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr c, IntPtr a, IntPtr m);
        [PreserveSig] int SetClass(ref Guid clsid);
        [PreserveSig] int SetStateBits(uint bits, uint mask);
        [PreserveSig] int Stat(out STATSTG st, uint flag);
    }
    [ComImport, Guid("0000000d-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IEnumSTATSTG
    {
        [PreserveSig] int Next(uint celt, [Out, MarshalAs(UnmanagedType.LPArray)] STATSTG[] rgelt, out uint fetched);
        [PreserveSig] int Skip(uint celt);
        [PreserveSig] int Reset();
        [PreserveSig] int Clone(out IEnumSTATSTG e);
    }
    [ComImport, Guid("0000010a-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IPersistStorage
    {
        [PreserveSig] int GetClassID(out Guid clsid);
        [PreserveSig] int IsDirty();
        [PreserveSig] int InitNew(IStorage stg);
        [PreserveSig] int Load(IStorage stg);
        [PreserveSig] int Save(IStorage stg, [MarshalAs(UnmanagedType.Bool)] bool sameAsLoad);
        [PreserveSig] int SaveCompleted(IStorage stg);
        [PreserveSig] int HandsOffStorage();
    }
    [ComImport, Guid("00000118-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleClientSite
    {
        [PreserveSig] int SaveObject();
        [PreserveSig] int GetMoniker(uint assign, uint which, out IntPtr mk);
        [PreserveSig] int GetContainer(out IntPtr c);
        [PreserveSig] int ShowObject();
        [PreserveSig] int OnShowWindow([MarshalAs(UnmanagedType.Bool)] bool show);
        [PreserveSig] int RequestNewObjectLayout();
    }
    [ComImport, Guid("00000112-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleObject
    {
        [PreserveSig] int SetClientSite(IOleClientSite site);
        [PreserveSig] int GetClientSite(out IOleClientSite site);
        [PreserveSig] int SetHostNames([MarshalAs(UnmanagedType.LPWStr)] string app, [MarshalAs(UnmanagedType.LPWStr)] string obj);
        [PreserveSig] int Close(uint saveOption);
        [PreserveSig] int SetMoniker(uint which, IntPtr mk);
        [PreserveSig] int GetMoniker(uint assign, uint which, out IntPtr mk);
        [PreserveSig] int InitFromData(IDataObject d, [MarshalAs(UnmanagedType.Bool)] bool creation, uint r);
        [PreserveSig] int GetClipboardData(uint r, out IDataObject d);
        [PreserveSig] int DoVerb(int verb, IntPtr msg, IOleClientSite site, int lindex, IntPtr hwnd, ref RECT rect);
        [PreserveSig] int EnumVerbs(out IntPtr e);
        [PreserveSig] int Update();
        [PreserveSig] int IsUpToDate();
        [PreserveSig] int GetUserClassID(out Guid clsid);
        [PreserveSig] int GetUserType(uint form, out IntPtr name);
        [PreserveSig] int SetExtent(uint aspect, ref SIZEL size);
        [PreserveSig] int GetExtent(uint aspect, out SIZEL size);
        [PreserveSig] int Advise(IAdviseSink sink, out int conn);
        [PreserveSig] int Unadvise(int conn);
        [PreserveSig] int EnumAdvise(out IntPtr e);
        [PreserveSig] int GetMiscStatus(uint aspect, out uint status);
        [PreserveSig] int SetColorScheme(IntPtr pal);
    }
    [ComImport, Guid("0000010d-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IViewObject
    {
        [PreserveSig] int Draw(uint aspect, int lindex, IntPtr pvAspect, IntPtr ptd, IntPtr hdcTarget, IntPtr hdcDraw, IntPtr bounds, IntPtr wBounds, IntPtr cont, IntPtr contArg);
        [PreserveSig] int GetColorSet(uint aspect, int lindex, IntPtr pvAspect, IntPtr ptd, IntPtr hicTarget, out IntPtr colors);
        [PreserveSig] int Freeze(uint aspect, int lindex, IntPtr pvAspect, out uint freeze);
        [PreserveSig] int Unfreeze(uint freeze);
        [PreserveSig] int SetAdvise(uint aspects, uint advf, IAdviseSink sink);
        [PreserveSig] int GetAdvise(out uint aspects, out uint advf, out IAdviseSink sink);
    }

    static class N
    {
        [DllImport("ole32.dll")] public static extern int OleInitialize(IntPtr r);
        [DllImport("ole32.dll")] public static extern int OleGetClipboard(out IDataObject d);
        [DllImport("ole32.dll")] public static extern int OleQueryCreateFromData(IDataObject d);
        [DllImport("ole32.dll")] public static extern int OleCreateFromData(IDataObject d, ref Guid riid, uint render, IntPtr fmt, IOleClientSite site, IStorage stg, out IntPtr obj);
        [DllImport("ole32.dll")] public static extern int OleRun(IntPtr unk);
        [DllImport("ole32.dll")] public static extern int OleDraw(IntPtr unk, uint aspect, IntPtr hdc, ref RECT r);
        [DllImport("ole32.dll")] public static extern int OleSave(IPersistStorage ps, IStorage stg, [MarshalAs(UnmanagedType.Bool)] bool same);
        [DllImport("ole32.dll")] public static extern int OleLoad(IStorage stg, ref Guid riid, IOleClientSite site, out IntPtr obj);
        [DllImport("ole32.dll")] public static extern int OleSetContainedObject(IntPtr unk, [MarshalAs(UnmanagedType.Bool)] bool contained);
        [DllImport("ole32.dll")] public static extern int OleIsRunning(IntPtr obj);
        [DllImport("ole32.dll", CharSet = CharSet.Unicode)] public static extern int StgCreateDocfile(string name, uint mode, uint r, out IStorage stg);
        [DllImport("ole32.dll", CharSet = CharSet.Unicode)] public static extern int StgOpenStorage(string name, IntPtr prio, uint mode, IntPtr excl, uint r, out IStorage stg);
        [DllImport("ole32.dll")] public static extern int ReadClassStg(IStorage stg, out Guid clsid);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClipboardFormatName(uint f, StringBuilder sb, int n);
        [DllImport("ole32.dll")] public static extern int CoCreateInstance(ref Guid clsid, IntPtr outer, uint ctx, ref Guid iid, out IntPtr obj);
        [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
        [DllImport("user32.dll")] static extern IntPtr GetThreadDesktop(int tid);
        [DllImport("kernel32.dll")] static extern int GetCurrentThreadId();
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int index, StringBuilder sb, int len, out int needed);
        static string ObjName(IntPtr h) { var sb = new StringBuilder(256); int n; return h != IntPtr.Zero && GetUserObjectInformation(h, 2, sb, 512, out n) ? sb.ToString() : "?"; }
        public static string Desktop() { return ObjName(GetProcessWindowStation()) + "\\" + ObjName(GetThreadDesktop(GetCurrentThreadId())); }
        public const uint STGM_RW = 2, STGM_SHARE_EXCL = 0x10, STGM_CREATE = 0x1000, STGM_TRANSACTED = 0x10000;
    }

    // Word's site and sinks are ordinary apartment objects; these behave the same way
    [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
    public class Site : StandardOleMarshalObject, IOleClientSite, IAdviseSink
    {
        public int saveObject, showObject, shown, hidden, viewChange, dataChange, saves, closes;
        public Func<int> OnSaveObject;
        public int SaveObject() { saveObject++; P.Log("site: SaveObject"); return OnSaveObject != null ? OnSaveObject() : 0; }
        public int GetMoniker(uint a, uint w, out IntPtr mk) { mk = IntPtr.Zero; return unchecked((int)0x80004001); }
        public int GetContainer(out IntPtr c) { c = IntPtr.Zero; return unchecked((int)0x80004002); }
        public int ShowObject() { showObject++; P.Log("site: ShowObject"); return 0; }
        public int OnShowWindow(bool show) { if (show) shown++; else hidden++; P.Log("site: OnShowWindow " + show); return 0; }
        public int RequestNewObjectLayout() { return unchecked((int)0x80004001); }
        public void OnDataChange(ref FORMATETC f, ref STGMEDIUM m) { dataChange++; P.Log("sink: OnDataChange"); }
        public void OnViewChange(int aspect, int index) { viewChange++; P.Log("sink: OnViewChange " + aspect); }
        public void OnRename(IMoniker m) { }
        public void OnSave() { saves++; P.Log("sink: OnSave"); }
        public void OnClose() { closes++; P.Log("sink: OnClose"); }
    }

    static class P
    {
        static string helper, editor, sample, outDir, label, mode, startup;
        internal static string OutDir => outDir; internal static string Label => label;
        static readonly List<string> steps = new List<string>();
        static int fails;
        static Form form;
        static string curStep = "start"; static DateTime deadline = DateTime.MaxValue;
        static readonly Guid CLSID = new Guid("7A3C2E51-9D4B-4F7E-B1C6-2E8F5A9D0C31");
        static Guid IID_IOleObject = new Guid("00000112-0000-0000-C000-000000000046");
        static readonly Stopwatch clock = Stopwatch.StartNew();

        public static void Log(string s) { try { File.AppendAllText(Path.Combine(outDir, label + ".trace.txt"), clock.ElapsedMilliseconds.ToString().PadLeft(7) + " ms  " + s + "\r\n"); } catch { } }
        static string Esc(string s) { var o = new StringBuilder(); foreach (char c in s ?? "") { if (c == '"' || c == '\\') o.Append('\\').Append(c); else if (c < 32 || c > 126) o.Append("\\u" + ((int)c).ToString("x4")); else o.Append(c); } return o.ToString(); }
        internal static void Step(string name, bool ok, long ms, string detail)
        {
            if (!ok) fails++;
            steps.Add("{\"step\":\"" + Esc(name) + "\",\"ok\":" + (ok ? "true" : "false") + ",\"ms\":" + ms + ",\"detail\":\"" + Esc(detail) + "\"}");
            Log((ok ? "PASS " : "FAIL ") + name + " (" + ms + " ms) " + detail);
            Write(null);
        }
        static void Write(string hung)
        {
            var sb = new StringBuilder("{\"label\":\"" + Esc(label) + "\",\"mode\":\"" + Esc(mode) + "\",\"startup\":\"" + Esc(startup) + "\",\"bits\":" + (IntPtr.Size * 8) +
                ",\"os\":\"" + Esc(Environment.OSVersion.VersionString) + "\",\"fails\":" + fails + (hung != null ? ",\"hung\":\"" + Esc(hung) + "\"" : "") + ",\"steps\":[\n" + string.Join(",\n", steps) + "\n]}");
            try { File.WriteAllText(Path.Combine(outDir, label + ".json"), sb.ToString()); } catch { }
        }
        internal static string H(int hr) { return "0x" + hr.ToString("X8"); }
        internal static void Limit(string step, int seconds) { curStep = step; deadline = DateTime.Now.AddSeconds(seconds); }
        internal static void Pump(int ms, Func<bool> done = null)
        {
            var end = DateTime.Now.AddMilliseconds(ms);
            while (DateTime.Now < end) { Application.DoEvents(); if (done != null && done()) return; Thread.Sleep(20); }
        }
        internal static List<string> Procs(string name)
        {
            var r = new List<string>();
            try
            {
                using (var s = new ManagementObjectSearcher("SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name='" + name + "'"))
                    foreach (ManagementObject o in s.Get()) r.Add(o["ProcessId"] + ": " + (o["CommandLine"] as string ?? "").Replace(Path.GetDirectoryName(helper) ?? "\u0001", "."));
            }
            catch (Exception e) { r.Add("? " + e.Message); }
            return r;
        }
        internal static void KillServers()
        {
            foreach (var p in Process.GetProcessesByName("opendraw-ole")) { try { p.Kill(); p.WaitForExit(3000); } catch { } }
        }
        internal static int Run(string exe, string args, int waitMs, out string stdout)
        {
            var p = Process.Start(new ProcessStartInfo(exe, args) { UseShellExecute = false, RedirectStandardOutput = true, CreateNoWindow = true });
            var sb = new StringBuilder(); p.OutputDataReceived += (s, e) => { if (e.Data != null) lock (sb) sb.AppendLine(e.Data); }; p.BeginOutputReadLine();
            bool done = p.WaitForExit(waitMs); lock (sb) stdout = sb.ToString().Trim();
            return done ? p.ExitCode : -999;
        }

        // draws the object the way Word paints it and reports how much of the picture is ink
        static string Draw(IntPtr unk, string file, out int ink, out uint hash)
        {
            ink = 0; hash = 0;
            var ole = (IOleObject)Marshal.GetObjectForIUnknown(unk);
            SIZEL sz; int ehr = ole.GetExtent(1, out sz);
            int w = Math.Max(40, Math.Min(1600, sz.cx * 96 / 2540)), h = Math.Max(40, Math.Min(1600, sz.cy * 96 / 2540));
            using (var bmp = new Bitmap(w, h, PixelFormat.Format32bppRgb))
            {
                int hr;
                using (var g = Graphics.FromImage(bmp))
                {
                    g.Clear(Color.White); IntPtr hdc = g.GetHdc();
                    var r = new RECT { right = w, bottom = h }; hr = N.OleDraw(unk, 1, hdc, ref r); g.ReleaseHdc(hdc);
                }
                bmp.Save(Path.Combine(outDir, label + "." + file + ".png"), ImageFormat.Png);
                uint hs = 2166136261;
                for (int y = 0; y < h; y += 2) for (int x = 0; x < w; x += 2) { var c = bmp.GetPixel(x, y); if (c.R < 200 || c.G < 200 || c.B < 200) ink++; hs = (hs ^ (uint)(c.ToArgb() & 0xFFFFFF)) * 16777619; }
                hash = hs;
                return "OleDraw " + H(hr) + ", GetExtent " + H(ehr) + " " + sz.cx + "x" + sz.cy + " HIMETRIC = " + w + "x" + h + " px, ink " + ink;
            }
        }
        static string Streams(IStorage stg, out string json)
        {
            json = null; var names = new List<string>();
            IEnumSTATSTG e; if (stg.EnumElements(0, IntPtr.Zero, 0, out e) != 0) return "?";
            var a = new STATSTG[1]; uint got;
            while (e.Next(1, a, out got) == 0 && got == 1)
            {
                names.Add(a[0].pwcsName.Replace("\u0001", "\\1").Replace("\u0002", "\\2").Replace("\u0003", "\\3") + "(" + a[0].cbSize + ")");
                if (a[0].type == 2 && (a[0].pwcsName == "ZMDraw" || a[0].pwcsName.IndexOf("json", StringComparison.OrdinalIgnoreCase) >= 0))
                {
                    IStream s; if (stg.OpenStream(a[0].pwcsName, IntPtr.Zero, 0x10, 0, out s) == 0)
                    {
                        var buf = new byte[a[0].cbSize]; IntPtr rd = Marshal.AllocHGlobal(8); s.Read(buf, buf.Length, rd); Marshal.FreeHGlobal(rd);
                        json = Encoding.UTF8.GetString(buf); Marshal.ReleaseComObject(s);
                    }
                }
            }
            Marshal.ReleaseComObject(e);
            return string.Join(", ", names);
        }

        // one edit: OleRun, DoVerb, wait for the editor and for the object to report the change
        static void Edit(string tag, IntPtr unk, IOleObject ole, IPersistStorage ps, IStorage stg, Site site, int editNo)
        {
            Environment.SetEnvironmentVariable("OLETEST_EDIT", editNo.ToString());
            Limit("run" + tag, 90);
            var sw = Stopwatch.StartNew(); int hr = N.OleRun(unk); long ms = sw.ElapsedMilliseconds;
            Step("run" + tag, hr >= 0 && ms < 10000, ms, "OleRun " + H(hr) + ", servers: " + string.Join(" | ", Procs("opendraw-ole.exe").Where(x => x.Contains("mbedding"))));
            if (hr < 0) return;
            int sv0 = site.saveObject, vc0 = site.viewChange, dc0 = site.dataChange, cl0 = site.closes;
            Limit("doverb" + tag, 60);
            var rc = new RECT { right = 200, bottom = 100 };
            sw.Restart(); hr = ole.DoVerb(0 /*OLEIVERB_PRIMARY*/, IntPtr.Zero, site, 0, form.Handle, ref rc); ms = sw.ElapsedMilliseconds;
            Step("doverb" + tag, hr >= 0 && ms < 5000, ms, "DoVerb " + H(hr));
            if (hr < 0) return;
            Limit("editor" + tag, 60);
            sw.Restart(); bool started = false;
            Pump(20000, () => started = Process.GetProcessesByName("OpenDraw").Length > 0 || File.Exists(Marks) && ReadShared(Marks).Contains("editor started"));
            Step("editor_opens" + tag, started, sw.ElapsedMilliseconds, "editor process seen; site.OnShowWindow(true) x" + site.shown);
            Pump(25000, () => site.saveObject > sv0 && site.viewChange > vc0);
            Pump(1500);
            Step("change_reported" + tag, site.saveObject > sv0 || site.viewChange > vc0, sw.ElapsedMilliseconds,
                "SaveObject +" + (site.saveObject - sv0) + ", OnViewChange +" + (site.viewChange - vc0) + ", OnDataChange +" + (site.dataChange - dc0) + ", OnClose +" + (site.closes - cl0) + ", OnShowWindow(false) x" + site.hidden);
            int ink; uint hash; string d = Draw(unk, "edited" + tag, out ink, out hash);
            Step("shows_edit" + tag, ink > 0 && hash != firstHash, 0, d + (hash == firstHash ? " (same picture as before the edit)" : ""));
            lastHash = hash;
        }
        static uint firstHash, lastHash;
        internal static string ReadShared(string f) { try { using (var fs = new FileStream(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) using (var r = new StreamReader(fs)) return r.ReadToEnd(); } catch { return ""; } }
        internal static string Marks => Path.Combine(outDir, label + ".editor.txt");

        [STAThread]
        static int Main(string[] args)
        {
            for (int i = 0; i < args.Length - 1; i++)
                switch (args[i]) { case "--helper": helper = args[i + 1]; break; case "--editor": editor = args[i + 1]; break; case "--sample": sample = args[i + 1]; break; case "--out": outDir = args[i + 1]; break; case "--label": label = args[i + 1]; break; case "--mode": mode = args[i + 1]; break; case "--startup": startup = args[i + 1]; break; case "--mini": mini = args[i + 1]; break; }
            Directory.CreateDirectory(outDir); label = label ?? "run"; mode = mode ?? "sta2"; startup = startup ?? "ondemand";
            Environment.SetEnvironmentVariable("OLETEST_MARKS", Marks);
            new Thread(() => { while (true) { Thread.Sleep(500); if (DateTime.Now > deadline) { Log("HUNG in " + curStep); Write(curStep); Environment.Exit(3); } } }) { IsBackground = true }.Start();
            N.OleInitialize(IntPtr.Zero);
            form = new Form { Text = "olecheck " + label, Width = 400, Height = 300, ShowInTaskbar = false }; form.Show();
            int mb = Array.IndexOf(args, "--make-bin");
            if (mb >= 0 && mb + 1 < args.Length) { MakeBin(args[mb + 1]); deadline = DateTime.MaxValue; Write(null); KillServers(); return fails == 0 ? 0 : 1; }
            try { if (Array.IndexOf(args, "--wordpad") >= 0) Pad.Steps(helper, sample, outDir, label); else Steps(); } catch (Exception e) { Step("exception", false, 0, curStep + ": " + e); }
            deadline = DateTime.MaxValue; Write(null);
            // leave nothing running: the runner waits for every process this one started (the background server too)
            KillServers();
            return fails == 0 ? 0 : 1;
        }

        internal static Process Setup()
        {
            string so;
            // setup: register the helper with the stand-in editor, choose the server style
            KillServers();
            using (var k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(@"Software\ZMDraw")) { k.SetValue("OleServerMode", mode); k.SetValue("OleStartup", startup == "persist" ? "persist" : ""); }
            Limit("register", 60);
            int rc = Run(helper, "--register \"" + editor + "\"", 30000, out so);
            if (startup == "hklm") { Run(helper, "--unregister", 30000, out so); rc = Run(helper, "--register-machine \"" + editor + "\"", 30000, out so); }
            if (startup != "persist") using (var k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run")) k.DeleteValue("OpenDrawOle", false);
            Step("register", rc == 0, 0, "exit " + rc + "; mode " + mode + ", startup " + startup + "; client " + (Environment.Is64BitProcess ? "64" : "32") + "-bit, desktop " + N.Desktop());
            ControlLaunch();
            if (startup == "persist")
            {
                Process.Start(new ProcessStartInfo(helper, "-Embedding --persist") { UseShellExecute = false });
                Thread.Sleep(3000);
                Step("persistent_server", Procs("opendraw-ole.exe").Any(x => x.Contains("persist")), 0, string.Join(" | ", Procs("opendraw-ole.exe")));
            }

            // copy, as OpenDraw's Ctrl+C does
            Limit("copy", 60);
            var cp = Process.Start(new ProcessStartInfo(helper, "--copy \"" + sample + "\" --stay") { UseShellExecute = false, RedirectStandardOutput = true, CreateNoWindow = true });
            string line = null; var rd = new Thread(() => { try { line = cp.StandardOutput.ReadLine(); } catch { } }) { IsBackground = true }; rd.Start(); rd.Join(20000);
            Step("copy", line == "OK", 0, "helper said " + (line ?? "nothing"));
            return cp;
        }

        // control: can this machine launch ANY local COM server on demand? WordPad's document class is a
        // classic exe server registered by Windows itself (not on every edition)
        static void ControlLaunch()
        {
            Limit("control_launch", 60);
            Guid wp = new Guid("73FDDC80-AEA9-101A-98A7-00AA00374959"), unk = new Guid("00000000-0000-0000-C000-000000000046");
            int hr = -1; long ms = 0;
            var t = new Thread(() => { var sw = Stopwatch.StartNew(); IntPtr o; hr = N.CoCreateInstance(ref wp, IntPtr.Zero, 4, ref unk, out o); ms = sw.ElapsedMilliseconds; if (o != IntPtr.Zero) Marshal.Release(o); });
            t.SetApartmentState(ApartmentState.MTA); t.IsBackground = true; t.Start();
            bool done = t.Join(45000);
            Step("control_launch_wordpad_server", true, done ? ms : 45000, done ? "CoCreateInstance " + H(hr) : "no answer in 45 s (info only)");
            foreach (var p in Process.GetProcessesByName("wordpad")) try { p.Kill(); } catch { }
            if (mini == null || !Directory.Exists(mini)) return;
            // the smallest .NET server, started by Windows on demand, built three ways: AnyCPU (what the helper was),
            // x64 and x86. Windows reads the exe header to decide the server's bitness; an AnyCPU exe looks 32-bit
            // but runs 64-bit on 64-bit Windows. Each build gets its own class id so nothing is cached between them.
            string[] vs = { "anycpu", "x64", "x86" };
            for (int i = 0; i < vs.Length; i++)
            {
                string exe = Path.Combine(mini, "mini-" + vs[i], "miniserver.exe"); if (!File.Exists(exe)) continue;
                Guid mc = new Guid("5E1D7C3B-2A4F-4B8E-9C61-0F3A2B7D9E1" + i);
                Limit("control_mini", 60);
                using (var k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(@"Software\Classes\CLSID\" + mc.ToString("B") + @"\LocalServer32")) k.SetValue("", "\"" + exe + "\" " + mc.ToString("B"));
                int h = -1; long t2 = 0;
                var th = new Thread(() => { var sw = Stopwatch.StartNew(); IntPtr o; h = N.CoCreateInstance(ref mc, IntPtr.Zero, 4, ref unk, out o); t2 = sw.ElapsedMilliseconds; if (o != IntPtr.Zero) Marshal.Release(o); });
                th.SetApartmentState(ApartmentState.MTA); th.IsBackground = true; th.Start();
                bool ok = th.Join(40000);
                Step("control_mini_" + vs[i], true, ok ? t2 : 40000, ok ? "CoCreateInstance " + H(h) : "no answer in 40 s (info only)");
                foreach (var p in Process.GetProcessesByName("miniserver")) try { p.Kill(); p.WaitForExit(2000); } catch { }
            }
        }

        // writes the embedded object exactly as Word stores it in a .docx (word/embeddings/oleObject1.bin):
        // a compound file whose root storage is the object's storage, filled by OLE itself
        static void MakeBin(string path)
        {
            var cp = Setup();
            IDataObject data; int hr = N.OleGetClipboard(out data);
            try { File.Delete(path); } catch { }
            IStorage stg; hr = N.StgCreateDocfile(path, N.STGM_RW | N.STGM_SHARE_EXCL | N.STGM_CREATE, 0, out stg);
            var site = new Site(); IntPtr unk;
            hr = N.OleCreateFromData(data, ref IID_IOleObject, 1 /*OLERENDER_DRAW*/, IntPtr.Zero, site, stg, out unk);
            Guid cls; N.ReadClassStg(stg, out cls);
            Step("bin_object", hr >= 0 && cls == CLSID, 0, "OleCreateFromData " + H(hr) + ", class " + cls.ToString("B"));
            if (hr < 0) return;
            var ole = (IOleObject)Marshal.GetObjectForIUnknown(unk); var ps = (IPersistStorage)ole;
            int h1 = N.OleSave(ps, stg, true); ps.SaveCompleted(null); ole.Close(1 /*OLECLOSE_NOSAVE*/); stg.Commit(0);
            Marshal.ReleaseComObject(ole); Marshal.Release(unk); Marshal.ReleaseComObject(stg); GC.Collect(); GC.WaitForPendingFinalizers();
            string json; IStorage s2; N.StgOpenStorage(path, IntPtr.Zero, N.STGM_RW | N.STGM_SHARE_EXCL, IntPtr.Zero, 0, out s2);
            string names = Streams(s2, out json); Marshal.ReleaseComObject(s2);
            Step("bin_saved", h1 >= 0 && json != null, 0, "OleSave " + H(h1) + "; " + names + ", " + new FileInfo(path).Length + " bytes");
            try { cp.Kill(); } catch { }
        }

        static string mini;
        static void Steps()
        {
            var cp = Setup();

            // paste, as Word does
            Limit("paste", 60);
            IDataObject data; int hr = N.OleGetClipboard(out data);
            var fmts = new List<string>();
            if (hr >= 0)
            {
                var en = data.EnumFormatEtc(DATADIR.DATADIR_GET); var f = new FORMATETC[1]; var got = new int[1];
                while (en.Next(1, f, got) == 0 && got[0] == 1) { var sb = new StringBuilder(128); string nm = N.GetClipboardFormatName((uint)(ushort)f[0].cfFormat, sb, 128) > 0 ? sb.ToString() : "cf" + (ushort)f[0].cfFormat; fmts.Add(nm + "/" + f[0].tymed); }
            }
            Step("clipboard", hr >= 0 && fmts.Any(x => x.StartsWith("Embed Source")), 0, H(hr) + " " + string.Join(", ", fmts));
            hr = N.OleQueryCreateFromData(data);
            Step("can_create_object", hr == 0, 0, "OleQueryCreateFromData " + H(hr) + " (0 = an embedded object, 0x00040011 = only a picture)");

            string file = Path.Combine(outDir, label + ".doc.stg");
            IStorage root; hr = N.StgCreateDocfile(file, N.STGM_RW | N.STGM_SHARE_EXCL | N.STGM_CREATE, 0, out root);
            IStorage stg; root.CreateStorage("_1001", N.STGM_RW | N.STGM_SHARE_EXCL | N.STGM_CREATE, 0, 0, out stg);
            var site = new Site();
            var sw = Stopwatch.StartNew(); IntPtr unk;
            hr = N.OleCreateFromData(data, ref IID_IOleObject, 1 /*OLERENDER_DRAW*/, IntPtr.Zero, site, stg, out unk);
            long ms = sw.ElapsedMilliseconds;
            Guid cls; N.ReadClassStg(stg, out cls);
            Step("paste_object", hr >= 0 && cls == CLSID && ms < 5000, ms, "OleCreateFromData " + H(hr) + ", class " + cls.ToString("B") + ", servers running: " + Procs("opendraw-ole.exe").Count(x => x.Contains("mbedding")));
            if (hr < 0) return;
            var ole = (IOleObject)Marshal.GetObjectForIUnknown(unk); var ps = (IPersistStorage)ole;
            N.OleSetContainedObject(unk, true); ole.SetHostNames("Microsoft Word", "Document"); int conn; ole.Advise(site, out conn);
            try { ((IViewObject)ole).SetAdvise(1, 0, site); } catch (Exception e) { Log("SetAdvise " + e.Message); }
            site.OnSaveObject = () => { int h1 = N.OleSave(ps, stg, true); int h2 = ps.SaveCompleted(null); Log("container: OleSave " + H(h1) + " SaveCompleted " + H(h2)); return h1; };

            int ink; uint hash; string d = Draw(unk, "pasted", out ink, out hash); firstHash = hash;
            Step("shows_picture", ink > 0, 0, d);

            // edit by double-click
            Edit("", unk, ole, ps, stg, site, 1);

            // save and close like Word
            Limit("save", 60);
            sw.Restart(); int h3 = N.OleSave(ps, stg, true); ps.SaveCompleted(null); int h4 = ole.Close(0 /*OLECLOSE_SAVEIFDIRTY*/); stg.Commit(0); root.Commit(0); ms = sw.ElapsedMilliseconds;
            Step("save_close", h3 >= 0 && h4 >= 0 && ms < 10000, ms, "OleSave " + H(h3) + ", Close " + H(h4));
            Marshal.ReleaseComObject(ole); Marshal.Release(unk); Marshal.ReleaseComObject(stg); Marshal.ReleaseComObject(root); GC.Collect(); GC.WaitForPendingFinalizers();
            try { cp.Kill(); } catch { }

            // reopen with no OpenDraw process: the picture must come from the document
            Limit("reopen", 60);
            Pump(2500); KillServers(); Pump(500);
            // like a new Windows session: with persist, the login Run entry starts the background server again
            if (startup == "persist") { Process.Start(new ProcessStartInfo(helper, "-Embedding --persist") { UseShellExecute = false }); Pump(3000); }
            hr = N.StgOpenStorage(file, IntPtr.Zero, N.STGM_RW | N.STGM_SHARE_EXCL, IntPtr.Zero, 0, out root);
            root.OpenStorage("_1001", IntPtr.Zero, N.STGM_RW | N.STGM_SHARE_EXCL, IntPtr.Zero, 0, out stg);
            string json; string names = Streams(stg, out json);
            Step("document_streams", json != null && json.Contains("\"edited\":1"), 0, names + "; drawing " + (json == null ? "missing" : json.Contains("\"edited\":1") ? "is the edited one" : "is NOT the edited one: " + json.Substring(0, Math.Min(80, json.Length))));
            var site2 = new Site();
            sw.Restart(); hr = N.OleLoad(stg, ref IID_IOleObject, site2, out unk); ms = sw.ElapsedMilliseconds;
            Step("reopen_object", hr >= 0 && ms < 5000, ms, "OleLoad " + H(hr) + ", servers running: " + Procs("opendraw-ole.exe").Count(x => x.Contains("mbedding")));
            if (hr < 0) return;
            ole = (IOleObject)Marshal.GetObjectForIUnknown(unk); ps = (IPersistStorage)ole;
            N.OleSetContainedObject(unk, true); ole.SetHostNames("Microsoft Word", "Document"); ole.Advise(site2, out conn);
            try { ((IViewObject)ole).SetAdvise(1, 0, site2); } catch { }
            site2.OnSaveObject = () => { int h1 = N.OleSave(ps, stg, true); ps.SaveCompleted(null); return h1; };
            d = Draw(unk, "reopened", out ink, out hash);
            Step("reopen_shows_edit", ink > 0 && hash == lastHash, 0, d + (hash == lastHash ? " (same as after the edit)" : " (differs from the picture after the edit)"));
            firstHash = hash;

            // second edit of the reopened object
            Edit("2", unk, ole, ps, stg, site2, 2);
            Limit("save2", 60);
            h3 = N.OleSave(ps, stg, true); ps.SaveCompleted(null); h4 = ole.Close(0); stg.Commit(0); root.Commit(0);
            Streams(stg, out json);
            Step("save_after_second_edit", h3 >= 0 && h4 >= 0 && json != null && json.Contains("\"edited\":2"), 0, "OleSave " + H(h3) + ", Close " + H(h4) + ", drawing " + (json != null && json.Contains("\"edited\":2") ? "is the second edit" : "not updated"));
            Marshal.ReleaseComObject(ole); Marshal.Release(unk);
            Pump(3000);
            Step("servers_left", true, 0, string.Join(" | ", Procs("opendraw-ole.exe")));
            PicTest.Steps(helper, sample);
        }
    }

    // WordPad is a real OLE container that ships with Windows (up to Windows 11 23H2 / Server 2022).
    // This drives it with the keyboard and mouse: paste, double-click, save as RTF, and checks the file.
    static class Pad
    {
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
        [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
        [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string cls, string title);
        [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder sb, int n);
        delegate bool EnumProc(IntPtr h, IntPtr l);
        [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, EnumProc f, IntPtr l);
        [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
        [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
        [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder sb, int n);

        [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint RegisterClipboardFormat(string s);
        [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr h);
        [DllImport("user32.dll")] static extern bool CloseClipboard();
        [DllImport("user32.dll")] static extern uint EnumClipboardFormats(uint f);
        static string outDir, label;
        static string ClipFormats()
        {
            var l = new List<string>(); if (!OpenClipboard(IntPtr.Zero)) return "?";
            try { uint f = 0; while ((f = EnumClipboardFormats(f)) != 0) { var sb = new StringBuilder(128); l.Add(N.GetClipboardFormatName(f, sb, 128) > 0 ? sb.ToString() : "cf" + f); } } finally { CloseClipboard(); }
            return string.Join(", ", l);
        }
        // where the pasted drawing is: the box around the dark pixels inside the edit area (screen coordinates)
        static Rectangle Ink(RECT r)
        {
            int w = r.right - r.left, h = r.bottom - r.top; int x0 = int.MaxValue, y0 = int.MaxValue, x1 = -1, y1 = -1;
            using (var bmp = new Bitmap(w, h))
            {
                using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(r.left, r.top, 0, 0, new Size(w, h));
                for (int y = 4; y < h - 4; y += 2) for (int x = 4; x < w - 24; x += 2) { var c = bmp.GetPixel(x, y); if (c.R + c.G + c.B < 300) { x0 = Math.Min(x0, x); y0 = Math.Min(y0, y); x1 = Math.Max(x1, x); y1 = Math.Max(y1, y); } }
            }
            return x1 < 0 ? Rectangle.Empty : new Rectangle(r.left + x0, r.top + y0, x1 - x0, y1 - y0);
        }
        static string Rtf(string text) => "\\objemb " + text.Contains("\\objemb") + ", ZMDraw class " + text.Contains("ZMDraw.Document") + ", pictures " + (text.Split(new[] { "\\pict" }, StringSplitOptions.None).Length - 1);
        static void Save(IntPtr main, string path, bool dialog)
        {
            try { File.Delete(path); } catch { }
            // a real click on the title bar makes WordPad the foreground window again (SetForegroundWindow alone
            // is refused after another program, the editor, had the focus)
            RECT wr; if (GetWindowRect(main, out wr)) { SetCursorPos(wr.left + (wr.right - wr.left) / 2, wr.top + 12); Thread.Sleep(100); mouse_event(2, 0, 0, 0, UIntPtr.Zero); mouse_event(4, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(300); }
            SetForegroundWindow(main); Thread.Sleep(300);
            // WordPad is an MFC program: File > Save is command ID_FILE_SAVE (0xE103), which needs no keyboard focus
            if (!dialog) PostMessage(main, 0x0111 /*WM_COMMAND*/, (IntPtr)0xE103, IntPtr.Zero); else SendKeys.SendWait("^s");
            P.Pump(2500);
            // WordPad asks again with Save As when the file it came from is gone: answer it with the same path
            var sa = FindWindow("#32770", "Save As");
            if (!dialog && sa != IntPtr.Zero) { P.Log("wordpad: Save As came up, typing the path"); SetForegroundWindow(sa); Thread.Sleep(300); dialog = true; }
            if (dialog) { SendKeys.SendWait(path.Replace("+", "{+}").Replace("^", "{^}").Replace("%", "{%}").Replace("~", "{~}").Replace("(", "{(}").Replace(")", "{)}")); Thread.Sleep(300); SendKeys.SendWait("{ENTER}"); }
            P.Pump(8000, () => File.Exists(path) && new FileInfo(path).Length > 0); P.Pump(500);
        }
        static void Shot(string name, IntPtr wnd)
        {
            try
            {
                RECT r; if (wnd == IntPtr.Zero || !GetWindowRect(wnd, out r)) { var b = Screen.PrimaryScreen.Bounds; r = new RECT { left = b.Left, top = b.Top, right = b.Right, bottom = b.Bottom }; }
                int w = Math.Max(10, r.right - r.left), h = Math.Max(10, r.bottom - r.top);
                using (var bmp = new Bitmap(w, h)) { using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(r.left, r.top, 0, 0, new Size(w, h)); bmp.Save(Path.Combine(outDir, label + "." + name + ".png"), ImageFormat.Png); }
            }
            catch (Exception e) { P.Log("shot " + e.Message); }
        }
        static IntPtr Child(IntPtr top, string prefix)
        {
            IntPtr found = IntPtr.Zero;
            EnumChildWindows(top, (h, l) => { var sb = new StringBuilder(64); GetClassName(h, sb, 64); if (sb.ToString().StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) { found = h; return false; } return true; }, IntPtr.Zero);
            return found;
        }
        static List<string> Windows(int pid)
        {
            var r = new List<string>();
            EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == pid && IsWindowVisible(h)) { var t = new StringBuilder(200); GetWindowText(h, t, 200); var c = new StringBuilder(64); GetClassName(h, c, 64); r.Add(c + " \"" + t + "\""); } return true; }, IntPtr.Zero);
            return r;
        }
        static void DoubleClick(int x, int y)
        {
            SetCursorPos(x, y); Thread.Sleep(100);
            for (int i = 0; i < 2; i++) { mouse_event(2, 0, 0, 0, UIntPtr.Zero); mouse_event(4, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(60); }
        }
        static string Hex(string s) { var b = Encoding.ASCII.GetBytes(s); var o = new StringBuilder(); foreach (var x in b) o.Append(x.ToString("x2")); return o.ToString(); }

        public static void Steps(string helper, string sample, string od, string lb)
        {
            outDir = od; label = lb;
            string exe = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Windows NT\Accessories\wordpad.exe");
            if (!File.Exists(exe)) { P.Step("wordpad_installed", false, 0, "WordPad is not on this Windows (" + exe + ")"); return; }
            var cp = P.Setup();
            P.Limit("wordpad_start", 60);
            var wp = Process.Start(exe); wp.WaitForInputIdle(15000); Thread.Sleep(2000); wp.Refresh();
            IntPtr main = wp.MainWindowHandle;
            P.Step("wordpad_start", main != IntPtr.Zero, 0, string.Join(" | ", Windows(wp.Id)));
            SetForegroundWindow(main); Thread.Sleep(500);
            P.Step("clipboard_formats", true, 0, ClipFormats());
            string rtf = Path.Combine(outDir, label + ".rtf");
            // 1) plain Ctrl+V: does WordPad embed an object or paste a picture?
            P.Limit("wordpad_ctrlv", 90);
            var sw = Stopwatch.StartNew(); SendKeys.SendWait("^v"); long ms = sw.ElapsedMilliseconds;
            P.Pump(5000); Shot("wordpad_ctrlv", main);
            Save(main, rtf, true);
            string t1 = File.Exists(rtf) ? File.ReadAllText(rtf) : "";
            P.Step("wordpad_ctrlv_info", true, ms, "Ctrl+V took " + ms + " ms; saved file: " + Rtf(t1) + " (info only: which format WordPad picks by itself)");
            // 1b) WordPad kept a picture: copy that picture from WordPad and let OpenDraw's paste look for the drawing in it
            P.Limit("wordpad_picture_copy_back", 90);
            IntPtr ed0 = Child(main, "RICHEDIT"); SendMessage(ed0, 0x00B1 /*EM_SETSEL*/, IntPtr.Zero, (IntPtr)(-1)); SendMessage(ed0, 0x0301 /*WM_COPY*/, IntPtr.Zero, IntPtr.Zero); P.Pump(1500);
            string wfm = ClipFormats(); var rb = PicTest.ReadBack(helper, "wordpad");
            P.Step("wordpad_picture_copy_back", rb.Contains("drawing found"), 0, "WordPad copied: " + wfm + "; " + rb);
            try { cp.Kill(); } catch { }
            cp = Process.Start(new ProcessStartInfo(helper, "--copy \"" + sample + "\" --stay") { UseShellExecute = false, RedirectStandardOutput = true, CreateNoWindow = true });
            { string l2 = null; var r2 = new Thread(() => { try { l2 = cp.StandardOutput.ReadLine(); } catch { } }) { IsBackground = true }; r2.Start(); r2.Join(20000); P.Log("copied again: " + (l2 ?? "nothing")); }
            // 2) paste the object explicitly (Paste Special > OpenDraw object), as a user would if Ctrl+V gave a picture
            P.Limit("wordpad_paste_object", 90);
            SetForegroundWindow(main); SendKeys.SendWait("^a"); SendKeys.SendWait("{DEL}"); P.Pump(800);
            IntPtr edit = Child(main, "RICHEDIT");
            sw.Restart(); SendMessage(edit, 0x0440 /*EM_PASTESPECIAL*/, (IntPtr)RegisterClipboardFormat("Embed Source"), IntPtr.Zero); ms = sw.ElapsedMilliseconds;
            P.Pump(4000); Shot("wordpad_pasted", main);
            RECT er; GetWindowRect(edit, out er); var box = Ink(er);
            P.Step("wordpad_paste_object", ms < 5000 && !box.IsEmpty, ms, "Paste Special (Embed Source) took " + ms + " ms; drawing at " + box);
            if (box.IsEmpty) return;
            // 3) double-click it
            P.Limit("wordpad_doubleclick", 120);
            var before = File.Exists(P.Marks) ? P.ReadShared(P.Marks) : "";
            sw.Restart(); DoubleClick(box.X + box.Width / 2, box.Y + box.Height / 2);
            P.Pump(30000, () => File.Exists(P.Marks) && P.ReadShared(P.Marks).Length > before.Length && P.ReadShared(P.Marks).Contains("editor: exits"));
            bool opened = File.Exists(P.Marks) && P.ReadShared(P.Marks).Length > before.Length && P.ReadShared(P.Marks).Contains("editor started");
            P.Step("wordpad_doubleclick_opens_editor", opened, sw.ElapsedMilliseconds, "windows now: " + string.Join(" | ", Windows(wp.Id)));
            P.Pump(6000); Shot("wordpad_after_edit", main);
            var busy = Windows(wp.Id).Where(w => w.StartsWith("#32770")).ToList();
            P.Step("wordpad_no_busy_dialog", busy.Count == 0, 0, busy.Count == 0 ? "no dialog" : string.Join(" | ", busy));
            if (busy.Count > 0) { Shot("wordpad_dialog", IntPtr.Zero); SendKeys.SendWait("{ESC}"); P.Pump(2000); }
            // 4) save: the file must hold the object with the edited drawing
            P.Limit("wordpad_save", 60);
            Save(main, rtf, false);
            string text = File.Exists(rtf) ? File.ReadAllText(rtf) : "";
            if (text == "") { P.Log("wordpad: the file was not written"); Shot("wordpad_after_save", IntPtr.Zero); }
            bool edited = text.Replace("\r", "").Replace("\n", "").IndexOf(Hex("\"edited\":1"), StringComparison.OrdinalIgnoreCase) >= 0;
            P.Step("wordpad_saved_object", text.Contains("\\objemb") && text.Contains("ZMDraw.Document"), 0, Rtf(text));
            P.Step("wordpad_saved_edit", edited, 0, edited ? "the saved object holds the edited drawing" : "the edited drawing is not in the saved file");
            try { wp.Kill(); } catch { }
            try { cp.Kill(); } catch { }
            P.Pump(2000);
            P.Step("servers_left", true, 0, string.Join(" | ", P.Procs("opendraw-ole.exe")));
        }
    }

    // copy-back from a picture: the helper hides the drawing in the EMF and the bitmap it puts next to the object.
    // A program that keeps only a picture (Outlook HTML mail) hands back one of those; OpenDraw's paste
    // (opendraw-ole.exe --read-clip) must still find the drawing in it.
    static class PicTest
    {
        [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr h);
        [DllImport("user32.dll")] static extern bool CloseClipboard();
        [DllImport("user32.dll")] static extern bool EmptyClipboard();
        [DllImport("user32.dll")] static extern IntPtr SetClipboardData(uint f, IntPtr h);
        [DllImport("user32.dll")] static extern IntPtr GetClipboardData(uint f);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern uint RegisterClipboardFormat(string s);
        [DllImport("gdi32.dll")] static extern uint GetEnhMetaFileBits(IntPtr h, uint n, byte[] b);
        [DllImport("gdi32.dll")] static extern IntPtr SetEnhMetaFileBits(uint n, byte[] b);
        [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint f, UIntPtr n);
        [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr h);
        [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr h);
        [DllImport("kernel32.dll")] static extern UIntPtr GlobalSize(IntPtr h);
        static IntPtr G(byte[] b) { var h = GlobalAlloc(2, (UIntPtr)b.Length); Marshal.Copy(b, 0, GlobalLock(h), b.Length); GlobalUnlock(h); return h; }
        static byte[] B(IntPtr h) { int n = (int)GlobalSize(h); var b = new byte[n]; Marshal.Copy(GlobalLock(h), b, 0, n); GlobalUnlock(h); return b; }
        static bool Open() { for (int i = 0; i < 20; i++) { if (OpenClipboard(IntPtr.Zero)) return true; Thread.Sleep(100); } return false; }
        public static string ReadBack(string helper, string tag)
        {
            string dir = Path.Combine(Path.GetTempPath(), "pictest-" + tag); string so;
            int rc = P.Run(helper, "--read-clip \"" + dir + "\"", 20000, out so);
            string f = Path.Combine(dir, "clip.json"); string j = File.Exists(f) ? File.ReadAllText(f) : null;
            return "read-clip exit " + rc + (j == null ? ", no drawing" : j.Contains("\"atoms\"") ? ", drawing found (" + j.Length + " chars)" : ", unexpected: " + j.Substring(0, Math.Min(60, j.Length)));
        }
        public static void Steps(string helper, string sample)
        {
            P.Limit("picture_copy_back", 120);
            string so; var cp = Process.Start(new ProcessStartInfo(helper, "--copy \"" + sample + "\" --stay") { UseShellExecute = false, RedirectStandardOutput = true, CreateNoWindow = true });
            string line = null; var rd = new Thread(() => { try { line = cp.StandardOutput.ReadLine(); } catch { } }) { IsBackground = true }; rd.Start(); rd.Join(20000);
            byte[] emf = null, dib = null;
            if (Open()) { try { var he = GetClipboardData(14); if (he != IntPtr.Zero) { uint n = GetEnhMetaFileBits(he, 0, null); emf = new byte[n]; GetEnhMetaFileBits(he, n, emf); } var hd = GetClipboardData(8); if (hd != IntPtr.Zero) dib = B(hd); } finally { CloseClipboard(); } }
            P.Step("picture_formats", emf != null && dib != null, 0, "copy said " + (line ?? "nothing") + "; emf " + (emf == null ? 0 : emf.Length) + " bytes, dib " + (dib == null ? 0 : dib.Length) + " bytes");
            try { cp.Kill(); } catch { }
            if (emf == null || dib == null) return;
            // only the metafile, as Word / Outlook hand back a picture they kept as EMF
            if (Open()) { EmptyClipboard(); SetClipboardData(14, SetEnhMetaFileBits((uint)emf.Length, emf)); CloseClipboard(); }
            var r = ReadBack(helper, "emf"); P.Step("copy_back_emf", r.Contains("drawing found"), 0, r);
            // only the bitmap
            if (Open()) { EmptyClipboard(); SetClipboardData(8, G(dib)); CloseClipboard(); }
            r = ReadBack(helper, "dib"); P.Step("copy_back_dib", r.Contains("drawing found"), 0, r);
            // only a PNG made from the bitmap (a lossless re-encode, as HTML mail stores pictures)
            byte[] png;
            using (var ms = new MemoryStream()) { var bmp = new byte[14 + dib.Length]; bmp[0] = (byte)'B'; bmp[1] = (byte)'M'; BitConverter.GetBytes(bmp.Length).CopyTo(bmp, 2); BitConverter.GetBytes(14 + BitConverter.ToInt32(dib, 0)).CopyTo(bmp, 10); dib.CopyTo(bmp, 14);
                using (var b = new Bitmap(new MemoryStream(bmp))) b.Save(ms, ImageFormat.Png); png = ms.ToArray(); }
            File.WriteAllBytes(Path.Combine(P.OutDir, P.Label + ".hidden.png"), png);
            if (Open()) { EmptyClipboard(); SetClipboardData(RegisterClipboardFormat("PNG"), G(png)); CloseClipboard(); }
            r = ReadBack(helper, "png"); P.Step("copy_back_png", r.Contains("drawing found"), 0, r);
            // a JPEG loses it: then the picture stays a picture (no false drawing)
            using (var ms = new MemoryStream()) { using (var b = new Bitmap(new MemoryStream(png))) b.Save(ms, ImageFormat.Jpeg); if (Open()) { EmptyClipboard(); SetClipboardData(RegisterClipboardFormat("PNG"), G(ms.ToArray())); CloseClipboard(); } }
            r = ReadBack(helper, "jpg"); P.Step("jpeg_stays_picture", r.Contains("no drawing"), 0, r);
        }
    }
}
