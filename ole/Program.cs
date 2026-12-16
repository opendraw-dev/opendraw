// ZM Draw OLE helper for Windows.
// - "opendraw-ole.exe --register <ZM Draw.exe>"  registers ZM Draw drawings as embeddable OLE objects (per user, no admin rights).
// - "opendraw-ole.exe --unregister"               removes the registration.
// - "opendraw-ole.exe --copy <folder>"            puts a drawing on the clipboard as an embedded object + EMF/WMF/DIB/PNG pictures.
// - "opendraw-ole.exe -Embedding"                 started by Word/Outlook (through COM) when the user double-clicks the object.
// Folder layout used by --copy and by editing: doc.json (drawing data), doc.png (picture), doc.size ("cx cy" in 0.01 mm).
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;
using IDataObject = System.Runtime.InteropServices.ComTypes.IDataObject;
using FILETIME = System.Runtime.InteropServices.ComTypes.FILETIME;
using STATSTG = System.Runtime.InteropServices.ComTypes.STATSTG;

namespace ZMOle
{
    static class G
    {
        public const string CLSID_STR = "{7A3C2E51-9D4B-4F7E-B1C6-2E8F5A9D0C31}";
        public static readonly Guid CLSID = new Guid(CLSID_STR);
        public const string PROGID = "ZMDraw.Document.1";
        public const string PROGID_VI = "ZMDraw.Document";
        public const string USERTYPE = "OpenDraw 绘图";
        public const string SHORTTYPE = "OpenDraw";
        public static readonly short CF_EMBEDSOURCE = (short)N.RegisterClipboardFormat("Embed Source");
        public static readonly short CF_OBJDESC = (short)N.RegisterClipboardFormat("Object Descriptor");
        public static readonly short CF_PNG = (short)N.RegisterClipboardFormat("PNG");
        public static readonly short CF_NATIVE = (short)N.RegisterClipboardFormat("ZM Draw");
        public const short CF_METAFILEPICT = 3, CF_DIB = 8, CF_ENHMETAFILE = 14;
        public static void Log(string s)
        {
            try { File.AppendAllText(Path.Combine(Path.GetTempPath(), "opendraw-ole.log"), DateTime.Now.ToString("s") + " " + s + "\r\n"); } catch { }
        }
    }

    // ---------------- native declarations ----------------
    static class N
    {
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern uint RegisterClipboardFormat(string s);
        [DllImport("ole32.dll")] public static extern int OleInitialize(IntPtr r);
        [DllImport("ole32.dll")] public static extern void OleUninitialize();
        [DllImport("ole32.dll")] public static extern int OleSetClipboard(IDataObject d);
        [DllImport("ole32.dll")] public static extern int OleFlushClipboard();
        [DllImport("ole32.dll")] public static extern int CoRegisterClassObject(ref Guid clsid, [MarshalAs(UnmanagedType.IUnknown)] object unk, uint ctx, uint flags, out uint cookie);
        [DllImport("ole32.dll")] public static extern int CoRevokeClassObject(uint cookie);
        [DllImport("ole32.dll")] public static extern int CoDisconnectObject([MarshalAs(UnmanagedType.IUnknown)] object unk, uint r);
        [DllImport("ole32.dll")] public static extern int CreateOleAdviseHolder(out IOleAdviseHolder h);
        [DllImport("ole32.dll")] public static extern int CreateDataAdviseHolder(out IDataAdviseHolder h);
        [DllImport("ole32.dll")] public static extern int WriteClassStg(IStorage stg, ref Guid clsid);
        [DllImport("ole32.dll", CharSet = CharSet.Unicode)] public static extern int WriteFmtUserTypeStg(IStorage stg, short cf, string userType);
        [DllImport("ole32.dll")] public static extern int CreateILockBytesOnHGlobal(IntPtr h, bool del, out IntPtr lockBytes);
        [DllImport("ole32.dll")] public static extern int StgCreateDocfileOnILockBytes(IntPtr lockBytes, uint mode, uint reserved, out IStorage stg);
        [DllImport("ole32.dll")] public static extern void ReleaseStgMedium(ref STGMEDIUM m);
        [DllImport("shell32.dll")] public static extern int SHCreateStdEnumFmtEtc(uint n, [In] FORMATETC[] f, out IEnumFORMATETC e);
        [DllImport("kernel32.dll")] public static extern IntPtr GlobalAlloc(uint flags, UIntPtr size);
        [DllImport("kernel32.dll")] public static extern IntPtr GlobalLock(IntPtr h);
        [DllImport("kernel32.dll")] public static extern bool GlobalUnlock(IntPtr h);
        [DllImport("gdi32.dll")] public static extern uint GetWinMetaFileBits(IntPtr hemf, uint cb, [Out] byte[] buf, int mapMode, IntPtr hdcRef);
        [DllImport("gdi32.dll")] public static extern IntPtr SetMetaFileBitsEx(uint size, byte[] data);
        [DllImport("gdi32.dll")] public static extern IntPtr CopyEnhMetaFile(IntPtr hemf, IntPtr file);
        [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr hwnd);
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hwnd);
        [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr hwnd, IntPtr hdc);
        public const uint GMEM_MOVEABLE = 0x0002, GMEM_ZEROINIT = 0x0040;
        public const uint STGM_RW_SHARE_EXCL_CREATE = 0x00000002 | 0x00000010 | 0x00001000;

