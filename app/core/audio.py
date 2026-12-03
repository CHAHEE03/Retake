"""ffmpeg로 아무 영상/음성 파일을 16kHz 모노 float32 배열로 읽는다."""
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np

SAMPLE_RATE = 16000


def ffmpeg_path() -> str:
    # 설치본: exe 옆 resources/ffmpeg.exe, 개발 중: app/resources 또는 PATH
    base = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent.parent))
    bundled = base / "resources" / "ffmpeg.exe"
    if bundled.exists():
        return str(bundled)
    found = shutil.which("ffmpeg")
    if not found:
        raise RuntimeError("오디오를 읽는 도구(ffmpeg)를 찾지 못했어요. 프로그램을 다시 설치해 주세요.")
    return found


def load_audio(path: str, start=None, dur=None) -> np.ndarray:
    """start·dur(초)를 주면 그 구간만 읽는다 (부분 다시 인식용)"""
    if not Path(path).is_file():
        raise RuntimeError(f"파일을 찾을 수 없어요: {path}")
    cut = (["-ss", f"{start:.3f}"] if start else []) + (["-t", f"{dur:.3f}"] if dur else [])
    cmd = [ffmpeg_path(), "-nostdin", "-v", "error", *cut, "-i", path,
           "-vn", "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "-"]
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)  # 콘솔 창 깜빡임 방지
    r = subprocess.run(cmd, capture_output=True, creationflags=flags)
    samples = np.frombuffer(r.stdout, dtype=np.float32)
    if r.returncode != 0 or samples.size == 0:
        raise RuntimeError("오디오를 읽지 못했어요. 소리가 들어 있는 영상인지 확인해 주세요.")
    return samples


def parse_probe(text: str) -> dict:
    """ffmpeg -i 출력에서 길이·화면·소리 정보를 읽는다 (ffprobe 없이). 없는 값은 None."""
    import re
    text = "\n".join(ln for ln in text.splitlines() if "attached pic" not in ln)  # mp3 표지 그림은 영상이 아니다
    d = re.search(r"Duration: (\d+):(\d+):([\d.]+)", text)
    v = re.search(r"Video: (\w+).*?, (\d{2,5})x(\d{2,5})", text)
    fps = re.search(r"Video: .*?([\d.]+) fps", text)
    a = re.search(r"Audio: (\w+).*?, (\d+) Hz, ([\w.() ]+?),", text)
    return {
        "duration": int(d[1]) * 3600 + int(d[2]) * 60 + float(d[3]) if d else None,
        "vcodec": v[1] if v else None,
        "width": int(v[2]) if v else None,
        "height": int(v[3]) if v else None,
        "fps": float(fps[1]) if fps else None,
        "acodec": a[1] if a else None,
        "rate": int(a[2]) if a else None,
        "channels": a[3] if a else None,
    }


def probe(path: str) -> dict:
    flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    r = subprocess.run([ffmpeg_path(), "-nostdin", "-hide_banner", "-i", path], capture_output=True,
                       text=True, encoding="utf-8", errors="replace", creationflags=flags)
    return parse_probe(r.stderr)


PEAK_RATE = 100  # 타임라인 파형: 초당 칸 수


def peaks(path: str) -> bytes:
    """타임라인용 파형. 1/PEAK_RATE 초마다 가장 큰 소리를 0~255로. 4kHz로 읽어서 긴 영상도 가볍게."""
    if not Path(path).is_file():
        raise RuntimeError(f"파일을 찾을 수 없어요: {path}")
    rate = 4000
    cmd = [ffmpeg_path(), "-nostdin", "-v", "error", "-i", path,
           "-vn", "-ac", "1", "-ar", str(rate), "-f", "s16le", "-"]
    r = subprocess.run(cmd, capture_output=True, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    x = np.abs(np.frombuffer(r.stdout, dtype=np.int16).astype(np.float32))
    if r.returncode != 0 or x.size == 0:
        raise RuntimeError("파형을 만들지 못했어요.")
    n = rate // PEAK_RATE
    x = np.pad(x, (0, -x.size % n)).reshape(-1, n).max(axis=1)
    x = np.sqrt(x / max(np.percentile(x, 99.5), 1.0))  # 작은 소리도 보이게 제곱근 스케일
    return (np.clip(x, 0, 1) * 255).astype(np.uint8).tobytes()


if __name__ == "__main__":
    i = parse_probe("  Duration: 00:02:59.51, start: 0.000000, bitrate: 366 kb/s\n"
                    "  Stream #0:0[0x1](und): Video: h264 (Main) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), "
                    "640x360 [SAR 1:1 DAR 16:9], 235 kb/s, 30 fps, 30 tbr, 15360 tbn (default)\n"
                    "  Stream #0:1[0x2](eng): Audio: aac (LC) (mp4a / 0x6134706D), 44100 Hz, stereo, fltp, 127 kb/s")
    assert i == {"duration": 179.51, "vcodec": "h264", "width": 640, "height": 360, "fps": 30.0,
                 "acodec": "aac", "rate": 44100, "channels": "stereo"}, i
    i = parse_probe("  Duration: 00:00:32.98, bitrate: 256 kb/s\n"
                    "  Stream #0:0: Audio: pcm_s16le ([1][0][0][0] / 0x0001), 16000 Hz, mono, s16, 256 kb/s")
    assert i["width"] is None and i["acodec"] == "pcm_s16le" and i["channels"] == "mono", i
    import sys as _s
    p = peaks(_s.argv[1])
    assert len(p) > PEAK_RATE and max(p) == 255, len(p)
    print("peaks ok", len(p) / PEAK_RATE, "s")
