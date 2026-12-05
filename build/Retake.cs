// Retake 실행기 (Retake.exe): Retake.bat 대신. 콘솔 창 없이, 준비가 길어지면 작은 진행 창을 띄운다.
// 하는 일은 bat 과 같다: uv 환경 변수 → (NVIDIA 드라이버 528 이상이면 GPU 패키지) uv sync → 바로가기 → uvw 로 프로그램 실행.
// 윈도우에 들어 있는 .NET Framework 4 의 csc 로 빌드한다 (build\make_launcher.ps1). C# 5 문법만 쓴다.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

static class Launcher
{
    static string LOG;
    static void Log(string msg)
    {
        // python 쪽 log.txt 와 같은 파일, 같은 시각 형식 (어디서 멈췄는지 이어서 본다)
        try { File.AppendAllText(LOG, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff") + " 실행기 " + msg + "\r\n", new UTF8Encoding(false)); } catch { }
    }

    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    [STAThread]
    static int Main(string[] args)
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory;
        string appdata = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Retake");
        string data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Retake");
        Directory.CreateDirectory(appdata);
        LOG = Path.Combine(appdata, "log.txt");
        Log("시작 " + dir);
        SetProcessDPIAware();
        Application.EnableVisualStyles();

        Environment.SetEnvironmentVariable("UV_PYTHON_INSTALL_DIR", Path.Combine(data, "python"));
        Environment.SetEnvironmentVariable("UV_CACHE_DIR", Path.Combine(data, "cache"));
        string venv = Path.Combine(data, "venv");
        Environment.SetEnvironmentVariable("UV_PROJECT_ENVIRONMENT", venv);
        Environment.SetEnvironmentVariable("UV_PYTHON_PREFERENCE", "only-managed");  // 사용자 PC의 다른 파이썬은 안 쓴다
        Environment.SetEnvironmentVariable("HF_HUB_DISABLE_SYMLINKS_WARNING", "1");
        Environment.SetEnvironmentVariable("HF_HUB_VERBOSITY", "error");

        string uv = FindUv(dir);
        if (uv == null)
        {
            Log("uv.exe 없음");
            MessageBox.Show("실행에 필요한 uv.exe가 없어요.\n배포용 zip을 다시 받아서 압축을 풀어 주세요.", "Retake", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }

        // NVIDIA 드라이버 528 이상이면 GPU용 패키지도 (CUDA 12 최소 드라이버)
        int drv = DriverMajor();
        string extra = drv >= 528 ? " --extra gpu" : "";
        if (drv > 0 && drv < 528) Log("그래픽 드라이버 " + drv + " (528 미만이라 CPU로)");

        bool first = !Directory.Exists(venv);
        Log("uv sync 시작" + extra + (first ? " (처음)" : ""));
        int code = Sync(uv, dir, "sync --frozen" + extra, first);
        if (code == -1) { Log("uv sync 취소"); return 1; }
        if (code != 0)
        {
            Log("uv sync 실패 " + code);
            MessageBox.Show("필요한 파일을 받지 못했어요.\n인터넷 연결을 확인하고 다시 실행해 주세요.\n\n자세한 내용: " + LOG, "Retake", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
        Log("uv sync 끝");

        Shortcuts(dir, data);

        Log("프로그램 실행");
        var sb = new StringBuilder("run --frozen --no-sync pythonw -m app.main");
        foreach (string a in args) sb.Append(" \"").Append(a).Append('"');  // 실행기 위에 끌어다 놓은 영상
        var psi = new ProcessStartInfo(Path.Combine(Path.GetDirectoryName(uv), "uvw.exe"), sb.ToString());
        psi.WorkingDirectory = dir;
        psi.UseShellExecute = false;
        Process.Start(psi);
        return 0;
    }

    // 배포 폴더는 옆의 uv.exe, 개발 폴더는 PATH 의 uv.exe
    static string FindUv(string dir)
    {
        string p = Path.Combine(dir, "uv.exe");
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

    // uv sync: 처음이면 바로, 아니면 1.5초 넘게 걸릴 때만 진행 창. 반환: uv 종료 코드, 취소면 -1
    static int Sync(string uv, string dir, string arg, bool first)
    {
        var psi = new ProcessStartInfo(uv, arg);
        psi.WorkingDirectory = dir;
        psi.UseShellExecute = false; psi.CreateNoWindow = true;
        psi.RedirectStandardError = true; psi.RedirectStandardOutput = true;
        psi.StandardErrorEncoding = psi.StandardOutputEncoding = Encoding.UTF8;
        var p = new Process(); p.StartInfo = psi;
        string last = "";
        DataReceivedEventHandler got = (s, e) => { if (!string.IsNullOrEmpty(e.Data)) { last = e.Data.Trim(); Log("uv: " + last); } };
        p.ErrorDataReceived += got; p.OutputDataReceived += got;
        p.Start(); p.BeginErrorReadLine(); p.BeginOutputReadLine();

        var f = new Form { Text = "Retake", FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = true,
            StartPosition = FormStartPosition.CenterScreen, ClientSize = new Size(460, 150), BackColor = Color.FromArgb(27, 27, 31),
            ForeColor = Color.FromArgb(235, 235, 240), Font = new Font("Malgun Gothic", 10f), ShowInTaskbar = true };
        try { f.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        var title = new Label { Left = 20, Top = 16, Width = 420, Height = 26, Font = new Font("Malgun Gothic", 11f, FontStyle.Bold),
            Text = first ? "처음 실행이라 필요한 파일을 받고 있어요" : "실행 준비 중이에요" };
        var sub = new Label { Left = 20, Top = 44, Width = 420, Height = 20, ForeColor = Color.FromArgb(150, 150, 160),
            Text = first ? "인터넷 속도에 따라 몇 분에서 수십 분 걸려요. 창을 닫지 마세요." : "업데이트한 뒤라면 조금 걸릴 수 있어요." };
        var bar = new ProgressBar { Left = 20, Top = 74, Width = 420, Height = 8, Style = ProgressBarStyle.Marquee, MarqueeAnimationSpeed = 30 };
        var stat = new Label { Left = 20, Top = 92, Width = 330, Height = 40, ForeColor = Color.FromArgb(150, 150, 160), Font = new Font("Malgun Gothic", 8.5f) };
        var cancel = new Button { Text = "취소", Left = 360, Top = 104, Width = 80, Height = 30, FlatStyle = FlatStyle.System };
        f.Controls.AddRange(new Control[] { title, sub, bar, stat, cancel });

        bool cancelled = false;
        Action stop = () => { if (!p.HasExited) { cancelled = true; try { p.Kill(); } catch { } } };
        cancel.Click += (s, e) => stop();
        f.FormClosing += (s, e) => { if (!p.HasExited) stop(); };

        var sw = Stopwatch.StartNew();
        var t = new Timer { Interval = 200 };
        var ctx = new ApplicationContext();
        t.Tick += (s, e) =>
        {
            if (p.HasExited) { t.Stop(); ctx.ExitThread(); return; }
            if (!f.Visible && (first || sw.ElapsedMilliseconds > 1500)) f.Show();
            int sec = (int)sw.Elapsed.TotalSeconds;
            stat.Text = string.Format("{0}:{1:00} 지남", sec / 60, sec % 60) + (last != "" ? "\n" + last : "");
        };
        t.Start();
        Application.Run(ctx);
        p.WaitForExit();
        f.Hide();
        return cancelled ? -1 : p.ExitCode;
    }

    // 바탕화면 · 시작 메뉴 바로가기 (처음, 또는 폴더를 옮긴 뒤 한 번). 대상은 이 실행기
    static void Shortcuts(string dir, string data)
    {
        string exe = Application.ExecutablePath, mark = Path.Combine(data, "shortcut.txt");
        try { if (File.Exists(mark) && File.ReadAllText(mark).Trim().Equals(exe, StringComparison.OrdinalIgnoreCase)) return; } catch { }
        string ps = "$w=New-Object -ComObject WScript.Shell; foreach($d in [Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs')){ "
            + "$s=$w.CreateShortcut((Join-Path $d 'Retake.lnk')); $s.TargetPath='" + exe.Replace("'", "''") + "'; $s.WorkingDirectory='" + dir.Replace("'", "''") + "'; $s.Save() }";
        try
        {
            var psi = new ProcessStartInfo("powershell", "-NoProfile -NonInteractive -Command \"" + ps.Replace("\"", "\\\"") + "\"");
            psi.UseShellExecute = false; psi.CreateNoWindow = true;
            using (var p = Process.Start(psi))
            {
                if (p.WaitForExit(15000) && p.ExitCode == 0) { File.WriteAllText(mark, exe); Log("바로가기 만듦"); }
            }
        }
        catch (Exception e) { Log("바로가기 실패 " + e.Message); }
    }
}
