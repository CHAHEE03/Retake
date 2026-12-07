"""웹 화면 창. pywebview(Edge WebView2)로 app/ui/web 을 띄운다.
영상은 브라우저가 앞뒤로 건너뛰며 읽을 수 있게(Range 요청) 로컬 HTTP 서버로 넘긴다."""
import base64
import ctypes
import hashlib
import json
import mimetypes
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import webview
from webview.dom import DOMEventHandler

from app.core import audio, capture, export, models, pack, pipeline, separate
from app.core.audio import ffmpeg_path
from app.core.models import APP_NAME, app_dir

WEB = Path(__file__).parent / "web"
TOKEN = secrets.token_urlsafe(16)  # 다른 프로그램/웹페이지가 영상 주소를 추측하지 못하게
def _log(msg):
    """시작이 어디서 멈추는지 찾으려고 단계마다 log.txt 에 남긴다 (밀리초까지. 실행기·bat 줄과 시각으로 맞춰 본다)"""
    print(time.strftime("%Y-%m-%d %H:%M:%S") + f".{int(time.time() * 1000) % 1000:03d}", msg, flush=True)


_state = {"media": None, "mr": None, "bgm": None, "dirty": False, "busy": None}  # 서버는 지금 열린 영상 하나만 내보낸다

# 설명에는 글자·숫자·공백만 쓸 것. "·" 같은 기호가 있으면 pywebview가 대화상자를 열지 않는다
MEDIA_TYPES = ("영상 음성 파일 (*.mp4;*.mkv;*.avi;*.mov;*.wmv;*.webm;*.m4v;*.mp3;*.wav;*.m4a;*.aac;*.flac;*.ogg)",
               "모든 파일 (*.*)")
PROJECT_TYPES = ("Retake 작업 파일 (*.json)",)
OPEN_TYPES = ("Retake 작업 파일 또는 작업 묶음 (*.json;*.zip)",)  # 묶음(.zip)은 열 때 문서\Retake 에 푼다
AUDIO_TYPES = ("음악 파일 (*.mp3;*.m4a;*.aac;*.ogg;*.opus;*.wav;*.flac)",)
IMAGE_TYPES = ("이미지 (*.jpg;*.jpeg;*.png;*.webp;*.bmp;*.gif)",)
IMAGE_MIME = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
              ".bmp": "image/bmp", ".gif": "image/gif"}
RECENT_MAX = 30


def _md5(s):
    return hashlib.md5(s.encode()).hexdigest()


def _documents():
    """사용자 '문서' 폴더 (OneDrive로 옮겨졌어도 실제 위치)"""
    buf = ctypes.create_unicode_buffer(260)
    if ctypes.windll.shell32.SHGetFolderPathW(None, 5, None, 0, buf) == 0:  # 5 = CSIDL_PERSONAL
        return Path(buf.value)
    return Path.home() / "Documents"


def _new_project_path(media):
    """문서\\Retake\\<영상 이름>.json, 이미 있으면 (2), (3) …"""
    folder = _documents() / APP_NAME
    folder.mkdir(parents=True, exist_ok=True)
    stem = Path(media).stem
    path, n = folder / f"{stem}.json", 2
    while path.exists():
        path, n = folder / f"{stem} ({n}).json", n + 1
    return str(path)


def _recent_file():
    return app_dir() / "recent.json"


def _recent_load():
    try:
        items = json.loads(_recent_file().read_text(encoding="utf-8"))
        return items if isinstance(items, list) else []
    except (OSError, ValueError):
        return []


