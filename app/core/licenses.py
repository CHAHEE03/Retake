"""정보 화면: 버전, 개발자, 오픈소스 목록과 라이선스 전문.
파이썬 패키지는 설치된 정보에서 바로 읽는다 (uv가 설치한 그대로라 목록이 어긋나지 않는다)."""
import importlib.metadata as md
import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
RES = Path(__file__).resolve().parent.parent / "resources"

# 정보 화면에 보일 개발자 표기와 GitHub 주소. 비워 두면 그 줄을 숨긴다
AUTHOR = "CHAHEE03"
GITHUB = "https://github.com/CHAHEE03/Retake-release"  # 설치 파일을 올리는 공개 저장소 (소스는 비공개)

# 파이썬 패키지가 아닌 것들 (프로그램과 같이 쓰거나 처음 실행 때 받는 것)
EXTRA = [
    {"name": "FFmpeg", "license": "GPL-3.0-or-later", "url": "https://ffmpeg.org",
     "note": "ffmpeg.exe를 별도 프로그램으로 실행만 해요. gyan.dev 빌드이며 소스는 ffmpeg.org/download.html, www.gyan.dev/ffmpeg/builds 에서 받을 수 있어요.",
     "file": "ffmpeg-LICENSE.txt"},
    {"name": "Whisper 음성 인식 모델 (OpenAI)", "license": "MIT", "url": "https://github.com/openai/whisper",
     "note": "Systran이 faster-whisper용으로 바꾼 모델(MIT)을 처음 실행 때 받아요."},
    {"name": "CAM++ 화자 구분 모델 (3D-Speaker)", "license": "Apache-2.0", "url": "https://github.com/modelscope/3D-Speaker",
     "note": "sherpa-onnx가 배포하는 onnx 파일 두 개(화자 구분, 성별 구분용)를 처음 실행 때 받아요."},
    {"name": "AfriSpeech Gender-ID 성별 판별 모델", "license": "CC-BY-4.0", "url": "https://huggingface.co/AfriSpeech/afrispeech-gender-id",
     "note": "© AfriSpeech. 화자의 성별 짐작에 써요. 처음 실행 때 onnx 파일을 받아요."},
    {"name": "Spleeter 목소리 분리 모델 (Deezer)", "license": "MIT", "url": "https://github.com/deezer/spleeter",
     "note": "목소리 빼기(MR)를 처음 켤 때 sherpa-onnx가 배포하는 onnx 파일을 받아요."},
    {"name": "NLLB-200 번역 모델 (Meta)", "license": "CC-BY-NC-4.0", "url": "https://huggingface.co/facebook/nllb-200-distilled-1.3B",
     "note": "© Meta. 대본 번역에 써요. 비상업 용도로만 쓸 수 있어요. 처음 번역할 때 OpenNMT가 CTranslate2용으로 바꾼 파일을 받아요."},
    {"name": "Pretendard 글꼴", "license": "OFL-1.1", "url": "https://github.com/orioncactus/pretendard",
     "note": "화면에 쓰는 글꼴", "file": "../ui/web/fonts/OFL.txt"},
    {"name": "uv", "license": "MIT OR Apache-2.0", "url": "https://github.com/astral-sh/uv", "note": "설치와 실행 도구"},
    {"name": "Python", "license": "PSF-2.0", "url": "https://www.python.org", "note": "uv가 설치해요."},
    {"name": "Microsoft Edge WebView2", "license": "Microsoft 소프트웨어 사용 조건",
     "url": "https://developer.microsoft.com/microsoft-edge/webview2/", "note": "Windows에 들어 있는 화면 엔진"},
    {"name": "NVIDIA CUDA · cuDNN", "license": "NVIDIA 소프트웨어 사용권 계약", "url": "https://docs.nvidia.com/cuda/eula/",
     "note": "NVIDIA 그래픽카드가 있을 때만 설치돼요."},
]
_LICENSE_FILE = re.compile(r"(^|/)(LICEN[CS]E|COPYING|NOTICE)[^/]*$", re.I)


