// Retake 실행기 (Retake.exe). 설치 폴더(Inno Setup 설치기) 또는 개발 폴더에서 프로그램을 띄운다.
//  1) 무결성 검사: manifest.sha256 (빌드 때 만든 파일별 SHA-256)과 다르거나 빠진 파일이 있으면 다시 설치를 권한다
//  2) 업데이트: 하루 한 번 공개 저장소 Releases 를 보고, 새 버전이면 물어본 뒤 설치기를 받아 SHA256SUMS.txt 로 확인하고 조용히 설치
//     (Retake.exe --update: 프로그램 설정에서 [업데이트] 를 눌렀을 때. 묻지 않고 바로)
//  3) uv 환경 변수 → (NVIDIA 드라이버 528 이상이면 GPU 패키지) uv sync (길면 진행 창) → uvw 로 프로그램 실행
// 윈도우에 들어 있는 .NET Framework 4 의 csc 로 빌드한다 (build\make_launcher.ps1). C# 5 문법만 쓴다.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

static class Launcher
{
    // 설치 파일을 올리는 공개 저장소 (소스 저장소는 비공개). app/core/updates.py 와 같게
    const string REPO = "CHAHEE03/Retake-release";
    static string LOG, DIR, DATA;

    static void Log(string msg)
    {
        // python 쪽 log.txt 와 같은 파일, 같은 시각 형식 (어디서 멈췄는지 이어서 본다)
        // FileShare.ReadWrite: 켜져 있는 Retake(파이썬)가 같은 파일을 쓰려고 열어 두고 있다 (AppendAllText 는 그때 조용히 실패)
        try
        {
            using (var f = new FileStream(LOG, FileMode.Append, FileAccess.Write, FileShare.ReadWrite))
            {
                byte[] b = new UTF8Encoding(false).GetBytes(DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " 실행기 " + msg + "\r\n");
                f.Write(b, 0, b.Length);
            }
        }
        catch { }
    }
    static void Say(string msg, MessageBoxIcon icon) { MessageBox.Show(msg, "Retake", MessageBoxButtons.OK, icon); }
    static bool AskYes(string msg) { return MessageBox.Show(msg, "Retake", MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes; }

    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args)
    {
        DIR = AppDomain.CurrentDomain.BaseDirectory;
        string appdata = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Retake");
        DATA = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Retake");
        Directory.CreateDirectory(appdata);
        Directory.CreateDirectory(DATA);
        LOG = Path.Combine(appdata, "log.txt");
        Log("시작 " + DIR + " " + string.Join(" ", args));
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;  // GitHub 은 TLS 1.2 이상

        bool installed = File.Exists(Path.Combine(DIR, "unins000.exe"));
        bool forceUpdate = Array.IndexOf(args, "--update") >= 0;
        var rest = new List<string>(args); rest.Remove("--update");

        if (!Integrity()) return 1;
        if (installed && Update(forceUpdate)) return 0;  // 설치기가 끝나면 프로그램을 다시 띄운다

        Environment.SetEnvironmentVariable("UV_PYTHON_INSTALL_DIR", Path.Combine(DATA, "python"));
        Environment.SetEnvironmentVariable("UV_CACHE_DIR", Path.Combine(DATA, "cache"));
        string venv = Path.Combine(DATA, "venv");
        Environment.SetEnvironmentVariable("UV_PROJECT_ENVIRONMENT", venv);
        Environment.SetEnvironmentVariable("UV_PYTHON_PREFERENCE", "only-managed");  // 사용자 PC의 다른 파이썬은 안 쓴다
        Environment.SetEnvironmentVariable("HF_HUB_DISABLE_SYMLINKS_WARNING", "1");
        Environment.SetEnvironmentVariable("HF_HUB_VERBOSITY", "error");

        string uv = FindUv();
        if (uv == null)
        {
            Log("uv.exe 없음");
            Say("실행에 필요한 uv.exe가 없어요.\nRetake 를 다시 설치해 주세요.", MessageBoxIcon.Error);
            return 1;
        }

        // NVIDIA 드라이버 528 이상이면 GPU용 패키지도 (CUDA 12 최소 드라이버)
        int drv = DriverMajor();
        string extra = drv >= 528 ? " --extra gpu" : "";
        if (drv > 0 && drv < 528) Log("그래픽 드라이버 " + drv + " (528 미만이라 CPU로)");

        bool first = !Directory.Exists(venv);
        Log("uv sync 시작" + extra + (first ? " (처음)" : ""));
        int code = Sync(uv, "sync --frozen" + extra, first);
        if (code == -1) { Log("uv sync 취소"); return 1; }
        if (code != 0)
        {
            Log("uv sync 실패 " + code);
            Say("필요한 파일을 받지 못했어요.\n인터넷 연결을 확인하고 다시 실행해 주세요.\n\n자세한 내용: " + LOG, MessageBoxIcon.Error);
            return 1;
        }
        Log("uv sync 끝");

        Log("프로그램 실행");
        var sb = new StringBuilder("run --frozen --no-sync pythonw -m app.main");
        foreach (string a in rest) sb.Append(" \"").Append(a).Append('"');  // 실행기 위에 끌어다 놓은 영상
        var psi = new ProcessStartInfo(Path.Combine(Path.GetDirectoryName(uv), "uvw.exe"), sb.ToString());
        psi.WorkingDirectory = DIR;
        psi.UseShellExecute = false;
        Process.Start(psi);
        return 0;
    }