def _recent_save(items):
    tmp = _recent_file().with_suffix(".tmp")
    tmp.write_text(json.dumps(items[:RECENT_MAX], ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(_recent_file())


def _recent_touch(path, project):
    items = [r for r in _recent_load() if r.get("path") != path]
    items.insert(0, {"path": path, "media": project.get("media_path", ""), "updated": time.time(),
                     "lines": sum(not s.get("kind") for s in project.get("segments", [])), "speakers": len(project.get("speakers", {}))})
    _recent_save(items)
    threading.Thread(target=_make_thumb, args=(project.get("media_path", ""),), daemon=True).start()


def _thumb_file(media):
    return app_dir() / "thumbs" / f"{_md5(media)}.jpg"


def _make_thumb(media):
    out = _thumb_file(media)
    if out.exists() or not os.path.isfile(media):
        return
    out.parent.mkdir(exist_ok=True)
    for seek in (["-ss", "4"], []):  # 4초 지점, 영상이 더 짧으면 첫 화면
        r = subprocess.run([ffmpeg_path(), "-nostdin", "-v", "error", "-y", *seek, "-i", media, "-frames:v", "1",
                            "-vf", "scale=480:-2", "-q:v", "4", str(out)], creationflags=_NO_WINDOW)
        if r.returncode == 0 and out.exists():
            return


def _find_app_window():
    """이 앱의 창 (제목이 APP_NAME 인 WinForms 창). 같은 이름의 탐색기 창과 헷갈리지 않게 클래스도 본다"""
    u = ctypes.windll.user32
    found = []

    @ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
    def cb(hwnd, _):
        title, cls = ctypes.create_unicode_buffer(512), ctypes.create_unicode_buffer(128)
        u.GetWindowTextW(hwnd, title, 512)
        u.GetClassNameW(hwnd, cls, 128)
        named = title.value == APP_NAME or title.value.endswith(f" - {APP_NAME}")  # 작업 중이면 "이름 - Retake"
        if named and cls.value.startswith("WindowsForms10"):
            found.append(hwnd)
        return True

    u.EnumWindows(cb, 0)
    return found[0] if found else None


def _focus(hwnd):
    u = ctypes.windll.user32
    if u.IsIconic(hwnd):
        u.ShowWindow(hwnd, 9)  # 최소화돼 있으면 복원
    # Alt 키를 흉내 내는 흔한 꼼수는 WebView2를 메뉴 모드로 만들어 JS 호출이 멈춘다. 쓰지 말 것
    u.SetForegroundWindow(hwnd)


def _style_title_bar(hwnd):
    """Windows 제목 표시줄을 앱과 같은 어두운 색으로, 아이콘은 Retake 로고로"""
    dwm, u = ctypes.windll.dwmapi, ctypes.windll.user32

    def attr(n, value):
        v = ctypes.c_int(value)
        dwm.DwmSetWindowAttribute(hwnd, n, ctypes.byref(v), 4)  # 지원 안 하는 Windows면 조용히 무시된다

    attr(20, 1)           # 어두운 모드 제목 표시줄 (Win10 20H1+)
    attr(35, 0x001D1A1A)  # 제목 표시줄 색 #1a1a1d (BGR, Win11)
    attr(36, 0x00EFECEC)  # 제목 글자 색 #ececef
    icon = Path(__file__).resolve().parent.parent / "resources" / "app.ico"
    if icon.exists():
        u.LoadImageW.restype = ctypes.c_void_p
        u.SendMessageW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_void_p, ctypes.c_void_p]
        for kind, metric in ((1, 11), (0, 49)):  # WM_SETICON big(SM_CXICON) / small(SM_CXSMICON)
            size = u.GetSystemMetrics(metric)
            h = u.LoadImageW(None, str(icon), 1, size, size, 0x10)  # IMAGE_ICON, LR_LOADFROMFILE
            if h:
                u.SendMessageW(hwnd, 0x80, kind, h)


def _bring_to_front(window):
    """실행기 → uvw → pythonw 를 거치며 Windows가 '앞으로 가져오기'를 막아서 창이 뒤에 뜬다"""
    # window.on_top 을 켰다 끄는 꼼수는 쓰지 말 것: 절반쯤 JS↔파이썬 호출이 끊겨 시작 화면 '구성 요소 확인 중'에서 멈춘다
    try:
        if hwnd := _find_app_window():
            _focus(hwnd)
    except Exception:
        traceback.print_exc()


_mutex = None


def _already_running():
    """WebView2 저장 폴더는 한 프로그램만 쓸 수 있어서 두 번째 창은 빈 화면으로 멈춘다. 하나만 실행되게 한다"""
    global _mutex
    _mutex = ctypes.windll.kernel32.CreateMutexW(None, False, f"Local\\{APP_NAME}-single-instance")
    return ctypes.windll.kernel32.GetLastError() == 183  # ERROR_ALREADY_EXISTS


_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
_ROOT = Path(__file__).resolve().parents[2]  # 설치 폴더 (개발 때는 저장소)
_BREAKAWAY = 0x01000000  # CREATE_BREAKAWAY_FROM_JOB: 탐색기 · 브라우저는 프로그램을 닫아도 남게


def _kill_children_on_exit():
    """이 프로세스를 Job 에 넣어, 닫히면 ffmpeg · WebView2 같은 자식 프로세스도 함께 끝나게 한다"""
    k = ctypes.windll.kernel32
    k.CreateJobObjectW.restype = ctypes.c_void_p
    job = k.CreateJobObjectW(None, None)
    if not job:
        return
    info = (ctypes.c_byte * 144)()  # JOBOBJECT_EXTENDED_LIMIT_INFORMATION (64bit)
    ctypes.c_uint32.from_buffer(info, 16).value = 0x2000 | 0x800  # KILL_ON_JOB_CLOSE | BREAKAWAY_OK
    k.SetInformationJobObject(ctypes.c_void_p(job), 9, info, ctypes.sizeof(info))
    k.AssignProcessToJobObject(ctypes.c_void_p(job), ctypes.c_void_p(k.GetCurrentProcess()))
    _state["job"] = job  # 핸들은 프로세스가 끝날 때 닫히고, 그때 자식들이 끝난다


class _ProcEntry(ctypes.Structure):  # PROCESSENTRY32W
    _fields_ = [("dwSize", ctypes.c_uint32), ("cntUsage", ctypes.c_uint32), ("pid", ctypes.c_uint32),
                ("heap", ctypes.c_size_t), ("module", ctypes.c_uint32), ("threads", ctypes.c_uint32),
                ("ppid", ctypes.c_uint32), ("prio", ctypes.c_long), ("flags", ctypes.c_uint32), ("exe", ctypes.c_wchar * 260)]


def _child_pids():
    """이 프로세스가 띄운 자식들 (WebView2 · ffmpeg). psutil 없이 Toolhelp 로"""
    k = ctypes.windll.kernel32
    k.CreateToolhelp32Snapshot.restype = ctypes.c_void_p
    snap = ctypes.c_void_p(k.CreateToolhelp32Snapshot(2, 0))
    e = _ProcEntry()
    e.dwSize = ctypes.sizeof(e)
    out, ok = [], k.Process32FirstW(snap, ctypes.byref(e))
    while ok:
        if e.ppid == os.getpid():
            out.append((e.pid, e.exe.lower()))
        ok = k.Process32NextW(snap, ctypes.byref(e))
    k.CloseHandle(snap)
    return out


def _hide_windows():
    """이 프로세스의 창을 숨긴다. 기다리지 않는 ShowWindowAsync 라 화면 스레드가 멈춰 있어도 걸리지 않는다"""
    u = ctypes.windll.user32
    pid, me = ctypes.c_uint32(), os.getpid()

    @ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
    def each(h, _):
        u.GetWindowThreadProcessId(ctypes.c_void_p(h), ctypes.byref(pid))
        if pid.value == me and u.IsWindowVisible(ctypes.c_void_p(h)):
            u.ShowWindowAsync(ctypes.c_void_p(h), 0)
        return True
    u.EnumWindows(each, None)


class _WP(ctypes.Structure):  # WINDOWPLACEMENT
    _fields_ = [("length", ctypes.c_uint), ("flags", ctypes.c_uint), ("showCmd", ctypes.c_uint),
                ("minPos", ctypes.c_long * 2), ("maxPos", ctypes.c_long * 2), ("normal", ctypes.c_long * 4)]


def _place_file():
    return app_dir() / "window.json"


def _save_placement():
    """끌 때 창 위치·크기 (최대화면 최대화 전 크기도) 를 남긴다"""
    try:
        hwnd = _find_app_window()
        wp = _WP(length=ctypes.sizeof(_WP))
        if not hwnd or not ctypes.windll.user32.GetWindowPlacement(hwnd, ctypes.byref(wp)):
            return
        _place_file().write_text(json.dumps({"rect": list(wp.normal), "max": wp.showCmd == 3}), encoding="utf-8")
    except Exception:
        traceback.print_exc()


def _restore_placement(hwnd):
    """켤 때 지난번 위치·크기로. 화면 밖이면 Windows 가 보이는 곳으로 옮겨 준다 (모니터를 뺐을 때)"""
    try:
        d = json.loads(_place_file().read_text(encoding="utf-8"))
        x0, y0, x1, y1 = (int(v) for v in d["rect"])
        if x1 - x0 < 400 or y1 - y0 < 300:
            return
        wp = _WP(length=ctypes.sizeof(_WP), showCmd=3 if d.get("max") else 1)
        wp.normal[:] = [x0, y0, x1, y1]
        ctypes.windll.user32.SetWindowPlacement(hwnd, ctypes.byref(wp))
    except (OSError, ValueError, KeyError, TypeError):
        pass


def _quit():
    """남김없이 끝낸다: 자식(WebView2 등)을 먼저 끝까지 끄고 나간다.
    WebView2 가 뒤에 남으면 저장 폴더가 잠겨 다음 실행이 시작 화면에서 멈춘다.
    '닫는 중' 안내는 WebView2 안에 있어서, WebView2 는 맨 나중에 끄고 그 직전에 창을 숨긴다 (안내가 창과 함께 마지막에 사라지게)"""
    _save_placement()
    kids = _child_pids()
    web = [p for p, exe in kids if exe.startswith("msedgewebview2")]
    keep = {p for p, exe in kids if exe == "retake.exe"}  # 업데이트·지우기 실행기(hand_off)는 앱이 닫혀도 살아 있어야 한다
    for pid in [p for p, _ in kids if p not in web and p not in keep] + [None] + web:
        if pid is None:
            try:
                _hide_windows()
            except Exception:
                traceback.print_exc()
            continue
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(pid)], capture_output=True, creationflags=_NO_WINDOW)
    sys.stdout.flush()
    os._exit(0)


def _webview_locked():
    """WebView2 저장 폴더의 lockfile 을 다른 프로세스가 쥐고 있으면 True (이전 실행이 남은 것)"""
    lock = app_dir() / "webview" / "EBWebView" / "lockfile"
    try:
        os.replace(lock, lock)  # 쓰고 있는 프로세스가 있으면 공유 위반으로 실패한다
        return False
    except FileNotFoundError:
        return False
    except OSError:
        return True