        public static IntPtr BytesToHGlobal(byte[] b)
        {
            IntPtr h = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, (UIntPtr)Math.Max(1, b.Length));
            IntPtr p = GlobalLock(h); Marshal.Copy(b, 0, p, b.Length); GlobalUnlock(h); return h;
        }
    }

    [StructLayout(LayoutKind.Sequential)] public struct SIZEL { public int cx, cy; }
    [StructLayout(LayoutKind.Sequential)] public struct METAFILEPICT { public int mm, xExt, yExt; public IntPtr hMF; }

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
        [PreserveSig] int EnumElements(uint r1, IntPtr r2, uint r3, out IntPtr e);
        [PreserveSig] int DestroyElement([MarshalAs(UnmanagedType.LPWStr)] string name);
        [PreserveSig] int RenameElement([MarshalAs(UnmanagedType.LPWStr)] string oldName, [MarshalAs(UnmanagedType.LPWStr)] string newName);
        [PreserveSig] int SetElementTimes([MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr c, IntPtr a, IntPtr m);
        [PreserveSig] int SetClass(ref Guid clsid);
        [PreserveSig] int SetStateBits(uint bits, uint mask);
        [PreserveSig] int Stat(out STATSTG st, uint flag);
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

    [ComImport, Guid("00000111-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleAdviseHolder
    {
        [PreserveSig] int Advise(IAdviseSink sink, out int conn);
        [PreserveSig] int Unadvise(int conn);
        [PreserveSig] int EnumAdvise(out IntPtr e);
        [PreserveSig] int SendOnRename(IntPtr mk);
        [PreserveSig] int SendOnSave();
        [PreserveSig] int SendOnClose();
    }

    [ComImport, Guid("00000110-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IDataAdviseHolder
    {
        [PreserveSig] int Advise(IDataObject obj, ref FORMATETC fmt, int advf, IAdviseSink sink, out int conn);
        [PreserveSig] int Unadvise(int conn);
        [PreserveSig] int EnumAdvise(out IEnumSTATDATA e);
        [PreserveSig] int SendOnDataChange(IDataObject obj, int reserved, int advf);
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
        [PreserveSig] int DoVerb(int verb, IntPtr msg, IOleClientSite site, int lindex, IntPtr hwnd, IntPtr rect);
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

    [ComImport, Guid("00000001-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IClassFactory
    {
        [PreserveSig] int CreateInstance(IntPtr outer, ref Guid riid, out IntPtr obj);
        [PreserveSig] int LockServer([MarshalAs(UnmanagedType.Bool)] bool lck);
    }

    // ---------------- the drawing: data + picture renderings ----------------
    public class ZData
    {
        public byte[] Json = Encoding.UTF8.GetBytes("{}");
        public byte[] Png;
        public int Cx = 5000, Cy = 3000;   // HIMETRIC (0.01 mm)

        public static ZData FromFolder(string dir)
        {
            var d = new ZData();
            d.Json = File.ReadAllBytes(Path.Combine(dir, "doc.json"));
            d.Png = File.ReadAllBytes(Path.Combine(dir, "doc.png"));
            var sz = File.ReadAllText(Path.Combine(dir, "doc.size")).Trim().Split(' ');
            d.Cx = Math.Max(100, int.Parse(sz[0])); d.Cy = Math.Max(100, int.Parse(sz[1]));
            return d;
        }
        public void ToFolder(string dir)
        {
            Directory.CreateDirectory(dir);
            File.WriteAllBytes(Path.Combine(dir, "doc.png"), Png ?? BlankPng());
            File.WriteAllText(Path.Combine(dir, "doc.size"), Cx + " " + Cy);
            File.WriteAllBytes(Path.Combine(dir, "doc.json"), Json);
        }
        public static byte[] BlankPng()
        {
            using (var b = new Bitmap(4, 4)) using (var g = Graphics.FromImage(b)) using (var ms = new MemoryStream())
            { g.Clear(Color.White); b.Save(ms, ImageFormat.Png); return ms.ToArray(); }
        }

        static void WriteStream(IStorage stg, string name, byte[] data)
        {
            IStream s; int hr = stg.CreateStream(name, 0x00000002 | 0x00000010 | 0x00001000, 0, 0, out s);
            if (hr < 0) Marshal.ThrowExceptionForHR(hr);
            s.Write(data, data.Length, IntPtr.Zero); Marshal.ReleaseComObject(s);
        }
        static byte[] ReadStream(IStorage stg, string name)
        {
            IStream s; int hr = stg.OpenStream(name, IntPtr.Zero, 0x00000010, 0, out s);
            if (hr < 0) return null;
            STATSTG st; s.Stat(out st, 1);
            var buf = new byte[st.cbSize]; if (buf.Length > 0) s.Read(buf, buf.Length, IntPtr.Zero);
            Marshal.ReleaseComObject(s); return buf;
        }
        public void Save(IStorage stg)
        {
            Guid c = G.CLSID; N.WriteClassStg(stg, ref c);
            N.WriteFmtUserTypeStg(stg, G.CF_NATIVE, G.USERTYPE);
            WriteStream(stg, "ZMDraw", Json);
            WriteStream(stg, "ZMDrawPNG", Png ?? BlankPng());
            WriteStream(stg, "ZMDrawSize", Encoding.ASCII.GetBytes(Cx + " " + Cy));
        }
        public void Load(IStorage stg)
        {
            Json = ReadStream(stg, "ZMDraw") ?? Encoding.UTF8.GetBytes("{}");
            Png = ReadStream(stg, "ZMDrawPNG") ?? BlankPng();
            var sz = ReadStream(stg, "ZMDrawSize");
            if (sz != null) { var p = Encoding.ASCII.GetString(sz).Trim().Split(' '); int.TryParse(p[0], out Cx); int.TryParse(p[1], out Cy); }
        }

        Bitmap Bmp() { return new Bitmap(new MemoryStream(Png ?? BlankPng())); }

        public IntPtr Emf()
        {
            using (var bmp = Bmp())
            {
                IntPtr hdc = N.GetDC(IntPtr.Zero);
                Metafile mf;
                try { mf = new Metafile(hdc, new RectangleF(0, 0, Cx / 100f, Cy / 100f), MetafileFrameUnit.Millimeter, EmfType.EmfOnly); }
                finally { N.ReleaseDC(IntPtr.Zero, hdc); }
                using (var g = Graphics.FromImage(mf))
                {
                    g.PageUnit = GraphicsUnit.Millimeter;
                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                    g.DrawImage(bmp, new RectangleF(0, 0, Cx / 100f, Cy / 100f));
                }
                IntPtr h = mf.GetHenhmetafile();
                return h;
            }
        }
        public IntPtr MetafilePict()
        {
            IntPtr emf = Emf();
            IntPtr hdc = N.GetDC(IntPtr.Zero);
            try
            {
                uint n = N.GetWinMetaFileBits(emf, 0, null, 8, hdc);
                var buf = new byte[n]; N.GetWinMetaFileBits(emf, n, buf, 8, hdc);
                IntPtr hmf = N.SetMetaFileBitsEx(n, buf);
                var mp = new METAFILEPICT { mm = 8, xExt = Cx, yExt = Cy, hMF = hmf };
                IntPtr h = N.GlobalAlloc(N.GMEM_MOVEABLE | N.GMEM_ZEROINIT, (UIntPtr)Marshal.SizeOf(mp));
                Marshal.StructureToPtr(mp, N.GlobalLock(h), false); N.GlobalUnlock(h);
                return h;
            }
            finally { N.ReleaseDC(IntPtr.Zero, hdc); }
        }
        public IntPtr Dib()
        {
            using (var src = Bmp()) using (var b24 = new Bitmap(src.Width, src.Height, PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(b24)) { g.Clear(Color.White); g.DrawImage(src, 0, 0, src.Width, src.Height); }
                using (var ms = new MemoryStream())
                {
                    b24.Save(ms, ImageFormat.Bmp);
                    var all = ms.ToArray(); var dib = new byte[all.Length - 14]; Array.Copy(all, 14, dib, 0, dib.Length);
                    return N.BytesToHGlobal(dib);
                }
            }
        }
        public IntPtr ObjectDescriptor()
        {
            // OBJECTDESCRIPTOR followed by two strings: full user type name and source of copy
            string full = G.USERTYPE, src = G.SHORTTYPE;
            int head = 4 + 16 + 4 + 8 + 8 + 4 + 4 + 4;
            int off1 = head, off2 = head + (full.Length + 1) * 2, total = off2 + (src.Length + 1) * 2;
            var b = new byte[total];
            BitConverter.GetBytes(total).CopyTo(b, 0);
            G.CLSID.ToByteArray().CopyTo(b, 4);
            BitConverter.GetBytes(1).CopyTo(b, 20);              // DVASPECT_CONTENT
            BitConverter.GetBytes(Cx).CopyTo(b, 24); BitConverter.GetBytes(Cy).CopyTo(b, 28);
            BitConverter.GetBytes(0).CopyTo(b, 32); BitConverter.GetBytes(0).CopyTo(b, 36);
            BitConverter.GetBytes(0).CopyTo(b, 40);              // dwStatus (OLEMISC)
            BitConverter.GetBytes(off1).CopyTo(b, 44); BitConverter.GetBytes(off2).CopyTo(b, 48);
            Encoding.Unicode.GetBytes(full).CopyTo(b, off1); Encoding.Unicode.GetBytes(src).CopyTo(b, off2);
            return N.BytesToHGlobal(b);
        }

        public FORMATETC[] PictureFormats()
        {
            return new[] {
                F(G.CF_ENHMETAFILE, TYMED.TYMED_ENHMF), F(G.CF_METAFILEPICT, TYMED.TYMED_MFPICT),
                F(G.CF_DIB, TYMED.TYMED_HGLOBAL), F(G.CF_PNG, TYMED.TYMED_HGLOBAL) };
        }
        public static FORMATETC F(short cf, TYMED t) { return new FORMATETC { cfFormat = cf, dwAspect = DVASPECT.DVASPECT_CONTENT, lindex = -1, ptd = IntPtr.Zero, tymed = t }; }

        // returns true and fills medium if this picture format is supported
        public bool Render(ref FORMATETC f, out STGMEDIUM m)
        {
            m = new STGMEDIUM();
            if (f.dwAspect != DVASPECT.DVASPECT_CONTENT && f.dwAspect != 0) return false;
            if (f.cfFormat == G.CF_ENHMETAFILE && (f.tymed & TYMED.TYMED_ENHMF) != 0) { m.tymed = TYMED.TYMED_ENHMF; m.unionmember = Emf(); return true; }
            if (f.cfFormat == G.CF_METAFILEPICT && (f.tymed & TYMED.TYMED_MFPICT) != 0) { m.tymed = TYMED.TYMED_MFPICT; m.unionmember = MetafilePict(); return true; }
            if (f.cfFormat == G.CF_DIB && (f.tymed & TYMED.TYMED_HGLOBAL) != 0) { m.tymed = TYMED.TYMED_HGLOBAL; m.unionmember = Dib(); return true; }
            if (f.cfFormat == G.CF_PNG && (f.tymed & TYMED.TYMED_HGLOBAL) != 0) { m.tymed = TYMED.TYMED_HGLOBAL; m.unionmember = N.BytesToHGlobal(Png ?? BlankPng()); return true; }
            return false;
        }
        public bool Supports(ref FORMATETC f)
        {
            foreach (var p in PictureFormats()) if (p.cfFormat == f.cfFormat && (p.tymed & f.tymed) != 0) return true;
            return false;
        }
    }

    // ---------------- clipboard data object (used by --copy) ----------------
    [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
    public class ClipObject : IDataObject
    {
        readonly ZData d;
        public ClipObject(ZData data) { d = data; }
        FORMATETC[] All()
        {
            var list = new System.Collections.Generic.List<FORMATETC>();
            list.Add(ZData.F(G.CF_EMBEDSOURCE, TYMED.TYMED_ISTORAGE));
            list.Add(ZData.F(G.CF_OBJDESC, TYMED.TYMED_HGLOBAL));
            list.AddRange(d.PictureFormats());
            return list.ToArray();
        }
        public void GetData(ref FORMATETC f, out STGMEDIUM m)
        {
            if (f.cfFormat == G.CF_OBJDESC) { m = new STGMEDIUM { tymed = TYMED.TYMED_HGLOBAL, unionmember = d.ObjectDescriptor() }; return; }
            if (f.cfFormat == G.CF_EMBEDSOURCE)
            {
                IntPtr lb; int hr = N.CreateILockBytesOnHGlobal(IntPtr.Zero, true, out lb); if (hr < 0) Marshal.ThrowExceptionForHR(hr);
                IStorage stg; hr = N.StgCreateDocfileOnILockBytes(lb, N.STGM_RW_SHARE_EXCL_CREATE, 0, out stg); Marshal.Release(lb);
                if (hr < 0) Marshal.ThrowExceptionForHR(hr);
                d.Save(stg); stg.Commit(0);
                m = new STGMEDIUM { tymed = TYMED.TYMED_ISTORAGE, unionmember = Marshal.GetComInterfaceForObject(stg, typeof(IStorage)) };
                Marshal.ReleaseComObject(stg); return;
            }
            if (d.Render(ref f, out m)) return;
            throw new COMException("format", unchecked((int)0x80040064)); // DV_E_FORMATETC
        }
        public void GetDataHere(ref FORMATETC f, ref STGMEDIUM m)
        {
            if (f.cfFormat == G.CF_EMBEDSOURCE && m.tymed == TYMED.TYMED_ISTORAGE && m.unionmember != IntPtr.Zero)
            {
                var stg = (IStorage)Marshal.GetObjectForIUnknown(m.unionmember);
                d.Save(stg); stg.Commit(0); return;
            }
            throw new COMException("format", unchecked((int)0x80040064));
        }
        public int QueryGetData(ref FORMATETC f)
        {
            foreach (var a in All()) if (a.cfFormat == f.cfFormat && (a.tymed & f.tymed) != 0) return 0;
            return unchecked((int)0x80040064);
        }
        public int GetCanonicalFormatEtc(ref FORMATETC i, out FORMATETC o) { o = i; o.ptd = IntPtr.Zero; return 0x00040130; } // DATA_S_SAMEFORMATETC
        public void SetData(ref FORMATETC f, ref STGMEDIUM m, bool release) { throw new NotImplementedException(); }
        public IEnumFORMATETC EnumFormatEtc(DATADIR dir)
        {
            if (dir != DATADIR.DATADIR_GET) throw new NotImplementedException();
            var a = All(); IEnumFORMATETC e; N.SHCreateStdEnumFmtEtc((uint)a.Length, a, out e); return e;
        }
        public int DAdvise(ref FORMATETC f, ADVF a, IAdviseSink s, out int c) { c = 0; return unchecked((int)0x80040003); } // OLE_E_ADVISENOTSUPPORTED
        public void DUnadvise(int c) { throw new NotImplementedException(); }
        public int EnumDAdvise(out IEnumSTATDATA e) { e = null; return unchecked((int)0x80040003); }
    }

    // ---------------- the embedded object served to Word / Outlook ----------------
    [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
    public class ZObject : IOleObject, IDataObject, IPersistStorage
    {
        ZData d = new ZData();
        IOleClientSite site;
        IOleAdviseHolder oah;
        IDataAdviseHolder dah;
        bool dirty;
        string host = "Word";
        Process editor;
        string dir;
        FileSystemWatcher fw;
        DateTime lastLoad = DateTime.MinValue;

        public ZObject() { N.CreateOleAdviseHolder(out oah); N.CreateDataAdviseHolder(out dah); }

        // IPersistStorage
        public int GetClassID(out Guid c) { c = G.CLSID; return 0; }
        public int IsDirty() { return dirty ? 0 : 1; }
        public int InitNew(IStorage stg) { d = new ZData { Png = ZData.BlankPng() }; dirty = true; return 0; }
        public int Load(IStorage stg) { try { d.Load(stg); dirty = false; return 0; } catch (Exception e) { G.Log("Load " + e); return unchecked((int)0x80004005); } }
        public int Save(IStorage stg, bool same) { try { d.Save(stg); return 0; } catch (Exception e) { G.Log("Save " + e); return unchecked((int)0x80004005); } }
        public int SaveCompleted(IStorage stg) { dirty = false; try { oah.SendOnSave(); } catch { } return 0; }
        public int HandsOffStorage() { return 0; }

        // IOleObject
        public int SetClientSite(IOleClientSite s) { site = s; return 0; }
        public int GetClientSite(out IOleClientSite s) { s = site; return 0; }
        public int SetHostNames(string app, string obj) { if (!string.IsNullOrEmpty(app)) host = app; return 0; }
        public int Close(uint opt)
        {
            try
            {
                if (opt != 1 /*OLECLOSE_NOSAVE*/ && dirty && site != null) site.SaveObject();
                if (editor != null && !editor.HasExited) { try { editor.CloseMainWindow(); } catch { } }
                oah.SendOnClose();
            }
            catch (Exception e) { G.Log("Close " + e); }
            Program.ObjectGone(this);
            return 0;
        }
        public int SetMoniker(uint w, IntPtr mk) { return 0; }
        public int GetMoniker(uint a, uint w, out IntPtr mk) { mk = IntPtr.Zero; return unchecked((int)0x80004001); }
        public int InitFromData(IDataObject x, bool c, uint r) { return unchecked((int)0x80004001); }
        public int GetClipboardData(uint r, out IDataObject x) { x = new ClipObject(d); return 0; }
        public int DoVerb(int verb, IntPtr msg, IOleClientSite s, int lindex, IntPtr hwnd, IntPtr rect)
        {
            if (verb == -3 /*HIDE*/) return 0;
            try { if (s != null) site = s; StartEditing(); return 0; }
            catch (Exception e) { G.Log("DoVerb " + e); MessageBox.Show("无法启动 OpenDraw：" + e.Message, "OpenDraw"); return unchecked((int)0x80004005); }
        }
        public int EnumVerbs(out IntPtr e) { e = IntPtr.Zero; return 0x00040000; } // OLE_S_USEREG
        public int Update() { return 0; }
        public int IsUpToDate() { return 0; }
        public int GetUserClassID(out Guid c) { c = G.CLSID; return 0; }
        public int GetUserType(uint f, out IntPtr n) { n = IntPtr.Zero; return 0x00040000; }
        public int SetExtent(uint a, ref SIZEL s) { return 0; }
        public int GetExtent(uint a, out SIZEL s) { s = new SIZEL { cx = d.Cx, cy = d.Cy }; return 0; }
        public int Advise(IAdviseSink s, out int c) { return oah.Advise(s, out c); }
        public int Unadvise(int c) { return oah.Unadvise(c); }
        public int EnumAdvise(out IntPtr e) { return oah.EnumAdvise(out e); }
        public int GetMiscStatus(uint a, out uint st) { st = 0; return 0; }
        public int SetColorScheme(IntPtr p) { return unchecked((int)0x80004001); }

        // IDataObject
        public void GetData(ref FORMATETC f, out STGMEDIUM m)
        {
            if (d.Render(ref f, out m)) return;
            throw new COMException("format", unchecked((int)0x80040064));
        }
        public void GetDataHere(ref FORMATETC f, ref STGMEDIUM m) { throw new COMException("format", unchecked((int)0x80040064)); }
        public int QueryGetData(ref FORMATETC f) { return d.Supports(ref f) ? 0 : unchecked((int)0x80040064); }
        public int GetCanonicalFormatEtc(ref FORMATETC i, out FORMATETC o) { o = i; o.ptd = IntPtr.Zero; return 0x00040130; }
        public void SetData(ref FORMATETC f, ref STGMEDIUM m, bool release) { throw new NotImplementedException(); }
        public IEnumFORMATETC EnumFormatEtc(DATADIR dir)
        {
            if (dir != DATADIR.DATADIR_GET) throw new NotImplementedException();
            var a = d.PictureFormats(); IEnumFORMATETC e; N.SHCreateStdEnumFmtEtc((uint)a.Length, a, out e); return e;
        }
        public int DAdvise(ref FORMATETC f, ADVF a, IAdviseSink s, out int c) { return dah.Advise(this, ref f, (int)a, s, out c); }
        public void DUnadvise(int c) { dah.Unadvise(c); }
        public int EnumDAdvise(out IEnumSTATDATA e) { return dah.EnumAdvise(out e); }

        // editing in ZM Draw
        void StartEditing()
        {
            if (editor != null && !editor.HasExited) { Program.Activate(editor); return; }
            string exe = Program.EditorPath();
            if (exe == null || !File.Exists(exe)) throw new FileNotFoundException("找不到 OpenDraw.exe，请先运行一次 OpenDraw。");
            dir = Path.Combine(Path.GetTempPath(), "ZMDrawOLE", Guid.NewGuid().ToString("N"));
            d.ToFolder(dir);
            lastLoad = File.GetLastWriteTimeUtc(Path.Combine(dir, "doc.json"));
            fw = new FileSystemWatcher(dir, "doc.json") { NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.Size | NotifyFilters.FileName };
            fw.Changed += (o, e) => Program.Ui(Reload); fw.Created += (o, e) => Program.Ui(Reload); fw.Renamed += (o, e) => Program.Ui(Reload);
            fw.EnableRaisingEvents = true;
            var psi = new ProcessStartInfo(exe, "--ole-edit \"" + dir + "\" --ole-host \"" + host.Replace("\"", "") + "\"") { UseShellExecute = false };
            editor = Process.Start(psi);
            editor.EnableRaisingEvents = true;
            editor.Exited += (o, e) => Program.Ui(EditorClosed);
            try { if (site != null) { site.ShowObject(); site.OnShowWindow(true); } } catch { }
        }
        void Reload()
        {
            try
            {
                var f = Path.Combine(dir, "doc.json");
                var t = File.GetLastWriteTimeUtc(f);
                if (t <= lastLoad) return;
                Thread.Sleep(150);
                ZData n = null;
                for (int i = 0; i < 5 && n == null; i++) { try { n = ZData.FromFolder(dir); } catch (IOException) { Thread.Sleep(120); } }
                if (n == null) return;
                lastLoad = t; d = n; dirty = true;
                dah.SendOnDataChange(this, 0, 0);
                if (site != null) site.SaveObject();
            }
            catch (Exception e) { G.Log("Reload " + e); }
        }
        void EditorClosed()
        {
            Reload();
            try { if (fw != null) { fw.EnableRaisingEvents = false; fw.Dispose(); fw = null; } } catch { }
            try { if (site != null) site.OnShowWindow(false); } catch { }
            try { oah.SendOnClose(); } catch { }
            try { Directory.Delete(dir, true); } catch { }
            Program.ObjectGone(this);
        }
    }

    [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
    public class Factory : IClassFactory
    {
        public int CreateInstance(IntPtr outer, ref Guid riid, out IntPtr obj)
        {
            obj = IntPtr.Zero;
            if (outer != IntPtr.Zero) return unchecked((int)0x80040110); // CLASS_E_NOAGGREGATION
            var o = new ZObject(); Program.ObjectCreated(o);
            IntPtr unk = Marshal.GetIUnknownForObject(o);
            try { return Marshal.QueryInterface(unk, ref riid, out obj); } finally { Marshal.Release(unk); }
        }
        public int LockServer(bool l) { Program.Lock(l); return 0; }
    }

    static class Program
    {
        static Control ui;
        static int objects, locks;
        static uint cookie;
        static bool hadObject;

        public static void Ui(Action a) { try { if (ui != null && ui.IsHandleCreated) ui.BeginInvoke(a); } catch (Exception e) { G.Log("Ui " + e); } }
        public static void ObjectCreated(ZObject o) { objects++; hadObject = true; }
        public static void ObjectGone(ZObject o)
        {
            try { N.CoDisconnectObject(o, 0); } catch { }
            objects = Math.Max(0, objects - 1); MaybeExit();
        }
        public static void Lock(bool l) { locks += l ? 1 : -1; MaybeExit(); }
        static void MaybeExit() { if (objects <= 0 && locks <= 0 && hadObject) { var t = new System.Windows.Forms.Timer { Interval = 1500 }; t.Tick += (s, e) => { t.Stop(); if (objects <= 0 && locks <= 0) Application.ExitThread(); }; t.Start(); } }
        public static void Activate(Process p) { try { p.Refresh(); N.SetForegroundWindow(p.MainWindowHandle); } catch { } }

        public static string EditorPath()
        {
            using (var k = Registry.CurrentUser.OpenSubKey(@"Software\ZMDraw")) return k?.GetValue("Editor") as string;
        }

        static void SetKey(string path, string name, string value)
        {
            using (var k = Registry.CurrentUser.CreateSubKey(@"Software\Classes\" + path)) k.SetValue(name ?? "", value);
        }
        static void Register(string editor)
        {
            string me = System.Reflection.Assembly.GetExecutingAssembly().Location;
            string c = @"CLSID\" + G.CLSID_STR;
            SetKey(G.PROGID, null, G.USERTYPE); SetKey(G.PROGID + @"\CLSID", null, G.CLSID_STR); SetKey(G.PROGID + @"\Insertable", null, "");
            SetKey(G.PROGID_VI, null, G.USERTYPE); SetKey(G.PROGID_VI + @"\CLSID", null, G.CLSID_STR); SetKey(G.PROGID_VI + @"\CurVer", null, G.PROGID);
            SetKey(c, null, G.USERTYPE);
            SetKey(c + @"\LocalServer32", null, "\"" + me + "\"");
            SetKey(c + @"\InprocHandler32", null, "ole32.dll");
            SetKey(c + @"\ProgID", null, G.PROGID);
            SetKey(c + @"\VersionIndependentProgID", null, G.PROGID_VI);
            SetKey(c + @"\Insertable", null, "");
            SetKey(c + @"\Verb\0", null, "编辑(&E),0,2");
            SetKey(c + @"\Verb\1", null, "打开(&O),0,2");
            SetKey(c + @"\MiscStatus", null, "0");
            SetKey(c + @"\AuxUserType\2", null, G.SHORTTYPE);
            SetKey(c + @"\AuxUserType\3", null, G.SHORTTYPE);
            SetKey(c + @"\DataFormats\GetSet\0", null, "3,1,32,1");   // CF_METAFILEPICT, content, TYMED_MFPICT, get
            SetKey(c + @"\DataFormats\GetSet\1", null, "14,1,64,1");  // CF_ENHMETAFILE, content, TYMED_ENHMF, get
            SetKey(c + @"\DataFormats\GetSet\2", null, "8,1,1,1");    // CF_DIB, content, TYMED_HGLOBAL, get
            if (!string.IsNullOrEmpty(editor)) SetKey(c + @"\DefaultIcon", null, "\"" + editor + "\",0");
            using (var k = Registry.CurrentUser.CreateSubKey(@"Software\ZMDraw")) { if (!string.IsNullOrEmpty(editor)) k.SetValue("Editor", editor); k.SetValue("OleHelper", me); }
        }
        static void Unregister()
        {
            foreach (var p in new[] { @"Software\Classes\" + G.PROGID, @"Software\Classes\" + G.PROGID_VI, @"Software\Classes\CLSID\" + G.CLSID_STR })
                try { Registry.CurrentUser.DeleteSubKeyTree(p, false); } catch { }
        }

        static int Copy(string dir)
        {
            var d = ZData.FromFolder(dir);
            var obj = new ClipObject(d);
            int hr = 0;
            for (int i = 0; i < 10; i++) { hr = N.OleSetClipboard(obj); if (hr >= 0) break; Thread.Sleep(80); } // clipboard may be busy
            if (hr < 0) { G.Log("OleSetClipboard " + hr.ToString("X")); return 2; }
            hr = N.OleFlushClipboard();
            if (hr < 0) { G.Log("OleFlushClipboard " + hr.ToString("X")); return 3; }
            return 0;
        }

        [STAThread]
        static int Main(string[] args)
        {
            try
            {
                N.OleInitialize(IntPtr.Zero);
                string a0 = args.Length > 0 ? args[0].ToLowerInvariant() : "";
                if (a0 == "--register") { Register(args.Length > 1 ? args[1] : null); return 0; }
                if (a0 == "--unregister") { Unregister(); return 0; }
                if (a0 == "--copy" && args.Length > 1) return Copy(args[1]);
                if (a0 == "-embedding" || a0 == "/embedding" || a0 == "-automation")
                {
                    ui = new Control(); ui.CreateControl(); var _ = ui.Handle;
                    Guid c = G.CLSID;
                    int hr = N.CoRegisterClassObject(ref c, new Factory(), 4 /*CLSCTX_LOCAL_SERVER*/, 0 /*REGCLS_SINGLEUSE*/, out cookie);
                    if (hr < 0) { G.Log("CoRegisterClassObject " + hr.ToString("X")); return 4; }
                    // if nobody asks for an object within a minute, quit
                    var idle = new System.Windows.Forms.Timer { Interval = 60000 }; idle.Tick += (s, e) => { idle.Stop(); if (!hadObject) Application.ExitThread(); }; idle.Start();
                    Application.Run();
                    N.CoRevokeClassObject(cookie);
                    return 0;
                }
                MessageBox.Show("OpenDraw 的 Office 嵌入组件。\n由 OpenDraw 自动调用，无需手动运行。", "OpenDraw");
                return 0;
            }
            catch (Exception e) { G.Log("Main " + e); return 1; }
            finally { N.OleUninitialize(); }
        }
    }
}
