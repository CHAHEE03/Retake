"""모델 파일 경로와 다운로드 관리. 모든 파일은 %APPDATA%/<APP_NAME>/models 아래에 둔다."""
import fnmatch
import os
import threading
import urllib.request
from pathlib import Path

# huggingface_hub 를 불러오기 전에 정해야 한다.
# xet 방식은 다운로드 중 멈춰도 오류 없이 기다리기만 해서(실제로 겪음) 일반 HTTP로 받는다. 끊기면 이어받는다
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("HF_HUB_DOWNLOAD_TIMEOUT", "30")  # 30초 동안 한 바이트도 안 오면 오류

APP_NAME = "Retake"  # 이름 확정되면 여기만 바꾼다

# 정확도 선택 → faster-whisper 모델 이름
WHISPER_MODELS = {"빠름": "small", "보통": "medium", "정확": "large-v3"}
# faster-whisper가 실제로 쓰는 파일만 받는다 (faster_whisper.utils.download_model 과 같은 목록)
WHISPER_FILES = ["config.json", "preprocessor_config.json", "model.bin", "tokenizer.json", "vocabulary.*"]

# 중국어·영어로 학습된 CAM++. 테스트에서 같은/다른 목소리 차이가 가장 컸다
# "recongition" 오타는 실제 릴리스 태그 이름이다
EMBEDDING_URL = ("https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/"
                 "3dspeaker_speech_campplus_sv_zh_en_16k-common_advanced.onnx")

# 성별: 영어 CAM++ 목소리 특징 위에 작은 판별기(AfriSpeech Gender-ID, CC-BY-4.0). 목소리 높이로는 소리 지르는 남자를
# 여자로 봤다 (오징어게임3: 높이 8/12 → 모델 11/12, 낮은 목소리 규칙까지 12/12)
GENDER_EMB_URL = ("https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/"
                  "3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx")
GENDER_HEAD_URL = ("https://huggingface.co/AfriSpeech/afrispeech-gender-id/resolve/"
                   "e0137ae093a912a809fc38427a8edab2e62fce70/onnx/model.onnx")  # 받는 파일이 바뀌지 않게 버전 고정


def app_dir() -> Path:
    d = Path(os.environ.get("APPDATA", Path.home())) / APP_NAME
    d.mkdir(parents=True, exist_ok=True)
    return d


def models_dir() -> Path:
    d = app_dir() / "models"
    d.mkdir(exist_ok=True)
    return d


def _download(url: str, dest: Path, progress=None):
    """progress(0~1). 중간에 끊기면 .part만 남아서 다음에 다시 받는다."""
    part = dest.with_name(dest.name + ".part")
    try:
        with urllib.request.urlopen(url, timeout=30) as r, open(part, "wb") as f:
            total = int(r.headers.get("Content-Length") or 0)
            done = 0
            while chunk := r.read(1 << 20):
                f.write(chunk)
                done += len(chunk)
                if progress and total:
                    progress(done / total)
    except OSError as e:
        raise RuntimeError("모델 파일을 내려받지 못했어요. 인터넷 연결을 확인해 주세요.") from e
    part.replace(dest)


def _embedding_path() -> Path:
    return models_dir() / EMBEDDING_URL.rsplit("/", 1)[1]


def embedding_model(progress=None) -> str:
    """화자 목소리 특징 모델 경로. 없으면 내려받는다."""
    emb = _embedding_path()
    if not emb.exists():
        _download(EMBEDDING_URL, emb, progress)
    return str(emb)


def _gender_paths():
    return models_dir() / GENDER_EMB_URL.rsplit("/", 1)[1], models_dir() / "afrispeech_gender_head.onnx"


def gender_models(progress=None):
    """(목소리 특징 모델, 성별 판별기) 경로. 없으면 내려받는다."""
    emb, head = _gender_paths()
    if not head.exists():
        _download(GENDER_HEAD_URL, head)
    if not emb.exists():
        _download(GENDER_EMB_URL, emb, progress)
    return str(emb), str(head)


def _ok(p: Path):
    return p.is_file() and p.stat().st_size > 0


def whisper_dir() -> str:
    d = models_dir() / "whisper"
    d.mkdir(exist_ok=True)
    return str(d)