def _kill_leftovers():
    """이전 실행에서 남은 Retake 프로세스(닫다가 멈춘 파이썬, 저장 폴더를 쥔 WebView2)를 끈다"""
    _log("이전 실행이 남아 있어서 정리합니다")
    data = str(app_dir() / "webview").replace("'", "''")
    ps = ("Get-CimInstance Win32_Process | Where-Object { "
          f"($_.Name -eq 'msedgewebview2.exe' -and $_.CommandLine -like '*{data}*') -or "
          f"($_.Name -like 'python*.exe' -and $_.CommandLine -like '*-m app.main*' -and $_.ProcessId -ne {os.getpid()} -and $_.ProcessId -ne {os.getppid()}) "
          "} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }")
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True, creationflags=_NO_WINDOW, timeout=60)
    time.sleep(0.5)


def _restart(argv):
    """시작이 멈췄을 때: 이 실행을 정리하고 새로 띄운다 (한 번만. 또 멈추면 안내하고 끝낸다)"""
    if os.environ.get("RETAKE_RESTARTED"):
        ctypes.windll.user32.MessageBoxW(None, "Retake를 시작하지 못했어요.\n컴퓨터를 다시 시작한 뒤 다시 실행해 주세요.", APP_NAME, 0x10)
        _quit()
    _log("시작 화면이 멈춰서 다시 시작합니다")
    for pid, _ in _child_pids():
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(pid)], capture_output=True, creationflags=_NO_WINDOW)
    ctypes.windll.kernel32.CloseHandle(_mutex)  # 새 실행이 "이미 실행 중"으로 보지 않게
    exe = Path(sys.prefix) / "Scripts" / "pythonw.exe"
    subprocess.Popen([str(exe if exe.exists() else sys.executable), "-m", "app.main", *argv],
                     cwd=Path(__file__).resolve().parents[2], env={**os.environ, "RETAKE_RESTARTED": "1"},
                     creationflags=_BREAKAWAY)
    sys.stdout.flush()
    os._exit(0)


def _shell_open(*args):
    subprocess.Popen(["explorer", *args], creationflags=_BREAKAWAY)
_PLAYABLE_EXT = {".mp4", ".m4v", ".mov", ".webm", ".mp3", ".wav", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".flac"}
_PLAYABLE_V = {"h264", "vp8", "vp9", "av1"}
_PLAYABLE_A = {"aac", "mp3", "opus", "vorbis", "flac", "pcm_s16le", "pcm_s24le", "pcm_f32le", "pcm_u8"}


def _codecs(path):
    """(영상 코덱, 소리 코덱). ffprobe 없이 ffmpeg -i 출력에서 읽는다. 없으면 None."""
    info = subprocess.run([ffmpeg_path(), "-nostdin", "-hide_banner", "-i", path], capture_output=True,
                          text=True, encoding="utf-8", errors="replace", creationflags=_NO_WINDOW).stderr
    v = re.search(r"Video: (\w+)", info)
    a = re.search(r"Audio: (\w+)", info)
    return (v[1] if v else None), (a[1] if a else None)


def _browser_can_play(path):
    if Path(path).suffix.lower() not in _PLAYABLE_EXT:
        return False
    v, a = _codecs(path)
    return (v is None or v in _PLAYABLE_V) and (a is None or a in _PLAYABLE_A)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(WEB), **k)

    def log_message(self, *a):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        url = urlparse(self.path)
        if url.path not in ("/media", "/mr", "/bgm", "/thumb", "/shot"):
            return super().do_GET()
        q = parse_qs(url.query)
        if q.get("t") != [TOKEN]:
            return self.send_error(404)
        if url.path == "/shot":
            proj = q.get("p", [""])[0]
            f = capture.shot_file(proj, q.get("f", [""])[0]) if proj.lower().endswith(".json") else None
            path = str(f) if f else None
        elif url.path == "/thumb":
            m = q.get("m", [""])[0]
            path = str(app_dir() / "thumbs" / f"{m}.jpg") if re.fullmatch(r"[0-9a-f]{32}", m) else None
        elif url.path == "/mr":
            path = _state["mr"]
        elif url.path == "/bgm":
            path = _state["bgm"]
        else:
            path = _state["media"]
        if not path or not os.path.isfile(path):
            return self.send_error(404)
        size = os.path.getsize(path)
        start, end = 0, size - 1
        rng = self.headers.get("Range", "")
        if rng.startswith("bytes="):
            a, _, b = rng[6:].split(",")[0].partition("-")
            try:
                if a:
                    start, end = int(a), min(int(b), size - 1) if b else size - 1
                else:
                    start = max(size - int(b), 0)
            except ValueError:
                return self.send_error(416)
            if start > end:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{size}")
                return self.end_headers()
        self.send_response(206 if rng else 200)
        self.send_header("Content-Type", mimetypes.guess_type(path)[0] or "application/octet-stream")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(end - start + 1))
        if rng:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        try:
            with open(path, "rb") as f:
                f.seek(start)
                left = end - start + 1
                while left > 0 and (chunk := f.read(min(1 << 20, left))):
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (ConnectionError, OSError):
            pass  # 건너뛰기 하면 브라우저가 이전 요청을 끊는다