    // 배포(설치) 폴더는 옆의 uv.exe, 개발 폴더는 PATH 의 uv.exe
    static string FindUv()
    {
        string p = Path.Combine(DIR, "uv.exe");
        if (File.Exists(p)) return p;
        foreach (string d in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(';'))
        {
            try { p = Path.Combine(d.Trim(), "uv.exe"); if (d.Trim() != "" && File.Exists(p)) return p; } catch { }
        }
        return null;
    }

    static int DriverMajor()
    {
        try
        {
            var psi = new ProcessStartInfo("nvidia-smi", "--query-gpu=driver_version --format=csv,noheader");
            psi.UseShellExecute = false; psi.CreateNoWindow = true; psi.RedirectStandardOutput = true;
            using (var p = Process.Start(psi))
            {
                string o = p.StandardOutput.ReadToEnd();
                if (!p.WaitForExit(10000)) { try { p.Kill(); } catch { } return 0; }
                int v; return int.TryParse(o.Trim().Split('.')[0], out v) ? v : 0;
            }
        }
        catch { return 0; }  // NVIDIA 없음
    }

    static string Sha256(string path)
    {
        using (var s = File.OpenRead(path)) using (var h = SHA256.Create())
            return BitConverter.ToString(h.ComputeHash(s)).Replace("-", "").ToLowerInvariant();
    }

    // ── 1) 무결성 검사. manifest 가 없으면(개발 폴더) 건너뛴다. 계속 실행하면 true ──
    static bool Integrity()
    {
        string mf = Path.Combine(DIR, "manifest.sha256");
        if (!File.Exists(mf)) return true;
        var bad = new List<string>();
        foreach (string line in File.ReadAllLines(mf, Encoding.UTF8))
        {
            int sp = line.IndexOf("  ");
            if (sp != 64) continue;
            string rel = line.Substring(66), f = Path.Combine(DIR, rel.Replace('/', '\\'));
            try { if (!File.Exists(f) || Sha256(f) != line.Substring(0, 64)) bad.Add(rel); } catch { bad.Add(rel); }
        }
        if (bad.Count == 0) return true;
        Log("무결성 검사: 다르거나 없는 파일 " + bad.Count + "개 (" + string.Join(", ", bad.GetRange(0, Math.Min(5, bad.Count))) + ")");
        if (AskYes("Retake 프로그램 파일 " + bad.Count + "개가 바뀌었거나 없어요.\n백신이 지웠거나 설치가 덜 됐을 수 있어요.\n\n최신 버전을 받아 다시 설치할까요?\n(아니요: 그대로 실행)"))
        {
            Release r = Latest();
            if (r == null) { Say("새로 받을 설치 파일을 찾지 못했어요. 인터넷 연결을 확인하고 GitHub 에서 직접 받아 주세요.\nhttps://github.com/" + REPO + "/releases", MessageBoxIcon.Error); return false; }
            return !Install(r);
        }
        return true;
    }

    // ── 2) 업데이트 ──
    class Release { public string Version, SetupUrl, SetupName, SumsUrl; }

    static Release Latest()
    {
        try
        {
            var req = (HttpWebRequest)WebRequest.Create("https://api.github.com/repos/" + REPO + "/releases/latest");
            req.UserAgent = "Retake-launcher"; req.Timeout = 4000; req.ReadWriteTimeout = 4000;
            string body;
            using (var res = req.GetResponse()) using (var rd = new StreamReader(res.GetResponseStream(), Encoding.UTF8)) body = rd.ReadToEnd();
            var j = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(body);
            var r = new Release { Version = ((string)j["tag_name"]).TrimStart('v', 'V') };
            foreach (Dictionary<string, object> a in (System.Collections.ArrayList)j["assets"])
            {
                string n = (string)a["name"], u = (string)a["browser_download_url"];
                if (n.StartsWith("Retake-Setup") && n.EndsWith(".exe")) { r.SetupName = n; r.SetupUrl = u; }
                if (n == "SHA256SUMS.txt") r.SumsUrl = u;
            }
            return r.SetupUrl != null && r.SumsUrl != null ? r : null;
        }
        catch (Exception e) { Log("업데이트 확인 못 함: " + e.Message); return null; }
    }

