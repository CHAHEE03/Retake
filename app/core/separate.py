"""목소리 빼기(MR): Spleeter 2stems(MIT, Deezer)로 원본 소리에서 목소리를 뺀 반주만 남긴다.
처음 한 번 모델(약 35MB)을 받고, 결과는 영상마다 %APPDATA%\\Retake\\preview 에 m4a로 남겨 다시 쓴다."""
import hashlib
import os
import subprocess
import tarfile
from pathlib import Path

import numpy as np

from .audio import ffmpeg_path
from .models import _download, app_dir, models_dir

URL = ("https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/"
       "sherpa-onnx-spleeter-2stems-fp16.tar.bz2")
SR = 44100
CHUNK = 30  # 초. 메모리를 일정하게 쓰려고 나눠서 분리한다
PAD = 8192  # Spleeter 출력이 프레임 단위로 조금 짧아져서 끝을 채워 넣고 잘라낸다
_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def _model_dir() -> Path:
    return models_dir() / "sherpa-onnx-spleeter-2stems-fp16"


def model_ready() -> bool:
    return (_model_dir() / "accompaniment.fp16.onnx").is_file()


def _ensure_model(progress=None):
    if model_ready():
        return
    tar = models_dir() / URL.rsplit("/", 1)[1]
    _download(URL, tar, progress)
    with tarfile.open(tar) as t:
        t.extractall(models_dir(), filter="data")
    tar.unlink(missing_ok=True)
    if not model_ready():
        raise RuntimeError("목소리 빼기 모델을 풀지 못했어요. 다시 시도해 주세요.")


def mr_path(media) -> Path:
    key = hashlib.md5(f"{media}|{os.path.getmtime(media)}|mr1".encode()).hexdigest()
    return app_dir() / "preview" / f"{key}_mr.m4a"


def make_mr(media, duration=0.0, progress=None) -> str:
    """목소리 뺀 소리(m4a) 경로. 이미 만들었으면 바로 돌려준다. progress(단계, 0~1)"""
    out = mr_path(media)
    if out.exists():
        return str(out)
    _ensure_model(lambda f: progress and progress("목소리 빼기 모델 받는 중", f))
    import sherpa_onnx as so
    d = _model_dir()
    sep = so.OfflineSourceSeparation(so.OfflineSourceSeparationConfig(model=so.OfflineSourceSeparationModelConfig(
        spleeter=so.OfflineSourceSeparationSpleeterModelConfig(vocals=str(d / "vocals.fp16.onnx"),
                                                              accompaniment=str(d / "accompaniment.fp16.onnx")),
        num_threads=max(1, min(4, (os.cpu_count() or 2) - 1)))))
    out.parent.mkdir(exist_ok=True)
    tmp = out.with_suffix(".part.m4a")
    dec = subprocess.Popen([ffmpeg_path(), "-nostdin", "-v", "error", "-i", str(media), "-map", "0:a:0", "-ac", "2",
                            "-ar", str(SR), "-f", "f32le", "-"], stdout=subprocess.PIPE, creationflags=_NO_WINDOW)
    enc = subprocess.Popen([ffmpeg_path(), "-nostdin", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2",
                            "-i", "-", "-c:a", "aac", "-b:a", "192k", str(tmp)], stdin=subprocess.PIPE,
                           creationflags=_NO_WINDOW)
    done = 0
    try:
        # shortcut: 조각마다 따로 분리해서 30초 경계에 아주 작은 이음매가 생길 수 있다. 거슬리면 겹쳐 잘라 섞기(crossfade)로
        while buf := dec.stdout.read(SR * CHUNK * 2 * 4):
            x = np.frombuffer(buf[: len(buf) // 8 * 8], np.float32).reshape(-1, 2).T
            n = x.shape[1]
            acc = _separate(sep, x)
            enc.stdin.write(np.ascontiguousarray(acc[:, :n].T, dtype=np.float32).tobytes())
            done += n / SR
            if progress and duration:
                progress("목소리 빼는 중", min(done / duration, 0.99))
        enc.stdin.close()
        ok = dec.wait() == 0 and enc.wait() == 0 and done > 0
    except Exception:
        dec.kill()
        enc.kill()
        tmp.unlink(missing_ok=True)
        raise
    if not ok:
        tmp.unlink(missing_ok=True)
        raise RuntimeError("목소리를 빼지 못했어요. 소리가 없는 영상일 수 있어요.")
    tmp.replace(out)
    return str(out)


def _separate(sep, x):
    """x: (2, n) → 목소리 뺀 반주 (2, n 이상). stems[0] 목소리, stems[1] 반주"""
    padded = np.ascontiguousarray(np.pad(x, ((0, 0), (0, PAD))))
    acc = np.array(sep.process(SR, padded).stems[1].data, dtype=np.float32)
    assert acc.shape[1] >= x.shape[1], (acc.shape, x.shape)
    return acc


if __name__ == "__main__":
    import sys
    import tempfile
    import time
    with tempfile.TemporaryDirectory() as t:
        src = Path(t) / "a.wav"
        subprocess.run([ffmpeg_path(), "-v", "error", "-f", "lavfi", "-i", "sine=f=440:d=65", "-ac", "2", str(src)], check=True)
        os.environ["APPDATA"] = t  # 결과는 임시 폴더에. 모델은 이미 있으면 받지 않게 아래서 경로만 바꾼다
        if len(sys.argv) > 1:
            globals()["_model_dir"] = lambda: Path(sys.argv[1])
        s = time.time()
        r = make_mr(str(src), 65, lambda st, f: None)
        dur = subprocess.run([ffmpeg_path(), "-i", r], capture_output=True, text=True, errors="replace").stderr
        assert "Duration: 00:01:05" in dur, dur
        assert make_mr(str(src)) == r  # 두 번째는 바로
        print("separate ok", round(time.time() - s, 1), "s")