class Api:
    """JS에서 window.pywebview.api.<이름>() 으로 부른다. 밑줄로 시작하는 속성은 JS에 노출되지 않는다."""

    def __init__(self, initial):
        self._window = None
        self._initial = initial

    def initial_files(self):
        """Retake.exe(또는 bat) 위에 끌어다 놓은 파일들"""
        return self._initial

    def _dialog(self, kind, types, name="", directory=""):
        r = self._window.create_file_dialog(kind, directory=directory, allow_multiple=False, file_types=types,
                                            save_filename=name)
        if not r:
            return None
        return r if isinstance(r, str) else r[0]

    def pick_media(self):
        return self._dialog(webview.FileDialog.OPEN, MEDIA_TYPES)

    def pick_project(self):
        return self._dialog(webview.FileDialog.OPEN, OPEN_TYPES, directory=str(_projects_dir()))

    def set_dirty(self, dirty):
        _state["dirty"] = bool(dirty)

    def close_now(self):
        """닫기 창에서 '저장하고 닫기'·'저장 안 함'을 고른 뒤: 화면이 '닫는 중'을 띄운 채로 끝낸다"""
        threading.Thread(target=lambda: (time.sleep(0.3), _quit()), daemon=True).start()

    def setup_status(self):
        """처음 실행 준비: 받아야 할 모델 목록과 준비 여부"""
        r = models.setup_status()
        _log(f"모델 확인 끝 (없는 것 {sum(not x['ready'] for x in r)}개)")
        return r

    def setup_run(self):
        """아직 없는 모델을 차례로 받는다. 진행률은 onSetupProgress(key, 0~1) 로 화면에 보낸다"""
        _state["busy"] = "모델을 받는 중이에요"
        try:
            for item in models.setup_status():
                if item["ready"]:
                    continue
                key = item["key"]
                self._window.evaluate_js(f"onSetupProgress({json.dumps(key)}, 0)")
                models.setup_download(key, lambda f, k=key: self._window.evaluate_js(
                    f"onSetupProgress({json.dumps(k)}, {f:.4f})"))
                self._window.evaluate_js(f"onSetupProgress({json.dumps(key)}, 1)")
            return {"ok": True}
        except RuntimeError as e:
            return {"error": str(e)}
        except Exception:
            traceback.print_exc()
            return {"error": "모델을 받다가 문제가 생겼어요. 다시 시도해 주세요."}
        finally:
            _state["busy"] = None

    def set_title(self, name):
        """제목 표시줄: 홈이면 'Retake', 작업 중이면 '작업 이름 - Retake' (어도비처럼)"""
        self._window.set_title(f"{name} - {APP_NAME}" if name else APP_NAME)

    def transcribe(self, path, speakers, quality, language):
        def progress(stage, frac):
            self._window.evaluate_js(f"onProgress({json.dumps(stage)}, {frac:.4f})")
        _state["busy"] = "대본을 만드는 중이에요"
        try:
            project = pipeline.run(path, int(speakers), quality, language, progress)
        except RuntimeError as e:
            return {"error": str(e)}
        except Exception:
            traceback.print_exc()
            return {"error": "변환 중에 알 수 없는 문제가 생겼어요. 다시 시도해 주세요."}
        finally:
            _state["busy"] = None
        # 바로 문서\Retake 에 저장해서 다음에 홈에서 이어할 수 있게
        r = self.save_project(project, _new_project_path(path))
        if r.get("path"):
            self._auto_shots(project, r["path"], progress)
            self.save_project(project, r["path"])
        return {"project": project, **r}

    def _auto_shots(self, project, project_path, progress):
        """화면이 실제로 바뀌는 곳(컷)마다 사진을 넣는다 (한 줄에 3장까지). 영상이 없거나 실패하면 조용히 건너뛴다."""
        segs, media = project["segments"], project["media_path"]
        progress("장면 바뀌는 곳 찾는 중", 0)
        plan = capture.auto_plan(segs, capture.scene_cuts(media, app_dir() / "preview"))
        for n, (i, times) in enumerate(plan):
            progress("장면 사진 넣는 중", n / max(len(plan), 1))
            s = segs[i]
            try:
                s["shots"] = [capture.capture(media, project_path, s["id"], "png", t=t, slot=k) for k, t in enumerate(times)]
                s.pop("shot", None)
            except RuntimeError:
                return  # 소리만 있는 파일 등

    def recent_list(self):
        items = [r for r in _recent_load() if isinstance(r, dict) and r.get("path")]
        for r in items:
            r["exists"] = os.path.isfile(r["path"])
            r["name"] = Path(r["path"]).stem
            has_thumb = _thumb_file(r.get("media", "")).exists()
            r["thumb"] = f"/thumb?t={TOKEN}&m={_md5(r.get('media', ''))}" if has_thumb else None
        return items

    def projects_list(self):
        """작업 관리: 문서\\Retake 의 작업 파일 + 최근 목록에 있는 다른 곳의 작업. 최근에 고친 순"""
        recent = {r["path"]: r for r in _recent_load() if isinstance(r, dict) and r.get("path")}
        paths = {str(p) for p in _projects_dir().glob("*.json")} | {p for p in recent if os.path.isfile(p)}
        out = []
        for p in paths:
            try:
                st = os.stat(p)
            except OSError:
                continue
            r = recent.get(p)
            if r is None or "lines" not in r:  # 최근 목록에 없으면 파일을 열어 센다
                try:
                    pj = export.load_json(p)
                except RuntimeError:
                    continue  # 다른 프로그램의 json
                r = {"media": pj.get("media_path", ""), "lines": sum(not x.get("kind") for x in pj["segments"]),
                     "speakers": len(pj.get("speakers", {}))}
            shots = capture.shot_dir(p)
            size = st.st_size + (sum(f.stat().st_size for f in shots.iterdir() if f.is_file()) if shots.is_dir() else 0)
            media = r.get("media", "")
            out.append({"path": p, "name": Path(p).stem, "folder": os.path.dirname(p), "updated": st.st_mtime,
                        "size": size, "lines": r.get("lines", 0), "speakers": r.get("speakers", 0),
                        "media": media, "mediaExists": bool(media) and os.path.isfile(media),
                        "thumb": f"/thumb?t={TOKEN}&m={_md5(media)}" if _thumb_file(media).exists() else None})
        return sorted(out, key=lambda x: -x["updated"])

    def projects_delete(self, paths):
        """작업 파일과 캡처 폴더를 휴지통으로. 영상 원본은 건드리지 않는다. {"deleted": n} 또는 {"error"}"""
        targets = []
        for p in paths:
            if not (isinstance(p, str) and p.lower().endswith(".json") and os.path.isfile(p)):
                continue  # 작업 파일만 지운다
            targets.append(p)
            if capture.shot_dir(p).is_dir():
                targets.append(str(capture.shot_dir(p)))
        if targets and not _to_recycle_bin(targets):
            return {"error": "휴지통으로 옮기지 못했어요. 파일이 열려 있는지 확인해 주세요."}
        gone = set(paths)
        _recent_save([r for r in _recent_load() if r.get("path") not in gone])
        return {"deleted": sum(p.lower().endswith(".json") for p in targets)}

    def project_rename(self, path, name):
        """작업 파일과 캡처 폴더 이름을 같이 바꾼다. {"path"} 또는 {"error"}"""
        name = re.sub(r'[\\/:*?"<>|]', "", name or "").strip().removesuffix(".json")
        if not name:
            return {"error": "이름을 적어 주세요."}
        new = os.path.join(os.path.dirname(path), name + ".json")
        if os.path.exists(new):
            return {"error": "같은 이름의 작업이 이미 있어요."}
        try:
            old_shots, new_shots = capture.shot_dir(path), capture.shot_dir(new)
            os.rename(path, new)
            if old_shots.is_dir():
                os.rename(old_shots, new_shots)
        except OSError:
            return {"error": "이름을 바꾸지 못했어요. 파일이 열려 있는지 확인해 주세요."}
        _recent_save([{**r, "path": new} if r.get("path") == path else r for r in _recent_load()])
        return {"path": new}

    def recent_remove(self, path):
        _recent_save([r for r in _recent_load() if r.get("path") != path])

    def media_url(self, path, check=True):
        if not path or not os.path.isfile(path):
            return {"error": "영상 파일을 찾지 못했어요. 옮기거나 이름을 바꿨다면 다시 찾아 주세요."}
        if check and not _browser_can_play(path):
            # AC3 소리처럼 오류 없이 소리만 빠지는 경우가 있어서 미리 확인한다
            return {"needs_preview": True}
        _state["media"] = path
        v = hashlib.md5(path.encode()).hexdigest()[:8]  # 영상이 바뀌면 주소도 바뀌게
        return {"url": f"/media?t={TOKEN}&v={v}", "name": Path(path).name}

    def make_preview(self, path):
        """브라우저가 못 트는 형식(avi, mkv, AC3 소리 등)을 재생용 mp4로 만든다. 한 번 만들면 다시 쓴다."""
        key = hashlib.md5(f"{path}|{os.path.getmtime(path)}|q2".encode()).hexdigest()  # q2: 화질 올린 뒤 새로 만들게
        out = app_dir() / "preview" / f"{key}.mp4"
        if not out.exists():
            out.parent.mkdir(exist_ok=True)
            tmp = out.with_suffix(".part.mp4")
            v, a = _codecs(path)
            # 브라우저가 mp4 안에서 읽는 코덱이면 복사만 한다 (빠름)
            vcodec = ["-c:v", "copy"] if not v or v == "h264" else \
                     ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"]
            acodec = ["-c:a", "copy"] if not a or a in ("aac", "mp3") else ["-c:a", "aac"]
            r = subprocess.run([ffmpeg_path(), "-nostdin", "-v", "error", "-y", "-i", path,
                                "-map", "0:v:0?", "-map", "0:a:0?", *vcodec, *acodec,
                                "-movflags", "+faststart", str(tmp)], creationflags=_NO_WINDOW)
            if r.returncode != 0:
                tmp.unlink(missing_ok=True)
                return {"error": "이 영상은 재생할 수 없어요. 대본은 그대로 볼 수 있어요."}
            tmp.replace(out)
        return self.media_url(str(out), check=False)

    def save_project(self, project, path=None):
        """{"path"} 또는 {"error"}, 대화상자를 취소하면 {}"""
        if not path:
            name = Path(project.get("media_path", "대본")).stem + ".json"
            path = self._dialog(webview.FileDialog.SAVE, PROJECT_TYPES, name, str(_projects_dir()))
            if not path:
                return {}
        try:
            export.save_json(project, path)
        except OSError:
            traceback.print_exc()
            return {"error": "저장하지 못했어요. 폴더에 쓸 수 있는지 확인해 주세요."}
        _state["dirty"] = False
        _recent_touch(path, project)
        return {"path": path}

    def load_project(self, path):
        try:
            if path.lower().endswith(".zip"):  # 작업 묶음: 풀고 그 안의 작업 파일을 연다
                path = pack.unpack(path, _projects_dir())
            project = export.load_json(path)
        except RuntimeError as e:
            return {"error": str(e)}
        except (OSError, ValueError):
            traceback.print_exc()
            return {"error": "작업 묶음을 풀지 못했어요. 디스크 공간을 확인해 주세요."}
        _recent_touch(path, project)
        return {"project": project, "path": path}

    def shot_base(self):
        if not _state.get("ready"):
            _log("화면 준비 끝 (스크립트가 파이썬을 부름)")
        _state["ready"] = True  # 화면이 처음 부르는 함수: 여기까지 오면 시작이 멈추지 않은 것
        return f"/shot?t={TOKEN}"

    def capture(self, project_path, seg, kind, t, slot=0):
        """seg: {id,start,end}. slot: 한 줄의 몇 번째 사진(0~2). {"file"} 또는 {"error"}"""
        media = (_state.get("project") or {}).get("media_path")
        try:
            if not project_path:
                raise RuntimeError("먼저 저장한 뒤에 캡처할 수 있어요.")
            name = capture.capture(media, project_path, seg["id"], "gif" if kind == "gif" else "png",
                                   t=t, start=seg["start"], end=seg["end"], slot=int(slot or 0) % capture.MAX_SHOTS)
        except RuntimeError as e:
            return {"error": str(e)}
        except Exception:
            traceback.print_exc()
            return {"error": "장면을 캡처하지 못했어요."}
        return {"file": name}

    def auto_plan(self, segments):
        """장면 자동 캡처: [[줄 번호, [시간들]]]. 컷 감지는 영상마다 한 번 (preview 폴더에 남긴다)"""
        media = (_state.get("project") or {}).get("media_path")
        cuts = capture.scene_cuts(media, app_dir() / "preview") if media and os.path.isfile(media) else None
        return capture.auto_plan(segments, cuts)

    def cast_frames(self, media, times):
        """등장인물 사진 후보: times(초)마다 한 장씩 jpg data URL. 영상이 없으면 []"""
        if not (isinstance(media, str) and os.path.isfile(media)):
            return []

        def grab(t):
            r = subprocess.run([ffmpeg_path(), "-nostdin", "-v", "error", "-ss", f"{max(float(t), 0):.2f}", "-i", media,
                                "-frames:v", "1", "-vf", "scale='min(960,iw)':-2", "-f", "image2pipe", "-c:v", "mjpeg",
                                "-q:v", "3", "-"], capture_output=True, creationflags=_NO_WINDOW)
            return "data:image/jpeg;base64," + base64.b64encode(r.stdout).decode() if r.returncode == 0 and r.stdout else None

        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(4) as ex:
            return [x for x in ex.map(grab, list(times)[:12]) if x]

    def voice_off(self, media, duration=0):
        """목소리 뺀 소리: 처음 한 번 만들고(모델도 처음 한 번 받는다) 재생 주소를 돌려준다. {"url"} / {"error"}"""
        if not (isinstance(media, str) and os.path.isfile(media)):
            return {"error": "원본 영상을 찾지 못했어요."}
        _state["busy"] = "목소리를 빼는 중이에요"
        try:
            _state["mr"] = separate.make_mr(media, float(duration or 0), self._progress)
        except RuntimeError as e:
            return {"error": str(e)}
        except Exception:
            traceback.print_exc()
            return {"error": "목소리를 빼지 못했어요."}
        finally:
            _state["busy"] = None
        return {"url": f"/mr?t={TOKEN}&v={_md5(_state['mr'])[:8]}"}

    def voice_off_ready(self, media):
        """이미 만들어 둔 목소리 뺀 소리가 있나 (있으면 켤 때 기다리지 않는다)"""
        try:
            return separate.mr_path(media).exists()
        except OSError:
            return False

    def _progress(self, stage, frac):
        self._window.evaluate_js(f"onProgress({json.dumps(stage)}, {frac:.4f})")

    def pick_audio(self):
        """▶M. 줄에 붙일 브금 파일. {"path","name"} / {"error"} / None(취소)"""
        path = self._dialog(webview.FileDialog.OPEN, AUDIO_TYPES)
        if not path:
            return None
        if not export.bgm_ok(path):
            return {"error": f"{int(export.BGM_MAX / 1e6)}MB 이하의 mp3 · m4a · ogg · wav · flac 파일만 넣을 수 있어요."}
        return {"path": path, "name": Path(path).name}

    def bgm_url(self, path):
        """▶M. 줄 브금을 앱 안에서 들어보는 주소. 넣을 수 없는 파일(없거나 형식·크기가 안 맞음)이면 None"""
        if not export.bgm_ok(path):
            return None
        _state["bgm"] = path
        return f"/bgm?t={TOKEN}&v={_md5(path)[:8]}"

    def pick_image(self):
        path = self._dialog(webview.FileDialog.OPEN, IMAGE_TYPES)
        return self.image_data(path) if path else None

    def image_data(self, path):
        """이미지 파일 → data URL (사진 자르기 창에서 쓴다). 이미지가 아니거나 너무 크면 None"""
        mime = IMAGE_MIME.get(Path(path or "").suffix.lower())
        if not mime or not os.path.isfile(path) or os.path.getsize(path) > 20e6:
            return None
        return f"data:{mime};base64," + base64.b64encode(Path(path).read_bytes()).decode()

    def set_media_source(self, media_path):
        """캡처는 미리보기 파일이 아닌 원본 영상에서 뜬다"""
        _state["project"] = {"media_path": media_path}

    def media_info(self, path):
        """새 대본 만들기 왼쪽 원본 정보: 길이·화면·소리 + 썸네일 주소"""
        try:
            info = audio.probe(path)
            if info["width"]:
                _make_thumb(path)
            has = _thumb_file(path).exists()
            info["thumb"] = f"/thumb?t={TOKEN}&m={_md5(path)}" if has else None
            info["size"] = os.path.getsize(path)
            return info
        except (OSError, RuntimeError) as e:
            return {"error": str(e)}

    def peaks(self, media_path):
        """타임라인 파형. {"data": base64(uint8), "rate"} 또는 {"error"}. 한 번 만들면 다시 쓴다."""
        try:
            key = hashlib.md5(f"{media_path}|{os.path.getmtime(media_path)}".encode()).hexdigest()
            out = app_dir() / "preview" / f"{key}.peaks"
            if not out.exists():
                out.parent.mkdir(exist_ok=True)
                out.write_bytes(audio.peaks(media_path))
            return {"data": base64.b64encode(out.read_bytes()).decode(), "rate": audio.PEAK_RATE}
        except (OSError, RuntimeError) as e:
            return {"error": str(e)}

    def redo(self, media, start, end, lines, language):
        """고른 줄 다시 인식. 사람이 고친 글과 손으로 맞춘 시간은 지키고, 나머지만 새로 인식한 것으로.
        lines: [{text, edited, start, end, fix}]. {"times", "texts", "fresh"} (align.redo 참고) 또는 {"error"}"""
        from app.core.align import redo
        from app.core.audio import load_audio
        from app.core.transcribe import transcribe
        # 고친 줄은 원래 시간이 짧게 잘렸을 수 있어서 앞뒤를 넉넉히 듣는다 (옆 대사 말소리는 redo가 뺀다)
        pad = 1.0 if any(ln.get("edited") for ln in lines) else 0.3
        a = max(start - pad, 0)
        _state["busy"] = "다시 인식하는 중이에요"
        try:
            samples = load_audio(media, a, end - a + pad)
            segs, _ = transcribe(samples, "정확", language or "ko",
                                 lambda f: self._window.evaluate_js(f"onProgress('다시 인식 중', {f:.4f})"))
            segs = [{"words": [(float(ws) + a, float(we) + a, w) for ws, we, w in s["words"]]} for s in segs]
            times, texts, fresh = redo(segs, lines, start, end)
            return {"times": times, "texts": texts, "fresh": fresh}
        except RuntimeError as e:
            return {"error": str(e)}
        except Exception:
            traceback.print_exc()
            return {"error": "다시 인식하지 못했어요."}
        finally:
            _state["busy"] = None

    def translate_ready(self):
        """번역 모델을 받아 뒀는지, 크기 (처음이면 받기 전에 사용자에게 묻는다)"""
        from app.core.models import NLLB_SIZE, nllb_local
        return {"ready": nllb_local() is not None, "size": NLLB_SIZE}

    def translate(self, texts, language):
        """대사들을 한국어로. {"texts": [...]} 또는 {"error"}"""
        from app.core.translate import translate
        _state["busy"] = "번역하는 중이에요"
        try:
            return {"texts": translate(texts, language or "ko",
                                       lambda f: self._window.evaluate_js(f"onProgress('번역 중', {f:.4f})"),
                                       lambda f: self._window.evaluate_js(f"onProgress('번역 모델 받는 중 (처음 한 번만)', {f:.4f})"))}
        except RuntimeError as e:
            return {"error": str(e)}
        except Exception:
            traceback.print_exc()
            return {"error": "번역하지 못했어요."}
        finally:
            _state["busy"] = None

    def rediarize(self, media, spans, speakers):
        """화자 다시 나누기: 글은 그대로 두고 줄마다 목소리로 화자만 새로 묶는다.
        spans: [[start, end]] 대사 줄들. {"labels": [묶음 번호], "genders": {"번호": "남"/"여"}, "unsure": [애매한지]} 또는 {"error"}"""
        from app.core.audio import load_audio
        from app.core.diarize import diarize
        from app.core.voice import guess_genders
        _state["busy"] = "화자를 다시 나누는 중이에요"
        try:
            samples = load_audio(media)
            segs = [{"start": float(a), "end": float(b)} for a, b in spans]
            labels, unsure = diarize(samples, segs, int(speakers),
                                     lambda f: self._window.evaluate_js(f"onProgress('화자 구분 중', {f:.4f})"))
            labels = [int(x) for x in labels]
            genders = guess_genders(samples, [{**s, "speaker": str(l)} for s, l in zip(segs, labels)])
            return {"labels": labels, "genders": genders, "unsure": [bool(u) for u in unsure]}
        except RuntimeError as e:
            return {"error": str(e)}
        except Exception:
            traceback.print_exc()
            return {"error": "화자를 다시 나누지 못했어요."}
        finally:
            _state["busy"] = None

    def respeak(self, media, spans, labels, keep):
        """이름 붙인 목소리로 화자 다시 나누기 (diarize.by_voice). {"speakers": [줄마다 화자], "unsure": [...]} 또는 {"error"}"""
        from app.core.audio import load_audio
        from app.core.diarize import by_voice, embed
        _state["busy"] = "화자를 다시 나누는 중이에요"
        try:
            segs = [{"start": float(a), "end": float(b)} for a, b in spans]
            feats = embed(load_audio(media), segs, lambda f: self._window.evaluate_js(f"onProgress('목소리 비교 중', {f:.4f})"))
            speakers, unsure = by_voice(feats, labels, keep)
            return {"speakers": speakers, "unsure": unsure}
        except RuntimeError as e:
            return {"error": str(e)}
        except Exception:
            traceback.print_exc()
            return {"error": "화자를 다시 나누지 못했어요."}
        finally:
            _state["busy"] = None

    # ── 복구 사본 (app_dir/recover): 원본 작업 파일은 건드리지 않고, 강제 종료·오류 뒤 되살리기용 ──
    # key: 작업 파일 경로 (아직 저장 안 한 새 작업은 "media:" + 영상 경로)
    def recover_put(self, key, project):
        try:
            d = app_dir() / "recover"
            d.mkdir(parents=True, exist_ok=True)
            f = d / f"{_md5(key)}.json"
            tmp = f.with_suffix(".tmp")
            tmp.write_text(json.dumps({"key": key, "when": time.time(), "project": project}, ensure_ascii=False), encoding="utf-8")
            tmp.replace(f)
        except OSError:
            traceback.print_exc()  # 복구 사본은 보조라 실패해도 작업은 계속

    def recover_drop(self, key):
        try:
            (app_dir() / "recover" / f"{_md5(key)}.json").unlink(missing_ok=True)
        except OSError:
            traceback.print_exc()

    def recover_list(self):
        """남은 복구 사본, 최근 것부터. [{"key", "when", "project"}]"""
        out = []
        for f in (app_dir() / "recover").glob("*.json"):
            try:
                out.append(json.loads(f.read_text(encoding="utf-8")))
            except (OSError, ValueError):
                f.unlink(missing_ok=True)  # 쓰다 끊긴 사본
        return sorted(out, key=lambda r: -r.get("when", 0))

    # ── 설정 (app_dir/settings.json) ──
    def get_settings(self):
        return _settings_load()

    def set_settings(self, changes):
        """바뀐 키만 받아 합친다"""
        data = {**_settings_load(), **(changes or {})}
        tmp = _settings_file().with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        tmp.replace(_settings_file())
        return data

    def pick_folder(self, start=""):
        r = self._window.create_file_dialog(webview.FileDialog.FOLDER, directory=start or "")
        return (r if isinstance(r, str) else r[0]) if r else None

    def export_dir(self, media):
        """설정의 기본 저장 위치: 영상 옆 / 문서\\Retake / 마지막으로 쓴 곳"""
        st = _settings_load()
        where = st.get("exportDir", "media")
        if where == "last" and st.get("lastDir") and os.path.isdir(st["lastDir"]):
            return st["lastDir"]
        if where == "docs" or not media or not os.path.isdir(os.path.dirname(media)):
            d = _documents() / APP_NAME
            d.mkdir(parents=True, exist_ok=True)
            return str(d)
        return os.path.dirname(media)

    def open_folder(self, path=None):
        """탐색기: 파일이면 그 파일을 골라 둔 채로, 없으면 작업 폴더(문서\\Retake)를 연다"""
        if path and os.path.isfile(path):
            _shell_open("/select,", os.path.normpath(path))
        else:
            _shell_open(os.path.normpath(path if path and os.path.isdir(path) else _projects_dir()))

    def open_log(self):
        """도움말 › 기록 파일: 탐색기에서 log.txt 를 골라 둔 채로 연다 (문제 알릴 때 보낼 파일)"""
        _shell_open("/select,", str(app_dir() / "log.txt"))

    def about(self):
        """정보 화면: 버전, 개발자, GitHub, 오픈소스 목록"""
        from app.core import licenses
        return {"version": licenses.version(), "author": licenses.AUTHOR, "github": licenses.GITHUB,
                "items": licenses.items()}

    # ── 설치본: 업데이트 · 지우기 (Inno Setup 설치기 + 실행기 Retake.exe) ──
    def install_info(self):
        """설치기로 깐 것인지 (개발 폴더면 업데이트·지우기 버튼을 안 보인다)"""
        from app.core import licenses
        return {"installed": (_ROOT / "unins000.exe").is_file(), "version": licenses.version()}

    def check_update(self):
        from app.core import licenses, updates
        return updates.latest(licenses.version())

    def hand_off(self, kind):
        """업데이트(실행기 --update: 받기·해시 확인·설치) 또는 지우기(제어판과 같은 unins000.exe)를 띄우고 이 프로그램은 닫는다"""
        exe = _ROOT / ("unins000.exe" if kind == "uninstall" else "Retake.exe")
        if not exe.is_file():
            return {"error": "설치한 Retake 에서만 할 수 있어요."}
        subprocess.Popen([str(exe), *([] if kind == "uninstall" else ["--update"])], cwd=_ROOT, creationflags=_BREAKAWAY)
        _log("넘김: " + kind)
        self.close_now()
        return {}

    def license_text(self, name):
        from app.core import licenses
        return licenses.text(name)

    def open_url(self, url):
        if isinstance(url, str) and url.startswith("https://"):  # 앱 안이 아니라 기본 브라우저로
            _shell_open(url)

    def export_preview(self, kind, project, project_path, opts):
        """내보내기 창 미리보기: 문서면 html, srt/txt면 글"""
        try:
            if kind in ("pdf", "html", "docx"):  # 워드도 인쇄용과 같은 모양이라 html 로 미리 본다
                o = {**opts, "bgm": "preview" if kind == "html" else None}
                return {"html": export.to_html(project, capture.shot_dir(project_path) if project_path else None, opts=o)}
            if kind == "md":
                return {"text": export.to_md(project, opts)}
            if kind == "pack":
                return {"text": pack.summary(project, project_path, opts.get("media"))}
            return {"text": _export_text(kind, project, opts)}
        except Exception as e:
            traceback.print_exc()
            return {"error": str(e)}

    def doc_parts(self, project, opts):
        """[대본] 보기 머리·꼬리 (export.doc_parts)"""
        try:
            return export.doc_parts(project, opts)
        except Exception as e:
            traceback.print_exc()
            return {"error": str(e)}

    def export_to(self, kind, project, project_path, opts, path, overwrite=False):
        """내보내기 창에서 고른 경로로 바로 저장. {"path"} / {"exists": True} / {"error"}"""
        if os.path.exists(path) and not overwrite:
            return {"exists": True}
        if not os.path.isdir(os.path.dirname(path) or "."):
            return {"error": "저장할 폴더를 찾지 못했어요."}
        try:
            if kind in ("pdf", "html"):
                o = {**opts, "bgm": "embed" if kind == "html" else None}
                text = export.to_html(project, capture.shot_dir(project_path) if project_path else None, opts=o)
                if kind == "pdf":
                    export.to_pdf(text, path)
                else:
                    Path(path).write_text(text, encoding="utf-8")
            elif kind == "docx":
                export.to_docx(project, path, capture.shot_dir(project_path) if project_path else None, opts)
            elif kind in VIDEO_FMT:
                err = self._export_video(project, opts, path, kind)
                if err:
                    return {"error": err}
            elif kind == "md":
                Path(path).write_text(export.to_md(project, opts), encoding="utf-8")
            elif kind == "pack":
                pack.pack(project, project_path, path, bool(opts.get("media")))
            else:
                export.write_text(_export_text(kind, project, opts), path)
        except RuntimeError as e:
            return {"error": str(e)}
        except Exception:
            traceback.print_exc()
            return {"error": "내보내지 못했어요."}
        self.set_settings({"lastDir": os.path.dirname(path)})
        return {"path": path}

    def _export_video(self, project, o, path, kind="video"):
        """자막을 입힌 영상 (kind: VIDEO_FMT). 실패하면 오류 글, 되면 None.
        o: size, pos(bottom/top), outline, names, quality(fast/normal/high), height(0=원본), start, end,
           audio("mr"=목소리 뺀 소리)"""
        media = project.get("media_path")
        v, a = _codecs(media)
        if not v:
            return "영상이 없는 파일이라 자막을 입힐 수 없어요."
        mr = []
        if o.get("audio") == "mr":
            try:
                mr = ["-i", separate.make_mr(media, float(o.get("duration") or 0), self._progress)]
            except RuntimeError as e:
                return str(e)
        start, end = float(o.get("start") or 0), float(o.get("end") or 0)
        duration = (end - start) if end else float(o.get("duration") or 0)
        cut = (["-ss", f"{start:.3f}"] if start else []) + (["-to", f"{end:.3f}"] if end else [])
        vcodec, acodec = VIDEO_FMT[kind]
        if kind == "video":  # mp4: 소리는 되도록 그대로, 영상은 고른 화질로
            acodec = ["-c:a", "copy"] if (mr or a in ("aac", "mp3")) and not cut else acodec
            crf, preset = {"fast": ("23", "veryfast"), "high": ("17", "slow")}.get(o.get("quality"), ("19", "veryfast"))
            vcodec = [*vcodec, "-preset", preset, "-crf", crf]
        if mr:  # 영상은 원본, 소리는 목소리 뺀 것. 자를 때는 두 입력 모두 같은 구간
            mr = [*cut, *mr, "-map", "0:v:0", "-map", "1:a:0"]
        style = _sub_style(o)
        h = int(o.get("height") or 0)
        vf = (f"scale=-2:'min({h},ih)'," if h else "") + f"subtitles=sub.srt:force_style='{style}'"
        _state["busy"] = "자막 영상을 만드는 중이에요"
        try:
            with tempfile.TemporaryDirectory() as tmp:
                Path(tmp, "sub.srt").write_text(
                    export.to_srt(project, names=bool(o.get("names")), burn=True, shift=start), encoding="utf-8")
                out = Path(tmp, "out" + Path(path).suffix)
                # 자막 파일은 작업 폴더 기준 상대 경로로 (윈도우 경로의 : \\ 를 필터가 잘못 읽는다)
                # -ss를 -i 앞에 두면 잘라낸 영상 시간이 0부터 시작해서 자막도 shift 만큼 당긴다
                p = subprocess.Popen([ffmpeg_path(), "-nostdin", "-v", "error", "-y", *cut, "-i", media, *mr,
                                      "-vf", vf, *vcodec, *acodec, *(["-movflags", "+faststart"] if kind == "video" else []),
                                      "-progress", "pipe:1", str(out)],
                                     cwd=tmp, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                     creationflags=_NO_WINDOW)
                for line in p.stdout:
                    if line.startswith("out_time_us=") and duration:
                        f = min(int(line.split("=")[1] or 0) / 1e6 / duration, 1)
                        self._window.evaluate_js(f"onProgress('자막 입히는 중', {f:.4f})")
                err = p.stderr.read()
                if p.wait() != 0 or not out.is_file():
                    print(err)
                    return "자막 영상을 만들지 못했어요."
                shutil.move(str(out), path)
        finally:
            _state["busy"] = None
        return None