    static string MyVersion()
    {
        try
        {
            var m = Regex.Match(File.ReadAllText(Path.Combine(DIR, "pyproject.toml")), "^version\\s*=\\s*\"([^\"]+)\"", RegexOptions.Multiline);
            return m.Success ? m.Groups[1].Value : "0";
        }
        catch { return "0"; }
    }
    static bool Newer(string a, string b) { Version x, y; return Version.TryParse(a, out x) && Version.TryParse(b, out y) && x > y; }

    // 설치기를 띄웠으면 true (이 실행기는 끝낸다)
    static bool Update(bool force)
    {
        string stamp = Path.Combine(DATA, "update-check.txt");
        if (!force)
        {
            try { if (File.Exists(stamp) && (DateTime.Now - File.GetLastWriteTime(stamp)).TotalHours < 24) return false; } catch { }
            try { File.WriteAllText(stamp, DateTime.Now.ToString("o")); } catch { }  // 실패해도, 안 물어봐도 하루 한 번만
        }
        Release r = Latest();
        string mine = MyVersion();
        if (r == null || !Newer(r.Version, mine))
        {
            Log("업데이트 확인: 최신 (" + mine + (r != null ? " / " + r.Version : "") + ")");
            if (force) Say(r == null ? "새 버전을 확인하지 못했어요. 인터넷 연결을 확인해 주세요." : "지금이 최신 버전이에요 (" + mine + ").", MessageBoxIcon.Information);
            return false;
        }
        Log("새 버전 " + r.Version + " (지금 " + mine + ")");
        if (!force && !AskYes("새 버전 " + r.Version + " 이 있어요 (지금 " + mine + ").\n지금 업데이트할까요?\n\n만든 대본과 설정은 그대로예요.")) return false;
        return Install(r);
    }

    // 설치기를 받아 SHA256SUMS.txt 와 맞춰 보고 조용히 설치 (끝나면 설치기가 프로그램을 띄운다)
    static bool Install(Release r)
    {
        string tmp = Path.Combine(Path.GetTempPath(), r.SetupName);
        var w = new ProgressWindow("새 버전 " + r.Version + " 을 받고 있어요", "다 받으면 확인한 뒤 바로 설치해요.", false);
        string err = w.Run(true, () =>
        {
            string sums;
            using (var wc = new WebClient()) { wc.Headers.Add("User-Agent", "Retake-launcher"); wc.Encoding = Encoding.UTF8; sums = wc.DownloadString(r.SumsUrl); }
            var m = Regex.Match(sums, "^([0-9a-fA-F]{64})\\s+\\*?" + Regex.Escape(r.SetupName) + "\\s*$", RegexOptions.Multiline);
            if (!m.Success) return "확인용 해시가 없어요.";
            var req = (HttpWebRequest)WebRequest.Create(r.SetupUrl);
            req.UserAgent = "Retake-launcher"; req.ReadWriteTimeout = 30000;
            using (var res = req.GetResponse()) using (var src = res.GetResponseStream()) using (var dst = File.Create(tmp))
            {
                long total = res.ContentLength, got = 0;
                var buf = new byte[1 << 16];
                int n;
                while ((n = src.Read(buf, 0, buf.Length)) > 0)
                {
                    if (w.Cancelled) return "취소";
                    dst.Write(buf, 0, n); got += n;
                    w.Status(total > 0 ? (int)(got * 100 / total) : -1, string.Format("{0:N0} / {1:N0} MB", got >> 20, total >> 20));
                }
            }
            w.Status(-1, "받은 파일을 확인하는 중…");
            if (Sha256(tmp) != m.Groups[1].Value.ToLowerInvariant()) { File.Delete(tmp); return "받은 파일이 올라온 파일과 달라요 (해시 다름)."; }
            return null;
        });
        if (err == "취소") { Log("업데이트 취소"); return false; }
        if (err != null)
        {
            Log("업데이트 실패: " + err);
            Say("업데이트하지 못했어요.\n" + err + "\n\n지금 버전으로 실행할게요.", MessageBoxIcon.Warning);
            return false;
        }
        Log("업데이트 설치 시작 " + r.SetupName);
        // /SILENT: 진행 막대만 보이는 설치. 끝나면 [Run] 항목이 Retake 를 다시 띄운다
        Process.Start(new ProcessStartInfo(tmp, "/SILENT /SUPPRESSMSGBOXES /NORESTART") { UseShellExecute = false });
        return true;
    }