def _repo(quality):
    return f"Systran/faster-whisper-{WHISPER_MODELS[quality]}"


# 번역 (원문 → 한국어): NLLB-200 1.3B distilled, CTranslate2 int8 (약 1.4GB). CC-BY-NC-4.0 (비상업)
NLLB_REPO = "OpenNMT/nllb-200-distilled-1.3B-ct2-int8"
NLLB_REV = "70f572adafa4794890ce7826156a4209717855af"  # 받는 파일이 바뀌지 않게 버전 고정
NLLB_FILES = ["config.json", "model.bin", "shared_vocabulary.json", "tokenizer.json"]
NLLB_SIZE = "약 1.4GB"


def _nllb_dir() -> str:
    d = models_dir() / "nllb"
    d.mkdir(exist_ok=True)
    return str(d)


def _hf_local(repo, cache, files, rev=None):
    """이미 받아 둔 모델 폴더, 없으면 None. 꼭 필요한 파일이 다 있고 비어 있지 않아야 쓸 수 있는 것으로 본다"""
    from huggingface_hub import snapshot_download
    try:
        path = snapshot_download(repo, revision=rev, cache_dir=cache, allow_patterns=files, local_files_only=True)
    except Exception:
        return None
    need = [f for f in ("model.bin", "config.json", "tokenizer.json") if f in files]
    return path if all(_ok(Path(path) / n) for n in need) else None


def _hf_get(repo, cache, files, what, progress=None, rev=None) -> str:
    """모델 폴더 경로. 없으면 받으면서 progress(0~1). what: 오류 문구에 쓸 이름"""
    if path := _hf_local(repo, cache, files, rev):
        return path
    from huggingface_hub import HfApi, snapshot_download
    blobs = Path(cache) / f"models--{repo.replace('/', '--')}" / "blobs"
    done = threading.Event()

    def poll(total):
        # huggingface_hub는 바이트 진행률을 밖으로 주지 않아서 받은 파일 크기를 직접 잰다
        while not done.wait(0.5):
            size = sum(f.stat().st_size for f in blobs.glob("*") if f.is_file()) if blobs.exists() else 0
            progress(min(size / total, 0.99))

    try:
        if progress:
            info = HfApi().model_info(repo, revision=rev, files_metadata=True)
            total = sum(s.size or 0 for s in info.siblings
                        if any(fnmatch.fnmatch(s.rfilename, p) for p in files))
            threading.Thread(target=poll, args=(max(total, 1),), daemon=True).start()
        path = snapshot_download(repo, revision=rev, cache_dir=cache, allow_patterns=files)
    except Exception as e:
        raise RuntimeError(f"{what} 모델을 내려받지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요. "
                           "받던 부분은 이어서 받아요.") from e
    finally:
        done.set()
    if progress:
        progress(1.0)
    return path


def whisper_local(quality):
    return _hf_local(_repo(quality), whisper_dir(), WHISPER_FILES)


def whisper_model(quality, progress=None) -> str:
    return _hf_get(_repo(quality), whisper_dir(), WHISPER_FILES, "음성 인식", progress)


def nllb_local():
    return _hf_local(NLLB_REPO, _nllb_dir(), NLLB_FILES, NLLB_REV)


def nllb_model(progress=None) -> str:
    return _hf_get(NLLB_REPO, _nllb_dir(), NLLB_FILES, "번역", progress, NLLB_REV)


# 처음 실행 때 한 번에 받는 목록 (화면 표시용 이름, 대략 크기)
SETUP_ITEMS = [
    ("빠름", "음성 인식 · 빠름", "약 0.5GB"),
    ("보통", "음성 인식 · 보통", "약 1.5GB"),
    ("정확", "음성 인식 · 정확", "약 3GB"),
    ("speaker", "화자 · 성별 구분", "약 60MB"),
]


def setup_status():
    return [{"key": k, "label": label, "size": size,
             "ready": all(map(_ok, (_embedding_path(), *_gender_paths()))) if k == "speaker" else whisper_local(k) is not None}
            for k, label, size in SETUP_ITEMS]


def setup_download(key, progress=None):
    if key == "speaker":
        embedding_model(progress and (lambda f: progress(f / 2)))
        gender_models(progress and (lambda f: progress(0.5 + f / 2)))
    else:
        whisper_model(key, progress)
