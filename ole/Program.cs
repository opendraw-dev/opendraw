// ZM Draw OLE helper for Windows.
// - "opendraw-ole.exe --register <ZM Draw.exe>"  registers ZM Draw drawings as embeddable OLE objects (per user, no admin rights).
// - "opendraw-ole.exe --unregister"               removes the registration.
// - "opendraw-ole.exe --copy <folder>"            puts a drawing on the clipboard as an embedded object + EMF/WMF/DIB/PNG pictures.
// - "opendraw-ole.exe --read-clip <folder>"       reads structure data from the clipboard (OpenDraw objects copied in Word/Outlook,
//                                                 other embedded chemistry objects, .cdx data) into <folder>/clip.json or clip.cdx.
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
using System.Linq;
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
            // several helper processes can write at the same moment: share the file and retry
            var line = Encoding.UTF8.GetBytes(DateTime.Now.ToString("s") + " [" + Process.GetCurrentProcess().Id + "] " + s + "\r\n");
            for (int i = 0; i < 20; i++)
            {
                try { using (var fs = new FileStream(Path.Combine(Path.GetTempPath(), "opendraw-ole.log"), FileMode.Append, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete)) fs.Write(line, 0, line.Length); return; }
                catch { Thread.Sleep(25); }
            }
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
        [DllImport("ole32.dll")] public static extern int OleGetClipboard(out IDataObject d);
        [DllImport("user32.dll")] public static extern bool IsClipboardFormatAvailable(uint f);
        [DllImport("ole32.dll")] public static extern int ReadClassStg(IStorage stg, out Guid clsid);
        [DllImport("kernel32.dll")] public static extern UIntPtr GlobalSize(IntPtr h);
        [DllImport("ole32.dll")] public static extern int CoRegisterClassObject(ref Guid clsid, [MarshalAs(UnmanagedType.IUnknown)] object unk, uint ctx, uint flags, out uint cookie);
        [DllImport("ole32.dll")] public static extern int CoRevokeClassObject(uint cookie);
        [DllImport("combase.dll")] public static extern int CoResumeClassObject();
        [DllImport("ole32.dll")] public static extern int CoInitializeSecurity(IntPtr sd, int cAuth, IntPtr auth, IntPtr r1, uint authnLevel, uint impLevel, IntPtr authList, uint caps, IntPtr r3);
        [DllImport("ole32.dll")] public static extern int CoCreateInstance(ref Guid clsid, IntPtr outer, uint ctx, ref Guid iid, out IntPtr obj);
        [DllImport("ole32.dll")] public static extern int CoInitializeEx(IntPtr r, uint coinit);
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
        [DllImport("ole32.dll")] public static extern int OleCreateDefaultHandler(ref Guid clsid, IntPtr outer, ref Guid riid, out IntPtr obj);
        [DllImport("ole32.dll")] public static extern int OleQueryCreateFromData(IDataObject d);
        [DllImport("ole32.dll")] public static extern int OleCreateFromData(IDataObject d, ref Guid riid, uint renderopt, IntPtr fmt, IOleClientSite site, IStorage stg, out IntPtr obj);
        [DllImport("ole32.dll")] public static extern int OleRun(IntPtr unk);
        [DllImport("ole32.dll")] public static extern int OleDraw(IntPtr unk, uint aspect, IntPtr hdc, ref RECT r);
        [DllImport("ole32.dll")] public static extern int OleIsCurrentClipboard(IDataObject d);
        [DllImport("ole32.dll")] public static extern int OleRegGetUserType(ref Guid clsid, uint form, out IntPtr name);
        [DllImport("ole32.dll")] public static extern void CoTaskMemFree(IntPtr p);
        [DllImport("gdi32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr CreateEnhMetaFile(IntPtr hdcRef, string file, IntPtr rect, string desc);
        [DllImport("gdi32.dll")] public static extern IntPtr CloseEnhMetaFile(IntPtr hdc);
        [DllImport("gdi32.dll", CharSet = CharSet.Unicode, EntryPoint = "CreateEnhMetaFileW")] public static extern IntPtr CreateEnhMetaFileRect(IntPtr hdcRef, string file, ref RECT frame, string desc);
        [DllImport("gdi32.dll")] public static extern int GetDeviceCaps(IntPtr hdc, int index);
        [DllImport("gdi32.dll", CharSet = CharSet.Unicode, EntryPoint = "CreateEnhMetaFileW")] public static extern IntPtr CreateEnhMetaFileNoFrame(IntPtr hdcRef, string file, IntPtr frame, string desc);
        [DllImport("gdi32.dll")] public static extern uint GetEnhMetaFileHeader(IntPtr h, uint cb, byte[] buf);
        [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
        [DllImport("ntdll.dll")] public static extern int NtQueryInformationProcess(IntPtr h, int cls, ref PBI info, int len, out int ret);
        [DllImport("gdi32.dll")] public static extern int SetStretchBltMode(IntPtr hdc, int mode);
        [DllImport("gdi32.dll")] public static extern bool SetBrushOrgEx(IntPtr hdc, int x, int y, IntPtr old);
        [DllImport("gdi32.dll")] public static extern int StretchDIBits(IntPtr hdc, int xd, int yd, int wd, int hd, int xs, int ys, int ws, int hs, IntPtr bits, IntPtr bmi, uint usage, uint rop);
        [DllImport("gdi32.dll")] public static extern bool DeleteEnhMetaFile(IntPtr h);
        [DllImport("gdi32.dll")] public static extern uint GetEnhMetaFileBits(IntPtr h, uint cb, byte[] buf);
        [DllImport("gdi32.dll")] public static extern bool GdiComment(IntPtr hdc, uint n, byte[] data);
        public const uint GMEM_MOVEABLE = 0x0002, GMEM_ZEROINIT = 0x0040;
        public const uint STGM_RW_SHARE_EXCL_CREATE = 0x00000002 | 0x00000010 | 0x00001000;

        public static IntPtr BytesToHGlobal(byte[] b)
        {
            IntPtr h = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, (UIntPtr)Math.Max(1, b.Length));
            IntPtr p = GlobalLock(h); Marshal.Copy(b, 0, p, b.Length); GlobalUnlock(h); return h;
        }
    }

    [StructLayout(LayoutKind.Sequential)] public struct SIZEL { public int cx, cy; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int left, top, right, bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct PBI { public IntPtr r1, peb, r2a, r2b, pid, parent; }

    [ComImport, Guid("0000011e-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IOleCache
    {
        [PreserveSig] int Cache(ref FORMATETC f, int advf, out int conn);
        [PreserveSig] int Uncache(int conn);
        [PreserveSig] int EnumCache(out IntPtr e);
        [PreserveSig] int InitCache(IDataObject d);
        [PreserveSig] int SetData(ref FORMATETC f, ref STGMEDIUM m, [MarshalAs(UnmanagedType.Bool)] bool release);
    }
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


    // ---------------- reading structures that other programs put on the clipboard ----------------
    // A copy of the drawing hidden in OpenDraw's pictures, so a picture that Outlook (HTML mail) or another program
    // kept instead of the object can still be pasted back into OpenDraw as an editable drawing:
    //  - EMF: a GDI comment record "ODZ1"... (survives wherever the metafile itself is kept)
    //  - bitmaps: the lowest bit of each colour value, top-left first (survives lossless copies such as PNG; JPEG or
    //    resizing destroys it, and then the picture is just a picture)
    // Payload: "ODZ1", length (4 bytes, little-endian), CRC-32 of the compressed bytes, raw deflate of the drawing JSON.
    static class Hide
    {
        static readonly byte[] MAGIC = Encoding.ASCII.GetBytes("ODZ1");
        static uint[] crcT;
        public static uint Crc(byte[] b, int off, int n)
        {
            if (crcT == null) { crcT = new uint[256]; for (uint i = 0; i < 256; i++) { uint c = i; for (int k = 0; k < 8; k++) c = (c & 1) != 0 ? 0xEDB88320u ^ (c >> 1) : c >> 1; crcT[i] = c; } }
            uint r = 0xFFFFFFFFu; for (int i = off; i < off + n; i++) r = crcT[(r ^ b[i]) & 0xFF] ^ (r >> 8); return r ^ 0xFFFFFFFFu;
        }
        public static byte[] Pack(byte[] json)
        {
            byte[] z; using (var ms = new MemoryStream()) { using (var d = new System.IO.Compression.DeflateStream(ms, System.IO.Compression.CompressionLevel.Optimal, true)) d.Write(json, 0, json.Length); z = ms.ToArray(); }
            var o = new byte[12 + z.Length]; MAGIC.CopyTo(o, 0); BitConverter.GetBytes(z.Length).CopyTo(o, 4); BitConverter.GetBytes(Crc(z, 0, z.Length)).CopyTo(o, 8); z.CopyTo(o, 12);
            return o;
        }
        // the JSON, or null if b[off..] is not a valid payload
        public static byte[] Unpack(byte[] b, int off)
        {
            if (b == null || off < 0 || off + 12 > b.Length) return null;
            for (int i = 0; i < 4; i++) if (b[off + i] != MAGIC[i]) return null;
            int n = BitConverter.ToInt32(b, off + 4); if (n <= 0 || off + 12 + n > b.Length) return null;
            if (Crc(b, off + 12, n) != BitConverter.ToUInt32(b, off + 8)) return null;
            try { using (var ms = new MemoryStream(b, off + 12, n)) using (var d = new System.IO.Compression.DeflateStream(ms, System.IO.Compression.CompressionMode.Decompress)) using (var o = new MemoryStream()) { d.CopyTo(o); return o.ToArray(); } }
            catch { return null; }
        }
        // bit k of the payload (most significant bit of each byte first) goes into pixel k / 3, channel k % 3 (R, G, B)
        static int Offset(int k, int w, int h, int stride, int bpp, bool bottomUp, int bits)
        {
            int px = k / 3, ch = k % 3, x = px % w, y = px / w; int row = bottomUp ? h - 1 - y : y;
            return bits + row * stride + x * bpp + (2 - ch);   // memory order is B, G, R
        }
        public static bool IntoDib(byte[] dib, byte[] payload)
        {
            int hdr = BitConverter.ToInt32(dib, 0), w = BitConverter.ToInt32(dib, 4), hs = BitConverter.ToInt32(dib, 8); short bc = BitConverter.ToInt16(dib, 14);
            if (bc != 24 && bc != 32) return false; int h = Math.Abs(hs), bpp = bc / 8, stride = (w * bc + 31) / 32 * 4;
            int nbits = payload.Length * 8; if (nbits > w * h * 3) return false;
            for (int k = 0; k < nbits; k++) { int o = Offset(k, w, h, stride, bpp, hs > 0, hdr); int bit = (payload[k >> 3] >> (7 - (k & 7))) & 1; dib[o] = (byte)((dib[o] & 0xFE) | bit); }
            return true;
        }
        static byte[] ReadBits(Func<int, int> lsb, int max)
        {
            Func<int, int, byte[]> bytes = (from, n) => { var r = new byte[n]; for (int i = 0; i < n; i++) { int v = 0; for (int j = 0; j < 8; j++) v = (v << 1) | lsb((from + i) * 8 + j); r[i] = (byte)v; } return r; };
            if (max < 96) return null;
            var head = bytes(0, 12); for (int i = 0; i < 4; i++) if (head[i] != MAGIC[i]) return null;
            int n = BitConverter.ToInt32(head, 4); if (n <= 0 || (12 + n) * 8 > max) return null;
            var all = new byte[12 + n]; head.CopyTo(all, 0); bytes(12, n).CopyTo(all, 12);
            return Unpack(all, 0);
        }
        public static byte[] FromDib(byte[] dib)
        {
            if (dib == null || dib.Length < 40) return null;
            int hdr = BitConverter.ToInt32(dib, 0), w = BitConverter.ToInt32(dib, 4), hs = BitConverter.ToInt32(dib, 8); short bc = BitConverter.ToInt16(dib, 14); int comp = BitConverter.ToInt32(dib, 16);
            if ((bc != 24 && bc != 32) || w <= 0) return null; int h = Math.Abs(hs), bpp = bc / 8, stride = (w * bc + 31) / 32 * 4;
            int bits = hdr + (comp == 3 && hdr == 40 ? 12 : 0); if (bits + stride * h > dib.Length) return null;
            return ReadBits(k => dib[Offset(k, w, h, stride, bpp, hs > 0, bits)] & 1, w * h * 3);
        }
        public static byte[] FromImage(byte[] file)
        {
            try
            {
                using (var src = new Bitmap(new MemoryStream(file)))
                {
                    var bd = src.LockBits(new Rectangle(0, 0, src.Width, src.Height), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
                    try { var buf = new byte[bd.Stride * bd.Height]; Marshal.Copy(bd.Scan0, buf, 0, buf.Length); int w = bd.Width, h = bd.Height, st = bd.Stride; return ReadBits(k => buf[Offset(k, w, h, st, 3, false, 0)] & 1, w * h * 3); }
                    finally { src.UnlockBits(bd); }
                }
            }
            catch { return null; }
        }
        public static byte[] FromEmf(byte[] emf)
        {
            if (emf == null) return null;
            for (int off = 0; off + 8 <= emf.Length;)
            {
                int type = BitConverter.ToInt32(emf, off), size = BitConverter.ToInt32(emf, off + 4); if (size < 8 || off + size > emf.Length) break;
                if (type == 70 /*EMR_GDICOMMENT*/ && size >= 24) { var j = Unpack(emf, off + 12); if (j != null) return j; }
                off += size;
            }
            return null;
        }
    }

    static class ClipReader
    {
        static readonly byte[] CDXSIG = Encoding.ASCII.GetBytes("VjCD0100");
        static int Find(byte[] b, byte[] sig) { for (int i = 0; i + sig.Length <= b.Length && i < 4096; i++) { int k = 0; while (k < sig.Length && b[i + k] == sig[k]) k++; if (k == sig.Length) return i; } return -1; }
        static byte[] Hglobal(IDataObject d, string fmt)
        {
            short cf = (short)N.RegisterClipboardFormat(fmt);
            var f = ZData.F(cf, TYMED.TYMED_HGLOBAL); STGMEDIUM m;
            try { if (d.QueryGetData(ref f) != 0) return null; d.GetData(ref f, out m); } catch { return null; }
            try { var h = m.unionmember; int n = (int)N.GlobalSize(h); var b = new byte[n]; var p = N.GlobalLock(h); Marshal.Copy(p, b, 0, n); N.GlobalUnlock(h); return b; }
            finally { N.ReleaseStgMedium(ref m); }
        }
        static byte[] HglobalCf(IDataObject d, short cf)
        {
            var f = ZData.F(cf, TYMED.TYMED_HGLOBAL); STGMEDIUM m;
            try { if (d.QueryGetData(ref f) != 0) return null; d.GetData(ref f, out m); } catch { return null; }
            try { var h = m.unionmember; int n = (int)N.GlobalSize(h); var b = new byte[n]; var p = N.GlobalLock(h); Marshal.Copy(p, b, 0, n); N.GlobalUnlock(h); return b; }
            finally { N.ReleaseStgMedium(ref m); }
        }
        static byte[] EmfBits(IDataObject d)
        {
            var f = ZData.F(G.CF_ENHMETAFILE, TYMED.TYMED_ENHMF); STGMEDIUM m;
            try { if (d.QueryGetData(ref f) != 0) return null; d.GetData(ref f, out m); } catch { return null; }
            try { uint n = N.GetEnhMetaFileBits(m.unionmember, 0, null); if (n == 0 || n > 64u << 20) return null; var b = new byte[n]; N.GetEnhMetaFileBits(m.unionmember, n, b); return b; }
            finally { N.ReleaseStgMedium(ref m); }
        }
        static IStorage Storage(IDataObject d, string fmt, out STGMEDIUM keep)
        {
            keep = new STGMEDIUM();
            short cf = (short)N.RegisterClipboardFormat(fmt);
            var f = ZData.F(cf, TYMED.TYMED_ISTORAGE);
            try { if (d.QueryGetData(ref f) != 0) return null; } catch { return null; }
            try { STGMEDIUM m; d.GetData(ref f, out m); keep = m; return (IStorage)Marshal.GetObjectForIUnknown(m.unionmember); }
            catch (Exception e) { G.Log("read-clip GetData " + fmt + ": " + e.Message); }
            try
            {   // some programs only fill a storage that we provide
                IntPtr lb; N.CreateILockBytesOnHGlobal(IntPtr.Zero, true, out lb);
                IStorage stg; int hr = N.StgCreateDocfileOnILockBytes(lb, N.STGM_RW_SHARE_EXCL_CREATE, 0, out stg); Marshal.Release(lb); if (hr < 0) return null;
                var m = new STGMEDIUM { tymed = TYMED.TYMED_ISTORAGE, unionmember = Marshal.GetComInterfaceForObject(stg, typeof(IStorage)) };
                d.GetDataHere(ref f, ref m); Marshal.Release(m.unionmember); return stg;
            }
            catch (Exception e) { G.Log("read-clip GetDataHere " + fmt + ": " + e.Message); return null; }
        }
        static byte[] ReadStream(IStorage stg, string name)
        {
            IStream s; if (stg.OpenStream(name, IntPtr.Zero, 0x00000010, 0, out s) < 0) return null;
            STATSTG st; s.Stat(out st, 1); var buf = new byte[st.cbSize]; if (buf.Length > 0) s.Read(buf, buf.Length, IntPtr.Zero); Marshal.ReleaseComObject(s); return buf;
        }
        // all streams in a storage, sub-storages included (depth-limited)
        static void Streams(IStorage stg, string prefix, System.Collections.Generic.List<Tuple<string, byte[]>> outList, int depth)
        {
            IntPtr pe; if (stg.EnumElements(0, IntPtr.Zero, 0, out pe) < 0 || pe == IntPtr.Zero) return;
            var en = (IEnumSTATSTG)Marshal.GetObjectForIUnknown(pe); Marshal.Release(pe);
            var a = new STATSTG[1]; uint got;
            while (en.Next(1, a, out got) == 0 && got == 1)
            {
                string n = a[0].pwcsName;
                if (a[0].type == 2) { var b = ReadStream(stg, n); if (b != null) outList.Add(Tuple.Create(prefix + n, b)); }
                else if (a[0].type == 1 && depth < 3) { IStorage sub; if (stg.OpenStorage(n, IntPtr.Zero, 0x00000010, IntPtr.Zero, 0, out sub) >= 0) { Streams(sub, prefix + n + "/", outList, depth + 1); Marshal.ReleaseComObject(sub); } }
            }
            Marshal.ReleaseComObject(en);
        }
        public static int Run(string dir)
        {
            Directory.CreateDirectory(dir);
            foreach (var x in new[] { "clip.json", "clip.cdx", "clip.cdxml" }) { try { File.Delete(Path.Combine(dir, x)); } catch { } }
            IDataObject d; int hr = N.OleGetClipboard(out d); if (hr < 0 || d == null) { G.Log("OleGetClipboard " + hr.ToString("X")); return 2; }
            // 1. an embedded object (OpenDraw's own, or another program's) copied from Word / Outlook / PowerPoint
            foreach (var fmt in new[] { "Embed Source", "Embedded Object" })
            {
                STGMEDIUM keep; var stg = Storage(d, fmt, out keep); if (stg == null) continue;
                try
                {
                    Guid c; N.ReadClassStg(stg, out c); G.Log("read-clip storage class " + c);
                    var own = ReadStream(stg, "ZMDraw");
                    if (own != null && own.Length > 1) { File.WriteAllBytes(Path.Combine(dir, "clip.json"), own); return 0; }
                    var list = new System.Collections.Generic.List<Tuple<string, byte[]>>(); Streams(stg, "", list, 0);
                    foreach (var t in list)
                    {
                        int at = Find(t.Item2, CDXSIG);
                        if (at >= 0) { var b = new byte[t.Item2.Length - at]; Array.Copy(t.Item2, at, b, 0, b.Length); File.WriteAllBytes(Path.Combine(dir, "clip.cdx"), b); G.Log("read-clip cdx in " + t.Item1); return 0; }
                        var head = Encoding.UTF8.GetString(t.Item2, 0, Math.Min(t.Item2.Length, 4096));
                        int x = head.IndexOf("<CDXML", StringComparison.OrdinalIgnoreCase);
                        if (x >= 0) { File.WriteAllBytes(Path.Combine(dir, "clip.cdxml"), t.Item2); return 0; }
                    }
                    G.Log("read-clip: no structure stream among " + list.Count);
                }
                finally { Marshal.ReleaseComObject(stg); if (keep.tymed != TYMED.TYMED_NULL) N.ReleaseStgMedium(ref keep); }
            }
            // 2. plain clipboard formats written by chemistry programs
            var cdx = Hglobal(d, "ChemDraw Interchange Format");
            if (cdx != null && Find(cdx, CDXSIG) >= 0) { int at = Find(cdx, CDXSIG); var b = new byte[cdx.Length - at]; Array.Copy(cdx, at, b, 0, b.Length); File.WriteAllBytes(Path.Combine(dir, "clip.cdx"), b); return 0; }
            foreach (var fmt in new[] { "CDXML", "chemical/x-cdxml" })
            { var x = Hglobal(d, fmt); if (x != null && x.Length > 10) { File.WriteAllBytes(Path.Combine(dir, "clip.cdxml"), x); return 0; } }
            // 3. a picture of an OpenDraw drawing (kept as a picture by Outlook, Word, ...) with the drawing hidden in it
            var j = Hide.FromEmf(EmfBits(d)); string how = "emf";
            if (j == null) { j = Hide.FromDib(HglobalCf(d, G.CF_DIB)); how = "dib"; }
            if (j == null) { var png = Hglobal(d, "PNG"); if (png != null) { j = Hide.FromImage(png); how = "png"; } }
            if (j != null) { File.WriteAllBytes(Path.Combine(dir, "clip.json"), j); G.Log("read-clip: drawing found in the " + how + " picture"); return 0; }
            return 3;
        }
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
        // Embed Source for the clipboard: our streams plus an OLE presentation cache (\2OlePres...) and \1Ole,
        // written by OLE's default handler, so containers can show the object without starting OpenDraw.
        public static string LastCache = "";
        public void SaveForClipboard(IStorage stg)
        {
            object h = null;
            try
            {
                Guid c = G.CLSID, iu = new Guid("00000000-0000-0000-C000-000000000046"); IntPtr p;
                int hr = N.OleCreateDefaultHandler(ref c, IntPtr.Zero, ref iu, out p); if (hr < 0) throw new COMException("OleCreateDefaultHandler", hr);
                h = Marshal.GetObjectForIUnknown(p); Marshal.Release(p);
                var ps = (IPersistStorage)h; hr = ps.InitNew(stg); if (hr < 0) throw new COMException("InitNew", hr);
                var cache = (IOleCache)h; var sb = new StringBuilder();
                foreach (var f0 in new[] { F(G.CF_ENHMETAFILE, TYMED.TYMED_ENHMF) })
                {
                    var f = f0; int conn; int h1 = cache.Cache(ref f, 0, out conn);
                    STGMEDIUM m; int h2 = -1; if (Render(ref f, out m)) h2 = cache.SetData(ref f, ref m, true);
                    sb.Append(f.cfFormat + ":" + h1.ToString("X") + "/" + h2.ToString("X") + " ");
                }
                hr = ps.Save(stg, true); sb.Append("save:" + hr.ToString("X")); ps.SaveCompleted(null);
                LastCache = sb.ToString();
            }
            catch (Exception e) { LastCache = "failed " + e.Message; G.Log("cache: " + e); }
            finally { if (h != null) try { Marshal.ReleaseComObject(h); } catch { } }
            Save(stg);
        }
        public void Load(IStorage stg)
        {
            Json = ReadStream(stg, "ZMDraw") ?? Encoding.UTF8.GetBytes("{}");
            Png = ReadStream(stg, "ZMDrawPNG") ?? BlankPng();
            var sz = ReadStream(stg, "ZMDrawSize");
            if (sz != null) { var p = Encoding.ASCII.GetString(sz).Trim().Split(' '); int.TryParse(p[0], out Cx); int.TryParse(p[1], out Cy); }
        }

        Bitmap Bmp() { return new Bitmap(new MemoryStream(Png ?? BlankPng())); }

        // EMF whose picture fills its frame exactly: the frame is Cx x Cy (0.01 mm) and the bitmap is drawn in the
        // reference device's own units (HORZRES / HORZSIZE), which is how the frame is mapped on playback.
        // (A GDI+ metafile drawn in millimetres comes out too small on a scaled screen, e.g. 175 %.)
        // EMF of the drawing. GDI works out the frame itself from what is drawn, so the frame always fits the picture
        // exactly (no empty margin in Word); the size we report (Cx, Cy) is then taken from that frame.
        int reqCx, reqCy; public static string LastEmf = "";
        public IntPtr Emf()
        {
            if (reqCx == 0) { reqCx = Cx; reqCy = Cy; }
            byte[] dib = DibBytes();
            IntPtr hdc = N.CreateEnhMetaFileNoFrame(IntPtr.Zero, null, IntPtr.Zero, "OpenDraw\0Drawing\0\0");
            int hres = N.GetDeviceCaps(hdc, 8), vres = N.GetDeviceCaps(hdc, 10), hsize = N.GetDeviceCaps(hdc, 4), vsize = N.GetDeviceCaps(hdc, 6);
            int wd = Math.Max(1, (int)Math.Round(reqCx / 100.0 * hres / Math.Max(1, hsize))), hd = Math.Max(1, (int)Math.Round(reqCy / 100.0 * vres / Math.Max(1, vsize)));
            int bw = BitConverter.ToInt32(dib, 4), bh = Math.Abs(BitConverter.ToInt32(dib, 8)), hdr = BitConverter.ToInt32(dib, 0);
            var pin = GCHandle.Alloc(dib, GCHandleType.Pinned);
            try
            {
                IntPtr p = pin.AddrOfPinnedObject();
                N.SetStretchBltMode(hdc, 4 /*HALFTONE*/); N.SetBrushOrgEx(hdc, 0, 0, IntPtr.Zero);
                N.StretchDIBits(hdc, 0, 0, wd, hd, 0, 0, bw, bh, p + hdr, p, 0 /*DIB_RGB_COLORS*/, 0x00CC0020 /*SRCCOPY*/);
            }
            finally { pin.Free(); }
            try { var pk = Hide.Pack(Json); N.GdiComment(hdc, (uint)pk.Length, pk); } catch (Exception e) { G.Log("emf comment " + e.Message); }
            IntPtr h = N.CloseEnhMetaFile(hdc);
            try
            {
                var hb = new byte[100]; N.GetEnhMetaFileHeader(h, 100, hb);
                int fx = BitConverter.ToInt32(hb, 32) - BitConverter.ToInt32(hb, 24), fy = BitConverter.ToInt32(hb, 36) - BitConverter.ToInt32(hb, 28);
                LastEmf = "asked " + reqCx + "x" + reqCy + ", frame " + fx + "x" + fy + ", device " + hres + "x" + vres + " px / " + hsize + "x" + vsize + " mm, drawn " + wd + "x" + hd + " px";
                if (fx > 10 && fy > 10) { Cx = fx; Cy = fy; }
            }
            catch (Exception e) { LastEmf = "header " + e.Message; }
            return h;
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
        public IntPtr Dib() { return N.BytesToHGlobal(DibBytes()); }
        public byte[] DibBytes()
        {
            using (var src = Bmp()) using (var b24 = new Bitmap(src.Width, src.Height, PixelFormat.Format24bppRgb))
            {
                using (var g = Graphics.FromImage(b24)) { g.Clear(Color.White); g.DrawImage(src, 0, 0, src.Width, src.Height); }
                using (var ms = new MemoryStream())
                {
                    b24.Save(ms, ImageFormat.Bmp);
                    var all = ms.ToArray(); var dib = new byte[all.Length - 14]; Array.Copy(all, 14, dib, 0, dib.Length);
                    try { Hide.IntoDib(dib, Hide.Pack(Json)); } catch (Exception e) { G.Log("dib data " + e.Message); }
                    return dib;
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

        // on the clipboard next to the object: no PNG (Word then prefers the PNG and pastes a picture), no old metafile (OLE makes it from the EMF)
        public FORMATETC[] ClipboardPictureFormats()
        {
            return new[] { F(G.CF_ENHMETAFILE, TYMED.TYMED_ENHMF), F(G.CF_DIB, TYMED.TYMED_HGLOBAL) };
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
    public class ClipObject : StandardOleMarshalObject, IDataObject
    {
        readonly ZData d;
        readonly System.Collections.Generic.List<FORMATETC> pics = new System.Collections.Generic.List<FORMATETC>();
        public ClipObject(ZData data)
        {
            d = data;
            foreach (var f0 in d.ClipboardPictureFormats())
            {
                var f = f0; STGMEDIUM m;
                try { if (d.Render(ref f, out m) && m.unionmember != IntPtr.Zero) { N.ReleaseStgMedium(ref m); pics.Add(f0); } else G.Log("copy: picture format " + f0.cfFormat + " gave nothing"); }
                catch (Exception e) { G.Log("copy: picture format " + f0.cfFormat + " failed: " + e.Message); }
            }
        }
        public string Describe() { var sb = new StringBuilder("EmbedSource,ObjDesc"); foreach (var f in pics) sb.Append("," + f.cfFormat); return sb.ToString(); }
        FORMATETC[] All()
        {
            var list = new System.Collections.Generic.List<FORMATETC>();
            list.Add(ZData.F(G.CF_EMBEDSOURCE, TYMED.TYMED_ISTORAGE));
            list.Add(ZData.F(G.CF_OBJDESC, TYMED.TYMED_HGLOBAL));
            list.AddRange(pics);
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
                d.SaveForClipboard(stg); stg.Commit(0); G.Log("copy: Embed Source rendered (GetData), cache " + ZData.LastCache);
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
                d.SaveForClipboard(stg); stg.Commit(0); G.Log("copy: Embed Source rendered (GetDataHere), cache " + ZData.LastCache); return;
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
    [ComVisible(true), ClassInterface(ClassInterfaceType.None), Guid("7A3C2E51-9D4B-4F7E-B1C6-2E8F5A9D0C31")]
    // StandardOleMarshalObject: without it .NET objects are thread-neutral, so calls from Word arrive on random RPC
    // threads instead of the server's own thread (Microsoft's VSTO docs show the same E_NOINTERFACE / hang symptoms)
    public class ZObject : StandardOleMarshalObject, IOleObject, IDataObject, IPersistStorage, ICustomQueryInterface
    {
        // every interface request from Office is logged; the three interfaces Office needs are handed out explicitly
        internal static readonly System.Collections.Generic.Dictionary<Guid, string> QIN = new System.Collections.Generic.Dictionary<Guid, string> {
            { new Guid("00000112-0000-0000-C000-000000000046"), "IOleObject" }, { new Guid("0000010E-0000-0000-C000-000000000046"), "IDataObject" },
            { new Guid("0000010A-0000-0000-C000-000000000046"), "IPersistStorage" }, { new Guid("0000010C-0000-0000-C000-000000000046"), "IPersist" },
            { new Guid("00000126-0000-0000-C000-000000000046"), "IRunnableObject" }, { new Guid("0000011E-0000-0000-C000-000000000046"), "IOleCache" },
            { new Guid("00000128-0000-0000-C000-000000000046"), "IOleCache2" }, { new Guid("00000129-0000-0000-C000-000000000046"), "IOleCacheControl" },
            { new Guid("0000010D-0000-0000-C000-000000000046"), "IViewObject" }, { new Guid("00000127-0000-0000-C000-000000000046"), "IViewObject2" },
            { new Guid("0000011D-0000-0000-C000-000000000046"), "IOleLink" }, { new Guid("00000019-0000-0000-C000-000000000046"), "IExternalConnection" },
            { new Guid("00000003-0000-0000-C000-000000000046"), "IMarshal" }, { new Guid("00000018-0000-0000-C000-000000000046"), "IStdMarshalInfo" },
            { new Guid("ECC8691B-C1DB-4DC0-855E-65F6C551AF49"), "INoMarshal" }, { new Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90"), "IAgileObject" },
            { new Guid("00000113-0000-0000-C000-000000000046"), "IOleInPlaceObject" }, { new Guid("00000122-0000-0000-C000-000000000046"), "IDropTarget" },
            { new Guid("0000011B-0000-0000-C000-000000000046"), "IOleContainer" }, { new Guid("00020400-0000-0000-C000-000000000046"), "IDispatch" },
            { new Guid("0000001B-0000-0000-C000-000000000046"), "IdentityUnmarshal" }, { new Guid("00000144-0000-0000-C000-000000000046"), "IRpcOptions" },
            { new Guid("00000131-0000-0000-C000-000000000046"), "IRemUnknown" }, { new Guid("0000000F-0000-0000-C000-000000000046"), "IMoniker" } };
        public CustomQueryInterfaceResult GetInterface(ref Guid iid, out IntPtr ppv)
        {
            ppv = IntPtr.Zero; string n; if (!QIN.TryGetValue(iid, out n)) n = iid.ToString("B");
            Type t = null;
            if (n == "IDataObject") t = typeof(IDataObject);
            else if (n == "IOleObject") t = typeof(IOleObject);
            else if (n == "IPersistStorage" || n == "IPersist") t = typeof(IPersistStorage);
            if (t != null)
            {
                try { ppv = Marshal.GetComInterfaceForObject(this, t, CustomQueryInterfaceMode.Ignore); G.Log("server: QI " + n + " ok"); return CustomQueryInterfaceResult.Handled; }
                catch (Exception e) { G.Log("server: QI " + n + " failed: " + e.Message); return CustomQueryInterfaceResult.Failed; }
            }
            G.Log("server: QI " + n + " (left to .NET)");
            return CustomQueryInterfaceResult.NotHandled;
        }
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

        public ZObject() { N.CreateOleAdviseHolder(out oah); N.CreateDataAdviseHolder(out dah); Program.ObjectCreated(this); G.Log("server: object created on thread " + Thread.CurrentThread.ManagedThreadId + " " + Thread.CurrentThread.GetApartmentState()); }

        // IPersistStorage
        public int GetClassID(out Guid c) { c = G.CLSID; return 0; }
        public int IsDirty() { return dirty ? 0 : 1; }
        public int InitNew(IStorage stg) { G.Log("server: InitNew"); d = new ZData { Png = ZData.BlankPng() }; dirty = true; return 0; }
        public int Load(IStorage stg) { try { d.Load(stg); dirty = false; G.Log("server: Load " + d.Json.Length + " bytes"); return 0; } catch (Exception e) { G.Log("Load " + e); return unchecked((int)0x80004005); } }
        public int Save(IStorage stg, bool same) { try { d.Save(stg); G.Log("server: Save"); return 0; } catch (Exception e) { G.Log("Save " + e); return unchecked((int)0x80004005); } }
        public int SaveCompleted(IStorage stg) { dirty = false; try { oah.SendOnSave(); } catch { } return 0; }
        public int HandsOffStorage() { return 0; }

        // IOleObject
        public int SetClientSite(IOleClientSite s) { G.Log("server: SetClientSite " + (s != null)); site = s; return 0; }
        public int GetClientSite(out IOleClientSite s) { s = site; return 0; }
        public int SetHostNames(string app, string obj) { G.Log("server: host " + app); if (!string.IsNullOrEmpty(app)) host = app; return 0; }
        public int Close(uint opt)
        {
            G.Log("server: Close " + opt);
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
            G.Log("server: DoVerb " + verb);
            if (verb == -3 /*HIDE*/) return 0;
            try { if (s != null) site = s; var sw = Stopwatch.StartNew(); StartEditing(); G.Log("server: DoVerb done in " + sw.ElapsedMilliseconds + " ms"); return 0; }
            catch (Exception e) { G.Log("DoVerb " + e); MessageBox.Show("无法启动 OpenDraw：" + e.Message, "OpenDraw"); return unchecked((int)0x80004005); }
        }
        public int EnumVerbs(out IntPtr e) { e = IntPtr.Zero; return 0x00040000; } // OLE_S_USEREG
        public int Update() { return 0; }
        public int IsUpToDate() { return 0; }
        public int GetUserClassID(out Guid c) { c = G.CLSID; return 0; }
        public int GetUserType(uint f, out IntPtr n) { n = IntPtr.Zero; return 0x00040000; }
        public int SetExtent(uint a, ref SIZEL s) { return 0; }
        public int GetExtent(uint a, out SIZEL s) { s = new SIZEL { cx = d.Cx, cy = d.Cy }; G.Log("server: GetExtent " + a); return 0; }
        public int Advise(IAdviseSink s, out int c) { G.Log("server: Advise"); return oah.Advise(s, out c); }
        public int Unadvise(int c) { return oah.Unadvise(c); }
        public int EnumAdvise(out IntPtr e) { return oah.EnumAdvise(out e); }
        public int GetMiscStatus(uint a, out uint st) { st = 0; return 0; }
        public int SetColorScheme(IntPtr p) { return unchecked((int)0x80004001); }

        // IDataObject
        public void GetData(ref FORMATETC f, out STGMEDIUM m)
        {
            G.Log("server: GetData " + f.cfFormat + "/" + f.tymed);
            if (d.Render(ref f, out m)) return;
            G.Log("server: GetData unsupported " + f.cfFormat + "/" + f.tymed);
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
        public int DAdvise(ref FORMATETC f, ADVF a, IAdviseSink s, out int c) { G.Log("server: DAdvise " + f.cfFormat + " " + a); return dah.Advise(this, ref f, (int)a, s, out c); }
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
            fw.Changed += (o, e) => Program.Mta(Reload); fw.Created += (o, e) => Program.Mta(Reload); fw.Renamed += (o, e) => Program.Mta(Reload);
            fw.EnableRaisingEvents = true;
            var psi = new ProcessStartInfo(exe, "--ole-edit \"" + dir + "\" --ole-host \"" + host.Replace("\"", "") + "\"") { UseShellExecute = false };
            editor = Process.Start(psi);
            editor.EnableRaisingEvents = true;
            editor.Exited += (o, e) => Program.Mta(EditorClosed);
            G.Log("server: editor started, pid " + editor.Id);
            // tell Office after DoVerb has returned, so Office is never kept waiting
            Program.Mta(() => { try { if (site != null) { site.ShowObject(); site.OnShowWindow(true); } G.Log("server: told Office the editor is open"); } catch (Exception e) { G.Log("server: ShowObject " + e.Message); } });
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
    public class Factory : StandardOleMarshalObject, IClassFactory
    {
        public int CreateInstance(IntPtr outer, ref Guid riid, out IntPtr obj)
        {
            obj = IntPtr.Zero;
            if (outer != IntPtr.Zero) return unchecked((int)0x80040110); // CLASS_E_NOAGGREGATION
            G.Log("server: CreateInstance " + riid); var o = new ZObject();
            IntPtr unk = Marshal.GetIUnknownForObject(o);
            try { return Marshal.QueryInterface(unk, ref riid, out obj); } finally { Marshal.Release(unk); }
        }
        public int LockServer(bool l) { Program.Lock(l); return 0; }
    }

    // --selftest: does what Word does when it pastes, step by step, and prints JSON
    static class SelfTest
    {
        static StringBuilder sb = new StringBuilder("{");
        static void P(string k, string v) { var piece = (sb.Length > 1 ? "," : "") + ("\"" + k + "\":" + (v == null ? "null" : "\"" + A(v.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " ").Replace("\t", " ")) + "\"")); sb.Append(piece); Console.Out.Write(piece); Console.Out.Flush(); G.Log("selftest " + k + " = " + v); }
        static string A(string v) { var o = new StringBuilder(); foreach (char ch in v) { if (ch < 128) o.Append(ch); else o.Append("\\u" + ((int)ch).ToString("x4")); } return o.ToString(); }
        static string H(int hr) { return "0x" + hr.ToString("X8"); }
        public static int Run()
        {
            Console.Out.Write("{"); Console.Out.Flush();
            try { Steps(); } catch (Exception e) { P("exception", e.ToString()); }
            sb.Append("}"); Console.Out.Write("}"); Console.Out.Flush(); return 0;
        }
        static void Steps()
        {
            IDataObject d; int hr = N.OleGetClipboard(out d); P("OleGetClipboard", H(hr)); if (hr < 0 || d == null) return;
            var names = new System.Collections.Generic.List<string>();
            try
            {
                var e = d.EnumFormatEtc(DATADIR.DATADIR_GET); var a = new FORMATETC[1]; var got = new int[1];
                while (e.Next(1, a, got) == 0 && got[0] == 1) { var nb = new StringBuilder(128); names.Add((GetClipboardFormatName((uint)(ushort)a[0].cfFormat, nb, 128) > 0 ? nb.ToString() : "#" + (ushort)a[0].cfFormat) + "/" + (int)a[0].tymed); }
            }
            catch (Exception e) { names.Add("enum failed " + e.Message); }
            P("formats", string.Join(", ", names));
            P("OleQueryCreateFromData", H(N.OleQueryCreateFromData(d)) + " (0x00000000 = embeddable, 0x00040002 = picture only)");
            // object descriptor
            try
            {
                var f = ZData.F(G.CF_OBJDESC, TYMED.TYMED_HGLOBAL); STGMEDIUM m; d.GetData(ref f, out m);
                IntPtr p = N.GlobalLock(m.unionmember); int size = (int)N.GlobalSize(m.unionmember); var b = new byte[size]; Marshal.Copy(p, b, 0, size); N.GlobalUnlock(m.unionmember); N.ReleaseStgMedium(ref m);
                var g = new byte[16]; Array.Copy(b, 4, g, 0, 16); var clsid = new Guid(g);
                int o1 = BitConverter.ToInt32(b, 44); string full = o1 > 0 && o1 < size ? Encoding.Unicode.GetString(b, o1, size - o1).Split('\0')[0] : "";
                P("objDescClsid", clsid.ToString("B")); P("objDescType", full); P("objDescSize", BitConverter.ToInt32(b, 24) + "x" + BitConverter.ToInt32(b, 28));
                IntPtr nm; int h2 = N.OleRegGetUserType(ref clsid, 1, out nm); P("OleRegGetUserType", H(h2) + " " + (nm != IntPtr.Zero ? Marshal.PtrToStringUni(nm) : "")); if (nm != IntPtr.Zero) N.CoTaskMemFree(nm);
            }
            catch (Exception e) { P("objDesc", "failed " + e.Message); }
            // embed source storage contents
            try
            {
                var f = ZData.F(G.CF_EMBEDSOURCE, TYMED.TYMED_ISTORAGE); STGMEDIUM m; d.GetData(ref f, out m);
                var stg = (IStorage)Marshal.GetObjectForIUnknown(m.unionmember); Guid c; N.ReadClassStg(stg, out c);
                var list = new System.Collections.Generic.List<string>(); IntPtr pe; stg.EnumElements(0, IntPtr.Zero, 0, out pe);
                var en = (IEnumSTATSTG)Marshal.GetObjectForIUnknown(pe); Marshal.Release(pe); var st = new STATSTG[1]; uint n;
                while (en.Next(1, st, out n) == 0 && n == 1) list.Add(st[0].pwcsName.Replace("\u0001", "\\1").Replace("\u0002", "\\2").Replace("\u0003", "\\3") + "(" + st[0].cbSize + ")");
                P("embedSourceClass", c.ToString("B")); P("embedSourceStreams", string.Join(", ", list));
                N.ReleaseStgMedium(ref m);
            }
            catch (Exception e) { P("embedSource", "failed " + e.Message); }
            // create the object the way a container does
            IntPtr lb; N.CreateILockBytesOnHGlobal(IntPtr.Zero, true, out lb); IStorage s2; N.StgCreateDocfileOnILockBytes(lb, N.STGM_RW_SHARE_EXCL_CREATE, 0, out s2); Marshal.Release(lb);
            Guid iid = typeof(IOleObject).GUID; IntPtr obj;
            hr = N.OleCreateFromData(d, ref iid, 1 /*OLERENDER_DRAW*/, IntPtr.Zero, null, s2, out obj); P("OleCreateFromData", H(hr)); if (hr < 0 || obj == IntPtr.Zero) return;
            try
            {
                var oo = (IOleObject)Marshal.GetObjectForIUnknown(obj); Guid uc; oo.GetUserClassID(out uc); P("objectClass", uc.ToString("B"));
                SIZEL sz; P("GetExtent", H(oo.GetExtent(1, out sz)) + " " + sz.cx + "x" + sz.cy);
                IntPtr hdc = N.CreateEnhMetaFile(IntPtr.Zero, null, IntPtr.Zero, null); var r = new RECT { right = 400, bottom = 200 };
                int hd = N.OleDraw(obj, 1, hdc, ref r); IntPtr emf = N.CloseEnhMetaFile(hdc); uint bytes = N.GetEnhMetaFileBits(emf, 0, null); N.DeleteEnhMetaFile(emf);
                P("OleDraw (without OpenDraw running)", H(hd) + ", " + bytes + " bytes drawn");
                // start the server the way Office does, once per registration style, and keep the first one that answers
                string good = null;
                foreach (var mode in new[] { Program.ReadMode(), "mta", "sta2", "sta1", "clr" })
                {
                    if (good != null) break;
                    if (sb.ToString().Contains("\"activate_" + mode + "\"")) continue;
                    KillOthers(); Program.WriteMode(mode);
                    int ahr = -1; var sw = Stopwatch.StartNew();
                    var th = new Thread(() =>
                    {
                        Guid cl = G.CLSID, iu = new Guid("00000000-0000-0000-C000-000000000046"); IntPtr o;
                        ahr = N.CoCreateInstance(ref cl, IntPtr.Zero, 4 /*CLSCTX_LOCAL_SERVER*/, ref iu, out o);
                        if (o != IntPtr.Zero) Marshal.Release(o);
                    }) { IsBackground = true };
                    th.SetApartmentState(ApartmentState.MTA); th.Start();
                    bool done = th.Join(20000);
                    P("activate_" + mode, done ? H(ahr) + " in " + sw.ElapsedMilliseconds + " ms" : "no answer in 20 s");
                    if (done && ahr >= 0) good = mode;
                }
                KillOthers();
                if (good == null)
                {
                    // Windows did not hand our request to a server it started. Try a server that is already running.
                    foreach (var mode in new[] { "sta2", "clr" })
                    {
                        if (good != null) break;
                        Program.WriteMode(mode);
                        string me = System.Reflection.Assembly.GetExecutingAssembly().Location;
                        var sp = Process.Start(new ProcessStartInfo(me, "-Embedding") { UseShellExecute = false });
                        Thread.Sleep(3000);
                        int ahr = -1; var sw = Stopwatch.StartNew();
                        var th = new Thread(() =>
                        {
                            Guid cl = G.CLSID, iu = new Guid("00000000-0000-0000-C000-000000000046"); IntPtr o;
                            ahr = N.CoCreateInstance(ref cl, IntPtr.Zero, 4, ref iu, out o); if (o != IntPtr.Zero) Marshal.Release(o);
                        }) { IsBackground = true };
                        th.SetApartmentState(ApartmentState.MTA); th.Start();
                        bool done = th.Join(15000);
                        P("prestarted_" + mode, done ? H(ahr) + " in " + sw.ElapsedMilliseconds + " ms" : "no answer in 15 s");
                        KillOthers();
                        if (done && ahr >= 0) { good = mode; Program.WriteMode(mode); Program.EnsurePersistent(true); P("startup", "persistent background server (starts at logon)"); }
                    }
                }
                else if (Program.ReadStartup() == "persist") { Program.EnsurePersistent(false); P("startup", "on demand"); }
                if (good != null) { Program.WriteMode(good); P("serverMode", good); } else { Program.WriteMode("mta"); P("serverMode", "none of the styles answered"); }
                P("client", Who.Me());
                P("dcomEvents", Who.DcomEvents());
                if (good == null) P("OleRun (starts the OpenDraw server)", "skipped: the server did not answer");
                else
                {
                    G.Log("selftest: OleRun starting"); int hrun = N.OleRun(obj); P("OleRun (starts the OpenDraw server)", H(hrun));
                    // ask the running server for each interface Office uses, so a refusal is named
                    var probe = new StringBuilder(); var th = new Thread(() =>
                    {
                        Guid cl = G.CLSID, iu = new Guid("00000000-0000-0000-C000-000000000046"); IntPtr o;
                        int chr = N.CoCreateInstance(ref cl, IntPtr.Zero, 4, ref iu, out o); probe.Append("create " + H(chr));
                        if (o == IntPtr.Zero) return;
                        foreach (var kv in ZObject.QIN)
                        {
                            if (!new[] { "IOleObject", "IDataObject", "IPersistStorage", "IPersist", "IRunnableObject", "IOleCache", "IViewObject", "IExternalConnection" }.Contains(kv.Value)) continue;
                            Guid g = kv.Key; IntPtr q; int qhr = Marshal.QueryInterface(o, ref g, out q); if (q != IntPtr.Zero) Marshal.Release(q);
                            probe.Append(", " + kv.Value + " " + (qhr == 0 ? "ok" : H(qhr)));
                        }
                        Marshal.Release(o);
                    }) { IsBackground = true };
                    th.SetApartmentState(ApartmentState.MTA); th.Start();
                    P("serverInterfaces", th.Join(15000) ? probe.ToString() : "no answer in 15 s (" + probe + ")");
                }
                P("Close", H(oo.Close(1)));
                Marshal.ReleaseComObject(oo);
            }
            catch (Exception e) { P("object", "failed " + e.Message); }
            finally { Marshal.Release(obj); }
        }
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClipboardFormatName(uint f, StringBuilder sb, int n);
        static void KillOthers()
        {
            int me = Process.GetCurrentProcess().Id, n = 0;
            foreach (var p in Process.GetProcessesByName("opendraw-ole")) { try { if (p.Id != me) { p.Kill(); p.WaitForExit(3000); n++; } } catch { } }
            if (n > 0) G.Log("selftest: stopped " + n + " other helper(s)");
        }
    }

    static class Who
    {
        public static string Me()
        {
            try
            {
                var id = System.Security.Principal.WindowsIdentity.GetCurrent();
                bool admin = new System.Security.Principal.WindowsPrincipal(id).IsInRole(System.Security.Principal.WindowsBuiltInRole.Administrator);
                return id.Name + " " + id.User + " session " + Process.GetCurrentProcess().SessionId + (admin ? " elevated" : " not elevated") + (Environment.Is64BitProcess ? " 64-bit" : " 32-bit") + " desktop " + Desktop();
            }
            catch (Exception e) { return "? " + e.Message; }
        }
        [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
        [DllImport("user32.dll")] static extern IntPtr GetThreadDesktop(int tid);
        [DllImport("kernel32.dll")] static extern int GetCurrentThreadId();
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int index, StringBuilder sb, int len, out int needed);
        static string ObjName(IntPtr h) { var sb = new StringBuilder(256); int n; return h != IntPtr.Zero && GetUserObjectInformation(h, 2 /*UOI_NAME*/, sb, 512, out n) ? sb.ToString() : "?"; }
        // window station \ desktop: Windows only hands a running server to clients on the same one
        public static string Desktop() { try { return ObjName(GetProcessWindowStation()) + "\\" + ObjName(GetThreadDesktop(GetCurrentThreadId())); } catch (Exception e) { return "? " + e.Message; } }
        // DCOM errors Windows wrote to the System event log in the last 2 days that mention our class or exe
        public static string DcomEvents()
        {
            var list = new System.Collections.Generic.List<string>();
            try
            {
                var q = new System.Diagnostics.Eventing.Reader.EventLogQuery("System", System.Diagnostics.Eventing.Reader.PathType.LogName,
                    "*[System[Provider[@Name='Microsoft-Windows-DistributedCOM'] and TimeCreated[timediff(@SystemTime) <= 172800000]]]") { ReverseDirection = true };
                using (var r = new System.Diagnostics.Eventing.Reader.EventLogReader(q))
                {
                    int seen = 0;
                    for (var e = r.ReadEvent(); e != null && seen < 300 && list.Count < 6; e = r.ReadEvent(), seen++)
                    {
                        string msg = null; try { msg = e.FormatDescription(); } catch { }
                        if (string.IsNullOrEmpty(msg)) { var sbp = new StringBuilder(); foreach (var pp in e.Properties) sbp.Append(pp.Value + " | "); msg = sbp.ToString(); }
                        if (msg.IndexOf("7A3C2E51", StringComparison.OrdinalIgnoreCase) >= 0 || msg.IndexOf("opendraw", StringComparison.OrdinalIgnoreCase) >= 0)
                            list.Add("[" + e.Id + " " + e.TimeCreated + "] " + msg.Replace("\r", " ").Replace("\n", " "));
                    }
                    if (list.Count == 0) list.Add("none among the last " + seen + " DCOM events");
                }
            }
            catch (Exception e) { list.Add("could not read: " + e.Message); }
            return string.Join(" || ", list);
        }
    }

    static class Program
    {
        static Control ui;
        static int objects, locks;
        static uint cookie;
        static bool hadObject;

        public static void Ui(Action a) { try { if (ui != null && ui.IsHandleCreated) ui.BeginInvoke(a); } catch (Exception e) { G.Log("Ui " + e); } }
        public static void ObjectCreated(ZObject o) { Interlocked.Increment(ref objects); hadObject = true; }
        // Office calls the server on COM's own threads (multithreaded apartment). Work that calls back into Office
        // (data changed, save) runs one at a time on the server's MTA worker thread.
        static readonly System.Collections.Concurrent.BlockingCollection<Action> work = new System.Collections.Concurrent.BlockingCollection<Action>();
        public static void Mta(Action a) { if (Mode == "mta") work.Add(a); else Ui(a); }
        // how the server offers its class to COM; chosen by the self-test (HKCU\Software\ZMDraw OleServerMode)
        public static string Mode = "mta";
        public static string ReadMode() { try { using (var k = Registry.CurrentUser.OpenSubKey(@"Software\ZMDraw")) { var v = k?.GetValue("OleServerMode") as string; if (v == "mta" || v == "sta1" || v == "sta2" || v == "clr") return v; } } catch { } return "mta"; }
        public static void WriteMode(string m) { try { using (var k = Registry.CurrentUser.CreateSubKey(@"Software\ZMDraw")) k.SetValue("OleServerMode", m); } catch (Exception e) { G.Log("WriteMode " + e.Message); } }
        static void MtaLoop()
        {
            G.Log("server: mta thread " + Thread.CurrentThread.GetApartmentState());
            int h0 = N.CoInitializeEx(IntPtr.Zero, 0 /*COINIT_MULTITHREADED*/); G.Log("server: CoInitializeEx " + h0.ToString("X"));
            Guid c = G.CLSID; var fac = new Factory(); G.Log("server: registering");
            int hr = N.CoRegisterClassObject(ref c, fac, 4 /*CLSCTX_LOCAL_SERVER*/, 1 /*REGCLS_MULTIPLEUSE*/, out cookie);
            G.Log("server: CoRegisterClassObject " + hr.ToString("X"));
            if (hr < 0) { G.Log("CoRegisterClassObject " + hr.ToString("X")); regResult = hr; regDone.Set(); return; }
            G.Log("server: class registered (MTA)");
            regResult = 0; regDone.Set();
            foreach (var a in work.GetConsumingEnumerable()) { try { a(); } catch (Exception e) { G.Log("server work " + e); } }
            N.CoRevokeClassObject(cookie); G.Log("server: class revoked");
        }
        static readonly ManualResetEvent regDone = new ManualResetEvent(false);
        static int regResult = -1;
        public static void ObjectGone(ZObject o)
        {
            try { N.CoDisconnectObject(o, 0); } catch { }
            if (Interlocked.Decrement(ref objects) < 0) Interlocked.Exchange(ref objects, 0); G.Log("server: object gone, " + objects + " left"); Ui(MaybeExit);
        }
        public static void Lock(bool l) { if (l) Interlocked.Increment(ref locks); else Interlocked.Decrement(ref locks); Ui(MaybeExit); }
        static bool Persist; static Mutex serverMutex;
        static string ParentName()
        {
            try
            {
                var pbi = new PBI(); int ret; N.NtQueryInformationProcess(Process.GetCurrentProcess().Handle, 0, ref pbi, Marshal.SizeOf(pbi), out ret);
                int pp = pbi.parent.ToInt32(); string n = "?"; try { n = Process.GetProcessById(pp).ProcessName; } catch { }
                return n + " (" + pp + ")";
            }
            catch (Exception e) { return "? " + e.Message; }
        }
        public static string ReadStartup() { try { using (var k = Registry.CurrentUser.OpenSubKey(@"Software\ZMDraw")) return (k?.GetValue("OleStartup") as string) ?? ""; } catch { return ""; } }
        // background server started at logon and by OpenDraw: used when Windows does not accept a server it starts itself
        public static void EnsurePersistent(bool on)
        {
            string me = System.Reflection.Assembly.GetExecutingAssembly().Location;
            try
            {
                using (var k = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run"))
                { if (on) k.SetValue("OpenDrawOle", "\"" + me + "\" -Embedding --persist"); else k.DeleteValue("OpenDrawOle", false); }
                using (var k = Registry.CurrentUser.CreateSubKey(@"Software\ZMDraw")) k.SetValue("OleStartup", on ? "persist" : "");
            }
            catch (Exception e) { G.Log("persist setting " + e.Message); }
            if (on)
            {
                bool running = false; try { Mutex m; running = Mutex.TryOpenExisting("Local\\OpenDrawOleServer", out m); if (m != null) m.Dispose(); } catch { }
                if (!running) try { Process.Start(new ProcessStartInfo(me, "-Embedding --persist") { UseShellExecute = false }); G.Log("persistent server started"); } catch (Exception e) { G.Log("persist start " + e.Message); }
            }
        }
        static void MaybeExit() { if (Persist) return; if (objects <= 0 && locks <= 0 && hadObject) { var t = new System.Windows.Forms.Timer { Interval = 1500 }; t.Tick += (s, e) => { t.Stop(); if (objects <= 0 && locks <= 0) Application.ExitThread(); }; t.Start(); } }
        public static void Activate(Process p) { try { p.Refresh(); N.SetForegroundWindow(p.MainWindowHandle); } catch { } }

        public static string EditorPath()
        {
            using (var k = Registry.CurrentUser.OpenSubKey(@"Software\ZMDraw")) return k?.GetValue("Editor") as string;
        }

        static RegistryHive Hive = RegistryHive.CurrentUser;
        // write to both the 64-bit and the 32-bit registry views: 32-bit Office only looks in the 32-bit view (Wow6432Node)
        static void SetKey(string path, string name, string value)
        {
            foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
                try { using (var b = RegistryKey.OpenBaseKey(Hive, view)) using (var k = b.CreateSubKey(@"Software\Classes\" + path)) k.SetValue(name ?? "", value); }
                catch (Exception e) { G.Log("register " + view + " " + path + ": " + e.Message); }
        }
        static string QV(RegistryHive h, RegistryView v, string sub, string name = "") { try { using (var b = RegistryKey.OpenBaseKey(h, v)) using (var k = b.OpenSubKey(sub)) return k == null ? null : (k.GetValue(name) as string); } catch { return null; } }
        [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr h);
        [DllImport("user32.dll")] static extern bool CloseClipboard();
        [DllImport("user32.dll")] static extern uint EnumClipboardFormats(uint f);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClipboardFormatName(uint f, StringBuilder sb, int n);
        static string ClipFormats()
        {
            var list = new System.Collections.Generic.List<string>();
            for (int i = 0; i < 10 && !OpenClipboard(IntPtr.Zero); i++) Thread.Sleep(50);
            try { uint f = 0; while ((f = EnumClipboardFormats(f)) != 0) { var sb = new StringBuilder(128); list.Add(GetClipboardFormatName(f, sb, 128) > 0 ? sb.ToString() : ("#" + f)); } }
            finally { CloseClipboard(); }
            return string.Join(", ", list);
        }
        static string Q(RegistryKey root, string sub) { try { using (var k = root.OpenSubKey(sub)) return k == null ? null : (k.GetValue("") as string); } catch { return null; } }
        static string J(string v) { return v == null ? "null" : "\"" + v.Replace("\\", "\\\\").Replace("\"", "\\\"") + "\""; }
        // --status: one line of JSON for the diagnostics dialog
        static int Status()
        {
            string c = @"Software\Classes\CLSID\" + G.CLSID_STR;
            string u = Q(Registry.CurrentUser, c + @"\LocalServer32"), m = Q(Registry.LocalMachine, c + @"\LocalServer32");
            string u32 = QV(RegistryHive.CurrentUser, RegistryView.Registry32, c + @"\LocalServer32"), m32 = QV(RegistryHive.LocalMachine, RegistryView.Registry32, c + @"\LocalServer32");
            string office = QV(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\Microsoft\Office\ClickToRun\Configuration", "Platform")
                ?? QV(RegistryHive.LocalMachine, RegistryView.Registry64, @"SOFTWARE\Microsoft\Office\16.0\Outlook", "Bitness")
                ?? QV(RegistryHive.LocalMachine, RegistryView.Registry32, @"SOFTWARE\Microsoft\Office\16.0\Outlook", "Bitness");
            string cf = ""; try { cf = ClipFormats(); } catch { }
            string uh = Q(Registry.CurrentUser, c + @"\InprocHandler32"), mh = Q(Registry.LocalMachine, c + @"\InprocHandler32");
            int net = 0; try { using (var k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full")) net = k == null ? 0 : (int)k.GetValue("Release", 0); } catch { }
            string me = System.Reflection.Assembly.GetExecutingAssembly().Location;
            Func<string, bool> ex = v => { if (v == null) return false; var t = v.Trim().Trim('"'); return File.Exists(t); };
            Console.Out.Write("{\"me\":" + J(me) + ",\"userServer\":" + J(u) + ",\"userServerExists\":" + (ex(u) ? "true" : "false") + ",\"userHandler\":" + J(uh)
                + ",\"machineServer\":" + J(m) + ",\"machineServerExists\":" + (ex(m) ? "true" : "false") + ",\"machineHandler\":" + J(mh) + ",\"userServer32\":" + J(u32) + ",\"machineServer32\":" + J(m32) + ",\"officePlatform\":" + J(office) + ",\"clipboard\":" + J(cf) + ",\"netRelease\":" + net + ",\"is64\":" + (Environment.Is64BitProcess ? "true" : "false") + "}");
            Console.Out.Flush(); return 0;
        }
        static void Register(string editor)
        {
            string me = System.Reflection.Assembly.GetExecutingAssembly().Location;
            string c = @"CLSID\" + G.CLSID_STR;
            SetKey(G.PROGID, null, G.USERTYPE); SetKey(G.PROGID + @"\CLSID", null, G.CLSID_STR); SetKey(G.PROGID + @"\Insertable", null, "");
            SetKey(G.PROGID_VI, null, G.USERTYPE); SetKey(G.PROGID_VI + @"\CLSID", null, G.CLSID_STR); SetKey(G.PROGID_VI + @"\CurVer", null, G.PROGID);
            SetKey(c, null, G.USERTYPE);
            // the server exe is AnyCPU, so it always runs 64-bit on 64-bit Windows. Registering it in the 32-bit view
            // as well made Windows treat it as a 32-bit server for 32-bit clients and wait for a 32-bit registration
            // that never comes (DCOM 10010). So LocalServer32 lives in the 64-bit view only; 32-bit Office then
            // falls back to it (PreferredServerBitness default: "32-bit if available, otherwise 64-bit").
            if (Environment.Is64BitOperatingSystem)
            {
                try { using (var b = RegistryKey.OpenBaseKey(Hive, RegistryView.Registry64)) using (var k = b.CreateSubKey(@"Software\Classes\" + c + @"\LocalServer32")) k.SetValue("", "\"" + me + "\""); }
                catch (Exception e) { G.Log("register LocalServer32: " + e.Message); }
                try { using (var b = RegistryKey.OpenBaseKey(Hive, RegistryView.Registry32)) b.DeleteSubKeyTree(@"Software\Classes\" + c + @"\LocalServer32", false); } catch { }
            }
            else SetKey(c + @"\LocalServer32", null, "\"" + me + "\"");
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
            try { using (var k = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run")) k.DeleteValue("OpenDrawOle", false); } catch { }
            foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
                foreach (var p in new[] { @"Software\Classes\" + G.PROGID, @"Software\Classes\" + G.PROGID_VI, @"Software\Classes\CLSID\" + G.CLSID_STR })
                    try { using (var b = RegistryKey.OpenBaseKey(RegistryHive.CurrentUser, view)) b.DeleteSubKeyTree(p, false); } catch { }
        }

        static int Copy(string dir)
        {
            var d = ZData.FromFolder(dir);
            var obj = new ClipObject(d);
            G.Log("copy: emf " + ZData.LastEmf);
            G.Log("copy: " + d.Json.Length + " bytes of drawing, " + (d.Png == null ? 0 : d.Png.Length) + " bytes png, size " + d.Cx + "x" + d.Cy + ", formats " + obj.Describe());
            int hr = 0;
            for (int i = 0; i < 10; i++) { hr = N.OleSetClipboard(obj); if (hr >= 0) break; Thread.Sleep(80); } // clipboard may be busy
            if (hr < 0) { G.Log("OleSetClipboard " + hr.ToString("X")); return 2; }
            if (Array.IndexOf(Environment.GetCommandLineArgs(), "--stay") > 0)
            {
                // like other programs: keep the object on the clipboard alive while it is there (Word talks to it directly),
                // flush it when this process has to end
                bool es0 = N.IsClipboardFormatAvailable((uint)(ushort)G.CF_EMBEDSOURCE);
                G.Log("copy: live on clipboard, Embed Source=" + es0);
                Console.Out.WriteLine(es0 ? "OK" : "NOEMBED"); Console.Out.Flush();
                var t0 = DateTime.Now; var tm = new System.Windows.Forms.Timer { Interval = 1000 };
                tm.Tick += (s, e) =>
                {
                    if (N.OleIsCurrentClipboard(obj) != 0) { tm.Stop(); G.Log("copy: clipboard taken over, helper exits"); Application.ExitThread(); return; }
                    if ((DateTime.Now - t0).TotalHours > 12) { tm.Stop(); N.OleFlushClipboard(); G.Log("copy: flushed after 12 h"); Application.ExitThread(); }
                };
                tm.Start(); Application.ApplicationExit += (s, e) => { try { if (N.OleIsCurrentClipboard(obj) == 0) N.OleFlushClipboard(); } catch { } };
                Microsoft.Win32.SystemEvents.SessionEnding += (s, e) => { try { if (N.OleIsCurrentClipboard(obj) == 0) N.OleFlushClipboard(); } catch { } };
                Application.Run();
                return es0 ? 0 : 5;
            }
            hr = N.OleFlushClipboard();
            if (hr < 0) { G.Log("OleFlushClipboard " + hr.ToString("X")); return 3; }
            bool es = N.IsClipboardFormatAvailable((uint)(ushort)G.CF_EMBEDSOURCE), od = N.IsClipboardFormatAvailable((uint)(ushort)G.CF_OBJDESC);
            G.Log("copy: clipboard now has Embed Source=" + es + ", Object Descriptor=" + od);
            return es ? 0 : 5;
        }

        [STAThread]
        static int Main(string[] args)
        {
            try
            {
                try { N.SetProcessDPIAware(); } catch { }
                N.OleInitialize(IntPtr.Zero);
                string a0 = args.Length > 0 ? args[0].ToLowerInvariant() : "";
                if (a0 == "--register") { Register(args.Length > 1 ? args[1] : null); G.Log("registered for this user"); if (ReadStartup() == "persist") EnsurePersistent(true); return 0; }
                if (a0 == "--register-machine") { Hive = RegistryHive.LocalMachine; Register(args.Length > 1 ? args[1] : null); G.Log("registered for all users"); return 0; }
                if (a0 == "--status") return Status();
                if (a0 == "--selftest") return SelfTest.Run();
                if (a0 == "--unregister") { Unregister(); return 0; }
                if (a0 == "--copy" && args.Length > 1) return Copy(args[1]);
                if (a0 == "--read-clip" && args.Length > 1) return ClipReader.Run(args[1]);
                if (a0 == "-embedding" || a0 == "/embedding" || a0 == "-automation")
                {
                    AppDomain.CurrentDomain.UnhandledException += (s, e) => G.Log("server crash " + e.ExceptionObject);
                    // our own call security: no access check for local callers (Word, Outlook), so a strict machine-wide
                    // DCOM default cannot make Windows ignore this server's registration
                    int sec = N.CoInitializeSecurity(IntPtr.Zero, -1, IntPtr.Zero, IntPtr.Zero, 1 /*RPC_C_AUTHN_LEVEL_NONE*/, 3 /*RPC_C_IMP_LEVEL_IMPERSONATE*/, IntPtr.Zero, 0 /*EOAC_NONE*/, IntPtr.Zero);
                    G.Log("server: CoInitializeSecurity " + sec.ToString("X") + ", " + Who.Me());
                    Mode = ReadMode();
                    bool persist = Array.IndexOf(args, "--persist") >= 0;
                    if (persist)
                    {
                        bool created; serverMutex = new Mutex(true, "Local\\OpenDrawOleServer", out created);
                        if (!created) { G.Log("server: a persistent server is already running"); return 0; }
                        if (Mode == "mta") Mode = "sta2";
                    }
                    G.Log("server: parent " + ParentName() + (persist ? ", persistent" : ""));
                    G.Log("server: started (" + string.Join(" ", args) + "), mode " + Mode + ", main thread " + Thread.CurrentThread.GetApartmentState());
                    ui = new Control(); ui.CreateControl(); var _ = ui.Handle;   // timers, and the STA modes' calls
                    Thread mta = null; object clrReg = null; int clrCookie = 0;
                    if (Mode == "mta")
                    {
                        mta = new Thread(MtaLoop) { IsBackground = true, Name = "ole-mta" }; mta.SetApartmentState(ApartmentState.MTA); mta.Start();
                        if (!regDone.WaitOne(10000)) { G.Log("server: MTA registration did not finish in 10 s"); return 4; }
                        if (regResult < 0) return 4;
                    }
                    else if (Mode == "clr")
                    {
                        var rs = new System.Runtime.InteropServices.RegistrationServices(); clrReg = rs;
                        clrCookie = rs.RegisterTypeForComClients(typeof(ZObject), System.Runtime.InteropServices.RegistrationClassContext.LocalServer, System.Runtime.InteropServices.RegistrationConnectionType.MultipleUse);
                        G.Log("server: RegisterTypeForComClients cookie " + clrCookie);
                    }
                    else
                    {
                        Guid c = G.CLSID;
                        int hr = N.CoRegisterClassObject(ref c, new Factory(), 4, Mode == "sta1" ? 0u : 1u, out cookie);
                        G.Log("server: CoRegisterClassObject (" + Mode + ") " + hr.ToString("X")); if (hr < 0) return 4;
                    }
                    G.Log("server: waiting for Office");
                    // if nobody asks for an object within a minute, quit
                    Persist = persist;
                    var idle = new System.Windows.Forms.Timer { Interval = 60000 }; idle.Tick += (s, e) => { idle.Stop(); if (!hadObject && !Persist) Application.ExitThread(); }; idle.Start();
                    Application.Run();
                    work.CompleteAdding(); if (mta != null) mta.Join(3000);
                    if (Mode == "clr" && clrReg != null) ((System.Runtime.InteropServices.RegistrationServices)clrReg).UnregisterTypeForComClients(clrCookie);
                    else if (Mode != "mta") N.CoRevokeClassObject(cookie);
                    G.Log("server: exits");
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