# 자막 영상 형식: [영상 코덱], [소리 코덱]. mov·mkv는 편집용 무손실(에 가까운) 원본
VIDEO_FMT = {
    "video": (["-c:v", "libx264", "-pix_fmt", "yuv420p"], ["-c:a", "aac", "-b:a", "192k"]),
    "mov": (["-c:v", "prores_ks", "-profile:v", "3", "-pix_fmt", "yuv422p10le"], ["-c:a", "pcm_s16le"]),  # ProRes 422 HQ
    "mkv": (["-c:v", "ffv1", "-level", "3", "-g", "1"], ["-c:a", "flac"]),  # 완전 무손실
}


def _projects_dir():
    d = _documents() / APP_NAME
    d.mkdir(parents=True, exist_ok=True)
    return d


def _to_recycle_bin(paths):
    """SHFileOperation으로 휴지통에 (되살릴 수 있게). 성공하면 True"""
    from ctypes import wintypes

    class OP(ctypes.Structure):
        _fields_ = [("hwnd", wintypes.HWND), ("wFunc", ctypes.c_uint), ("pFrom", ctypes.c_wchar_p),
                    ("pTo", ctypes.c_wchar_p), ("fFlags", ctypes.c_ushort), ("fAnyOperationsAborted", wintypes.BOOL),
                    ("hNameMappings", ctypes.c_void_p), ("lpszProgressTitle", ctypes.c_wchar_p)]
    # FO_DELETE=3, FOF_ALLOWUNDO=0x40 | FOF_NOCONFIRMATION=0x10 | FOF_SILENT=0x4 | FOF_NOERRORUI=0x400
    op = OP(None, 3, "\0".join(os.path.abspath(p) for p in paths) + "\0\0", None, 0x40 | 0x10 | 0x4 | 0x400)
    return ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op)) == 0 and not op.fAnyOperationsAborted


