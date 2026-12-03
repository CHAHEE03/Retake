"""대사 장면 캡처(사진·GIF). 작업 파일 옆 '<이름>_캡처' 폴더에 저장한다."""
import re
import subprocess
from pathlib import Path

from .audio import ffmpeg_path

_NO_WINDOW = 0x08000000
GIF_MAX = 4.0  # 초. 길면 파일이 너무 커진다
NAME = re.compile(r"L\d+\.(jpg|gif)")


def shot_dir(project_path) -> Path:
    p = Path(project_path)
    return p.with_name(p.stem + "_캡처")


def shot_file(project_path, name):
    """안전한 이름일 때만 경로, 아니면 None"""
    return shot_dir(project_path) / name if NAME.fullmatch(name or "") else None


def capture(media, project_path, seg_id, kind, t=0.0, start=0.0, end=0.0) -> str:
    """kind: 'jpg' 는 t초 한 장, 'gif' 는 start~end(최대 GIF_MAX초). 파일 이름을 돌려준다."""
    d = shot_dir(project_path)
    d.mkdir(exist_ok=True)
    name = f"L{int(seg_id)}.{kind}"
    out = d / name
    if kind == "jpg":
        args = ["-ss", f"{max(t, 0):.3f}", "-i", str(media), "-frames:v", "1",
                "-vf", "scale='min(1280,iw)':-2", "-q:v", "2"]
    else:
        dur = min(max(end - start, 0.5) + 0.2, GIF_MAX)
        args = ["-ss", f"{max(start, 0):.3f}", "-t", f"{dur:.3f}", "-i", str(media),
                "-vf", "fps=12,scale='min(480,iw)':-2:flags=lanczos,split[a][b];"
                       "[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a", "-loop", "0"]
    r = subprocess.run([ffmpeg_path(), "-nostdin", "-v", "error", "-y", *args, str(out)],
                       creationflags=_NO_WINDOW, capture_output=True)
    if r.returncode != 0 or not out.is_file() or out.stat().st_size == 0:
        out.unlink(missing_ok=True)
        raise RuntimeError("장면을 캡처하지 못했어요. 영상이 없는 파일이거나 원본 위치가 바뀌었을 수 있어요.")
    return name


def auto_targets(segments, gap=2.0, every=45.0):
    """장면이 바뀌었을 법한 줄 번호: 첫 줄, 앞 대사와 gap초 이상 떨어진 줄, 마지막 캡처에서 every초 지난 줄"""
    out, last = [], None
    lines = [(i, s) for i, s in enumerate(segments) if not s.get("kind") or s["kind"] == "scene"]
    for k, (i, s) in enumerate(lines):
        if s.get("shot"):
            last = s["start"]
            continue
        prev_end = lines[k - 1][1]["end"] if k else None
        scene = s.get("kind") == "scene"
        if scene and k + 1 < len(lines) and lines[k + 1][1].get("shot"):
            continue  # 장면 첫 대사에 이미 사진이 있으면 장면 줄엔 안 넣는다
        if k == 0 or scene or s["start"] - prev_end >= gap or last is None or s["start"] - last >= every:
            if out and segments[out[-1]].get("kind") == "scene" and segments[out[-1]]["start"] == s["start"]:
                continue  # 바로 앞 장면 줄에 이미 넣었다
            out.append(i)
            last = s["start"]
    return out


if __name__ == "__main__":
    segs = [{"start": 0, "end": 2}, {"start": 2.5, "end": 4}, {"start": 7, "end": 8},
            {"start": 8.2, "end": 9, "shot": "L3.jpg"}, {"start": 60, "end": 61}]
    assert auto_targets(segs) == [0, 2, 4], auto_targets(segs)
    sc = [{"kind": "scene", "start": 0, "end": 0}, {"start": 0, "end": 2}, {"start": 2.5, "end": 3},
          {"kind": "effect", "start": 9, "end": 9}, {"kind": "scene", "start": 9, "end": 9}, {"start": 9, "end": 10}]
    assert auto_targets(sc) == [0, 4], auto_targets(sc)
    assert shot_file("C:/a/b.json", "L3.jpg") == Path("C:/a/b_캡처/L3.jpg")
    assert shot_file("C:/a/b.json", "../x.jpg") is None
    print("capture ok")
