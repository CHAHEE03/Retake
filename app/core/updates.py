"""새 버전 확인 (설정 › 정보). 받기·확인·설치는 실행기 Retake.exe --update 가 한다 (build/Retake.cs)."""
import json
import re
import urllib.request

REPO = "CHAHEE03/Retake-release"  # 설치 파일을 올리는 공개 저장소 (소스는 비공개). Retake.cs 의 REPO 와 같게


def _ver(v):
    return tuple(int(x) for x in re.findall(r"\d+", v or "")[:3])


def latest(mine):
    """{"version", "newer"} 또는 {"error"}"""
    try:
        req = urllib.request.Request(f"https://api.github.com/repos/{REPO}/releases/latest", headers={"User-Agent": "Retake"})
        with urllib.request.urlopen(req, timeout=6) as r:
            tag = json.load(r)["tag_name"].lstrip("vV")
    except Exception:
        return {"error": "새 버전을 확인하지 못했어요. 인터넷 연결을 확인해 주세요."}
    return {"version": tag, "newer": _ver(tag) > _ver(mine)}


if __name__ == "__main__":
    assert _ver("v0.1.10") > _ver("0.1.9") and not _ver("0.1.2") > _ver("0.1.2")
    print("updates ok")