def _settings_file():
    return app_dir() / "settings.json"


def _settings_load():
    try:
        d = json.loads(_settings_file().read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _export_text(kind, project, o):
    if kind == "srt":
        return export.to_srt(project, names=o.get("names", True), dirs=bool(o.get("dirs")))
    return export.to_txt(project, o.get("fmt", "name"), footer=bool(o.get("credit")))


def _sub_style(o):
    """영상 자막 모양 → ASS force_style. Alignment는 SRT라서 옛 SSA 번호: 2 아래 가운데, 6 위 가운데"""
    return (f"FontName=Malgun Gothic,FontSize={int(o.get('size') or 20)},Outline={float(o.get('outline', 1.6)):g},"
            f"Shadow=0,MarginV=24,BorderStyle=1,Alignment={6 if o.get('pos') == 'top' else 2}")


def _bind(window):
    def on_drop(e):
        files = e.get("dataTransfer", {}).get("files", [])
        paths = [f["pywebviewFullPath"] for f in files if f.get("pywebviewFullPath")]
        if paths:
            window.evaluate_js(f"onDropFiles({json.dumps(paths)})")

    window.dom.document.events.drop += DOMEventHandler(on_drop, True, True)
    # 창 이벤트(shown 등) 안에서 창을 건드리면 화면 스레드와 서로 기다리다 멈춘다. 준비가 끝난 여기서 한다
    if hwnd := _find_app_window():
        _restore_placement(hwnd)
        try:
            _style_title_bar(hwnd)
        except Exception:
            traceback.print_exc()
    _bring_to_front(window)


def run(initial_files=()):
    if _already_running():
        # shortcut: 이미 열린 창을 앞으로 가져오기만 한다. 끌어다 놓은 파일을 그 창에 넘기려면 프로세스 간 통신이 필요하다
        for _ in range(20):  # 막 켜지는 중일 수 있어서 창이 뜨기를 잠깐 기다린다
            if hwnd := _find_app_window():
                _focus(hwnd)
                return
            time.sleep(0.5)
        _kill_leftovers()  # 창 없이 남은 이전 실행 (닫다가 멈춘 것): 정리하고 새로 연다
    elif _webview_locked():
        _kill_leftovers()
    _kill_children_on_exit()
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    api = Api([str(Path(p).resolve()) for p in initial_files])
    window = webview.create_window(APP_NAME, f"http://127.0.0.1:{server.server_port}/index.html",
                                   js_api=api, width=1440, height=900, min_size=(1000, 640),
                                   background_color="#141416")
    api._window = window

    def close_flow():
        # 저장 안 한 변경이 있으면 묻고, "닫는 중" 을 띄운 채 자식까지 다 끈 뒤 끝낸다 (창이 사라지면 완전히 닫힌 것)
        try:
            if _state["busy"] and not window.create_confirmation_dialog("작업 중", f"{_state['busy']}. 닫으면 멈춰요. 그래도 닫을까요?"):
                return
            if _state["dirty"]:  # 저장하고 닫기 · 저장 안 함 · 취소 를 화면 창에서 고른다 (끝내기는 Api.close_now)
                window.evaluate_js("askClose()")
                return
            window.evaluate_js("showClosing()")
            time.sleep(0.3)  # 그려질 틈
        except Exception:
            traceback.print_exc()
        finally:
            _state["closing"] = False
        _quit()

    def on_closing():
        # 창 이벤트 안에서 창을 건드리면 멈출 수 있어서, 닫기는 일단 취소하고 다른 스레드에서 처리한다
        if _state.get("closing"):  # 닫는 중에 또 누르면 (무언가 멈춘 것) 바로 끝낸다
            _quit()
        _state["closing"] = True
        threading.Thread(target=close_flow, daemon=True).start()
        return False

    def watchdog():
        # 40초 안에 화면이 파이썬을 한 번도 부르지 않으면 시작이 멈춘 것 (WebView2 가 꼬였을 때): 정리하고 다시 띄운다
        time.sleep(40)
        if not _state.get("ready"):
            _restart(list(initial_files))

    window.events.closing += on_closing
    window.events.closed += _quit  # 창이 닫혔는데 webview.start 가 안 돌아와도 끝나게
    window.events.shown += lambda: _log("창 보임")
    window.events.loaded += lambda: _log("화면 불러옴 (index.html)")
    threading.Thread(target=watchdog, daemon=True).start()
    _log("WebView2 시작")
    webview.start(_bind, window, private_mode=False, storage_path=str(app_dir() / "webview"))
    # 창을 닫으면 바로 끝낸다. 받던 모델이나 변환 스레드를 기다리면 프로그램이 뒤에 남아
    # 다시 실행이 안 된다(하나만 실행 규칙). 받던 파일은 다음에 이어받는다
    _quit()