def _norm(n):
    return re.sub(r"[-_.]+", "-", n).lower()


def version():
    try:
        return tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
    except (OSError, KeyError, ValueError):
        return ""


def _roots():
    try:
        deps = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["project"]["dependencies"]
    except (OSError, KeyError, ValueError):
        deps = ["faster-whisper", "sherpa-onnx", "numpy", "pywebview"]
    return [re.split(r"[<>=!~;\[ ]", d, maxsplit=1)[0] for d in deps]


def _dists():
    """pyproject 의존성에서 시작해 실제로 설치된 패키지만 따라간다 (extra 전용은 뺀다)"""
    seen, todo, out = set(), _roots(), []
    while todo:
        n = _norm(todo.pop())
        if n in seen:
            continue
        seen.add(n)
        try:
            d = md.distribution(n)
        except md.PackageNotFoundError:
            continue  # 이 PC에 안 깔린 것(다른 OS 전용 등)
        out.append(d)
        for r in d.requires or []:
            if "extra ==" not in r:
                todo.append(re.split(r"[<>=!~;\[ (]", r, maxsplit=1)[0])
    return out


FIX = {"clr-loader": "MIT", "sherpa-onnx": "Apache-2.0"}  # 메타데이터에 이름이 안 적힌 것 (각 저장소 LICENSE 기준)


def _license(d):
    m = d.metadata
    lic = FIX.get(_norm(m["Name"])) or m.get("License-Expression") or ""
    if not lic:
        lic = (m.get("License") or "").strip()
        if "\n" in lic or len(lic) > 60:  # 라이선스 전문을 통째로 넣은 패키지
            lic = ""
    if not lic:
        lic = next((c.split("::")[-1].strip() for c in m.get_all("Classifier") or [] if c.startswith("License ::")), "")
    return lic.replace(" License", "") or "정보 없음"


def _url(d):
    m = d.metadata
    urls = [u.split(",", 1)[-1].strip() for u in m.get_all("Project-URL") or []]
    return next((u for u in [m.get("Home-page"), *urls] if u and u.startswith("https://")), "")


def items():
    """[{name, version, license, url, note}] 패키지가 먼저, 그다음 EXTRA"""
    pk = [{"name": d.metadata["Name"], "version": d.version, "license": _license(d), "url": _url(d)}
          for d in _dists()]
    pk.sort(key=lambda x: x["name"].lower())
    return pk + [{k: v for k, v in e.items() if k != "file"} for e in EXTRA]


def text(name):
    """라이선스 전문. 패키지에 든 LICENSE 파일들, 없으면 메타데이터의 License"""
    for e in EXTRA:
        if e["name"] == name:
            f = RES / e.get("file", "")
            return f.read_text(encoding="utf-8", errors="replace") if e.get("file") and f.is_file() else \
                f"{e['name']}\n{e['license']}\n{e['url']}\n\n{e['note']}"
    try:
        d = md.distribution(name)
    except md.PackageNotFoundError:
        return ""
    parts = [f"── {f} ──\n{d.locate_file(f).read_text(encoding='utf-8', errors='replace')}"
             for f in d.files or [] if _LICENSE_FILE.search(str(f).replace("\\", "/"))]
    return "\n\n".join(parts) or (d.metadata.get("License") or "") or f"{name}: {_license(d)}"


if __name__ == "__main__":
    its = items()
    names = {_norm(i["name"]) for i in its}
    assert {"faster-whisper", "ctranslate2", "sherpa-onnx", "pywebview", "numpy"} <= names, names
    assert "py-spy" not in names and "pip" not in names, names  # 개발용은 빠진다
    assert all(i["license"] for i in its)
    assert "MIT" in text("faster-whisper") or "Permission is hereby granted" in text("faster-whisper")
    print("licenses ok", len(its), version())
