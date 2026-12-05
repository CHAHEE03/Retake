"""작업 묶음 (.zip): 다른 PC로 옮기기. 작업 파일 + 장면 사진 폴더 + (고르면) 영상·배경 음악을 한 파일로.
열면 문서\\Retake\\<이름>\\ 에 풀고, 묶음 안의 상대 경로를 그 PC의 실제 경로로 바꾼다."""
import json
import os
import zipfile
from pathlib import Path, PurePosixPath

from . import capture

MEDIA = "media/"


def _media_files(project):
    """[(경로, 쓰는 곳)] 영상 + 배경 음악 (있는 파일만)"""
    out = [(project.get("media_path"), "media_path")]
    out += [(s.get("bgm"), s["id"]) for s in project.get("segments", []) if s.get("bgm")]
    return [(p, k) for p, k in out if p and os.path.isfile(p)]


def summary(project, project_path, with_media):
    """내보내기 창 미리보기 글"""
    shots = list(capture.shot_dir(project_path).glob("*")) if project_path and capture.shot_dir(project_path).is_dir() else []
    lines = [f"작업 파일 · 대사 {sum(not s.get('kind') for s in project['segments'])}줄", f"장면 사진 {len(shots)}장"]
    mb = lambda f: f"{os.path.getsize(f) / 1e6:,.0f}MB"
    for p, k in _media_files(project):
        lines.append(f"{'영상' if k == 'media_path' else '배경 음악'} {Path(p).name} ({mb(p)})" if with_media else "")
    if not with_media:
        lines.append("영상은 빼요 · 다른 PC에서 열면 영상을 다시 골라 주세요")
    return "\n".join(x for x in lines if x)


def pack(project, project_path, path, with_media=True):
    p = json.loads(json.dumps(project))  # 원본 작업은 건드리지 않게 복사
    name = Path(project_path).stem if project_path else Path(p.get("media_path") or "대본").stem
    files, used = [], set()  # [(실제 파일, 묶음 안 이름)]
    if with_media:
        for src, key in _media_files(p):
            arc, n = MEDIA + Path(src).name, 2
            while arc in used:  # 이름이 같은 다른 파일
                arc, n = f"{MEDIA}{Path(src).stem} ({n}){Path(src).suffix}", n + 1
            used.add(arc)
            files.append((src, arc))
            if key == "media_path":
                p["media_path"] = arc
            else:
                next(s for s in p["segments"] if s["id"] == key)["bgm"] = arc
    d = capture.shot_dir(project_path) if project_path else None
    if d and d.is_dir():
        files += [(str(f), f"{name}_캡처/{f.name}") for f in d.iterdir() if f.is_file()]
    tmp = Path(str(path) + ".part")
    try:
        with zipfile.ZipFile(tmp, "w") as z:
            z.writestr(f"{name}.json", json.dumps(p, ensure_ascii=False, indent=2), zipfile.ZIP_DEFLATED)
            for src, arc in files:
                z.write(src, arc, zipfile.ZIP_STORED)  # 영상·사진은 이미 압축돼 있어 그대로 (빠르게)
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)


def unpack(zip_path, dest_root) -> str:
    """묶음을 dest_root\\<묶음 이름>\\ 에 풀고 작업 파일 경로를 돌려준다"""
    try:
        z = zipfile.ZipFile(zip_path)
    except (OSError, zipfile.BadZipFile) as e:
        raise RuntimeError("작업 묶음을 열지 못했어요. Retake 로 내보낸 .zip 인지 확인해 주세요.") from e
    with z:
        names = z.namelist()
        js = [n for n in names if "/" not in n and n.lower().endswith(".json")]
        if len(js) != 1:
            raise RuntimeError("작업 묶음이 아니에요. Retake 로 내보낸 .zip 인지 확인해 주세요.")
        stem = Path(zip_path).stem.removesuffix(" 작업")
        dest, n = Path(dest_root) / stem, 2
        while dest.exists():
            dest, n = Path(dest_root) / f"{stem} ({n})", n + 1
        for m in names:  # 묶음 밖으로 풀리는 이름은 막는다 (../ · 절대 경로)
            pp = PurePosixPath(m)
            if pp.is_absolute() or ".." in pp.parts or ":" in m:
                raise RuntimeError("작업 묶음 안의 파일 이름이 이상해서 열지 않았어요.")
        dest.mkdir(parents=True)
        z.extractall(dest)
    jp = dest / js[0]
    p = json.loads(jp.read_text(encoding="utf-8"))
    fix = lambda v: str(dest / v) if isinstance(v, str) and v.startswith(MEDIA) else v
    p["media_path"] = fix(p.get("media_path"))
    for s in p.get("segments", []):
        if s.get("bgm"):
            s["bgm"] = fix(s["bgm"])
    jp.write_text(json.dumps(p, ensure_ascii=False, indent=2), encoding="utf-8")
    return str(jp)


if __name__ == "__main__":
    import tempfile
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        (t / "a.mp4").write_bytes(b"v")
        (t / "m.mp3").write_bytes(b"m")
        (t / "w").mkdir()
        proj_path = t / "w" / "장면.json"
        (t / "w" / "장면_캡처").mkdir()
        (t / "w" / "장면_캡처" / "L1.jpg").write_bytes(b"j")
        proj = {"version": 1, "media_path": str(t / "a.mp4"), "speakers": {},
                "segments": [{"id": 1, "start": 0, "end": 1, "text": "x"}, {"id": 2, "kind": "music", "start": 0, "end": 0, "bgm": str(t / "m.mp3")}]}
        pack(proj, str(proj_path), t / "장면 작업.zip")
        assert proj["media_path"] == str(t / "a.mp4")  # 원본은 그대로
        out = Path(unpack(t / "장면 작업.zip", t / "docs"))
        q = json.loads(out.read_text(encoding="utf-8"))
        assert out == t / "docs" / "장면" / "장면.json", out
        assert Path(q["media_path"]).read_bytes() == b"v" and Path(q["segments"][1]["bgm"]).read_bytes() == b"m"
        assert (out.parent / "장면_캡처" / "L1.jpg").read_bytes() == b"j"
        assert Path(unpack(t / "장면 작업.zip", t / "docs")).parent.name == "장면 (2)"
        pack(proj, str(proj_path), t / "b.zip", with_media=False)
        assert json.loads(zipfile.ZipFile(t / "b.zip").read("장면.json"))["media_path"] == str(t / "a.mp4")
        with zipfile.ZipFile(t / "bad.zip", "w") as z:
            z.writestr("x.json", "{}")
            z.writestr("../evil.txt", "e")
        try:
            unpack(t / "bad.zip", t / "docs")
            raise AssertionError("zip-slip 을 막지 못함")
        except RuntimeError:
            pass
    print("pack ok")