    // ── 3) uv sync: 처음이면 바로, 아니면 1.5초 넘게 걸릴 때만 진행 창. 반환: uv 종료 코드, 취소면 -1 ──
    static int Sync(string uv, string arg, bool first)
    {
        var psi = new ProcessStartInfo(uv, arg);
        psi.WorkingDirectory = DIR;
        psi.UseShellExecute = false; psi.CreateNoWindow = true;
        psi.RedirectStandardError = true; psi.RedirectStandardOutput = true;
        psi.StandardErrorEncoding = psi.StandardOutputEncoding = Encoding.UTF8;
        var p = new Process(); p.StartInfo = psi;
        var w = new ProgressWindow(first ? "처음 실행이라 필요한 파일을 받고 있어요" : "실행 준비 중이에요",
            first ? "인터넷 속도에 따라 몇 분에서 수십 분 걸려요. 창을 닫지 마세요." : "업데이트한 뒤라면 조금 걸릴 수 있어요.", true);
        DataReceivedEventHandler got = (s, e) => { if (!string.IsNullOrEmpty(e.Data)) { w.Status(-1, e.Data.Trim()); Log("uv: " + e.Data.Trim()); } };
        p.ErrorDataReceived += got; p.OutputDataReceived += got;
        p.Start(); p.BeginErrorReadLine(); p.BeginOutputReadLine();
        w.Run(first, () =>
        {
            while (!p.WaitForExit(200)) if (w.Cancelled) { try { p.Kill(); } catch { } return "취소"; }
            return null;
        });
        p.WaitForExit();
        return w.Cancelled ? -1 : p.ExitCode;
    }
}

// 작은 진행 창: 제목 · 설명 · 막대 · 상태 한 줄 · 경과 시간 · [취소]
class ProgressWindow : Form
{
    readonly Label stat = new Label();
    readonly ProgressBar bar = new ProgressBar();
    public volatile bool Cancelled;
    volatile int pct = -1;
    volatile string line = "";
    readonly bool elapsed;

    public ProgressWindow(string title, string sub, bool showElapsed)
    {
        elapsed = showElapsed;
        Text = "Retake"; FormBorderStyle = FormBorderStyle.FixedDialog; MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen; ClientSize = new Size(460, 150);
        BackColor = Color.FromArgb(27, 27, 31); ForeColor = Color.FromArgb(235, 235, 240); Font = new Font("Malgun Gothic", 10f);
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        var t = new Label { Left = 20, Top = 16, Width = 420, Height = 26, Font = new Font("Malgun Gothic", 11f, FontStyle.Bold), Text = title };
        var s = new Label { Left = 20, Top = 44, Width = 420, Height = 20, ForeColor = Color.FromArgb(150, 150, 160), Text = sub };
        bar.SetBounds(20, 74, 420, 8); bar.Style = ProgressBarStyle.Marquee; bar.MarqueeAnimationSpeed = 30;
        stat.SetBounds(20, 92, 330, 40); stat.ForeColor = Color.FromArgb(150, 150, 160); stat.Font = new Font("Malgun Gothic", 8.5f);
        var cancel = new Button { Text = "취소", Left = 360, Top = 104, Width = 80, Height = 30, FlatStyle = FlatStyle.System };
        cancel.Click += (a, b) => Cancelled = true;
        FormClosing += (a, b) => Cancelled = true;
        Controls.AddRange(new Control[] { t, s, bar, stat, cancel });
    }

    public void Status(int percent, string text) { pct = percent; line = text; }

    // work 를 다른 스레드에서 돌리고, 끝날 때까지 창을 그린다 (showNow 가 아니면 1.5초 넘을 때만 보인다). work 가 돌려준 글을 그대로
    public string Run(bool showNow, Func<string> work)
    {
        string result = null; bool done = false;
        var th = new Thread(() => { try { result = work(); } catch (Exception e) { result = e.Message; } done = true; });
        th.IsBackground = true; th.Start();
        var sw = Stopwatch.StartNew();
        var tm = new System.Windows.Forms.Timer { Interval = 200 };
        var ctx = new ApplicationContext();
        tm.Tick += (a, b) =>
        {
            if (done) { tm.Stop(); ctx.ExitThread(); return; }
            if (!Visible && (showNow || sw.ElapsedMilliseconds > 1500)) Show();
            if (pct >= 0) { bar.Style = ProgressBarStyle.Continuous; bar.Value = Math.Min(100, pct); } else bar.Style = ProgressBarStyle.Marquee;
            int sec = (int)sw.Elapsed.TotalSeconds;
            stat.Text = (elapsed ? string.Format("{0}:{1:00} 지남", sec / 60, sec % 60) + (line != "" ? "\n" : "") : "") + line;
        };
        tm.Start();
        Application.Run(ctx);
        th.Join();
        Hide();
        return result;
    }
}
