// Stands in for OpenDraw.exe in the OLE tests: when started with --ole-edit <dir>, it behaves like a user who
// changes the drawing and closes the window: it writes a new doc.png / doc.size / doc.json the same way
// OpenDraw's desktop app does (doc.json last, through a temporary file), then exits.
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Threading;

static class FakeEditor
{
    static int Main(string[] args)
    {
        string dir = null, host = "";
        for (int i = 0; i < args.Length - 1; i++) { if (args[i] == "--ole-edit") dir = args[i + 1]; if (args[i] == "--ole-host") host = args[i + 1]; }
        string marks = Environment.GetEnvironmentVariable("OLETEST_MARKS");
        void Mark(string s) { try { if (marks != null) File.AppendAllText(marks, DateTime.Now.ToString("HH:mm:ss.fff") + " " + s + "\r\n"); } catch { } }
        Mark("editor started: " + string.Join(" ", args));
        if (dir == null || !Directory.Exists(dir)) { Mark("editor: no folder"); return 2; }
        Thread.Sleep(1500);   // the user edits
        string old = File.ReadAllText(Path.Combine(dir, "doc.json"));
        // edit number n = the previous edit's number + 1 (a background server started earlier may hand us an old environment)
        int n = 1; var m = System.Text.RegularExpressions.Regex.Match(old, "\"edited\":(\\d+)"); if (m.Success) n = int.Parse(m.Groups[1].Value) + 1;
        Mark("editor: read doc.json, " + old.Length + " chars");
        using (var bmp = new Bitmap(480, 240))
        {
            using (var g = Graphics.FromImage(bmp))
            {
                g.Clear(Color.White);
                g.FillEllipse(Brushes.Red, 20, 20, 200, 200);
                g.DrawString("EDITED " + n, new Font("Arial", 28, FontStyle.Bold), Brushes.Blue, 230, 90);
            }
            bmp.Save(Path.Combine(dir, "doc.png"), ImageFormat.Png);
        }
        // HIMETRIC size of a 480 x 240 px picture at 96 dpi
        File.WriteAllText(Path.Combine(dir, "doc.size"), "12700 6350");
        string json = "{\"app\":\"OpenDraw\",\"v\":1,\"edited\":" + n + ",\"atoms\":[{\"id\":1,\"x\":0,\"y\":0,\"el\":\"N\"}],\"bonds\":[],\"arrows\":[],\"texts\":[],\"shapes\":[]}";
        string tmp = Path.Combine(dir, "doc.json.tmp");
        File.WriteAllText(tmp, json);
        File.Delete(Path.Combine(dir, "doc.json"));
        File.Move(tmp, Path.Combine(dir, "doc.json"));
        Mark("editor: wrote edited drawing " + n);
        Thread.Sleep(800);    // window closes
        Mark("editor: exits");
        return 0;
    }
}
