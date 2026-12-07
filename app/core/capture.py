"""대사 장면 캡처(사진·GIF). 작업 파일 옆 '<이름>_캡처' 폴더에 저장한다."""
import hashlib
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

from .audio import ffmpeg_path

_NO_WINDOW = 0x08000000
GIF_MAX = 4.0  # 초. 길면 파일이 너무 커진다
NAME = re.compile(r"L\d+(_[12])?\.(jpg|png|gif)")
MAX_SHOTS = 3  # 한 줄에 가로로 놓는 사진 수
CUT_SCORE = 0.3  # ffmpeg scene 값. 높을수록 확실한 컷만
CUT_GAP = 8.0  # 사진 사이 최소 간격(초)
CUT_EVERY = 45.0  # 컷이 오래 없으면 이만큼마다 한 장


def shots_of(seg):
    """줄의 사진들. 예전 파일은 shot 하나"""
    return list(seg.get("shots") or ([seg["shot"]] if seg.get("shot") else []))


def shot_dir(project_path) -> Path:
    p = Path(project_path)
    return p.with_name(p.stem + "_캡처")


def shot_file(project_path, name):
    """안전한 이름일 때만 경로, 아니면 None"""
    return shot_dir(project_path) / name if NAME.fullmatch(name or "") else None


def capture(media, project_path, seg_id, kind, t=0.0, start=0.0, end=0.0, slot=0) -> str:
    """kind: 'png' 는 t초 한 장, 'gif' 는 start~end(최대 GIF_MAX초). slot: 한 줄의 몇 번째 사진(0~2). 파일 이름을 돌려준다."""
    d = shot_dir(project_path)
    d.mkdir(exist_ok=True)
    name = f"L{int(seg_id)}{f'_{int(slot)}' if slot else ''}.{kind}"
    if kind == "png":
        args = ["-ss", f"{max(t, 0):.3f}", "-i", str(media), "-frames:v", "1",
                "-c:v", "png", "-update", "1"]
    elif kind == "gif":
        dur = min(max(end - start, 0.5) + 0.2, GIF_MAX)
        # 프레임별 팔레트로 원본 크기 프레임을 구간 끝까지 메모리에 쌓지 않는다.
        args = ["-ss", f"{max(start, 0):.3f}", "-t", f"{dur:.3f}", "-i", str(media),
                "-vf", "split[a][b];[a]palettegen=stats_mode=single[p];"
                       "[b][p]paletteuse=new=1:dither=sierra2_4a",
                "-fps_mode", "passthrough", "-loop", "0"]
    else:
        raise ValueError(f"지원하지 않는 캡처 형식: {kind}")
    # 변환에 실패하거나 용량이 모자라도 기존 파일은 그대로 둔다.
    with tempfile.TemporaryDirectory(dir=d.parent) as tmp:
        out = Path(tmp) / name
        r = subprocess.run([ffmpeg_path(), "-nostdin", "-v", "error", "-y", *args, str(out)],
                           creationflags=_NO_WINDOW, capture_output=True)
        if r.returncode != 0 or not out.is_file() or out.stat().st_size == 0:
            raise RuntimeError("장면을 캡처하지 못했어요. 영상이 없는 파일이거나 원본 위치가 바뀌었을 수 있어요.")
        out.replace(d / name)
    return name


def scene_cuts(media, cache_dir=None):
    """화면이 실제로 바뀌는 곳(컷)의 시간들. 영상이 없거나 실패하면 None. cache_dir 이 있으면 결과를 남겨 다시 쓴다"""
    cache = None
    if cache_dir:
        key = hashlib.md5(f"{media}|{os.path.getmtime(media)}|{CUT_SCORE}".encode()).hexdigest()
        cache = Path(cache_dir) / f"{key}_cuts.json"
        if cache.is_file():
            return json.loads(cache.read_text(encoding="utf-8"))
    # 작게 줄여서 비교해야 빠르다. showinfo 가 고른 프레임 시간을 stderr 에 적는다
    r = subprocess.run([ffmpeg_path(), "-nostdin", "-hide_banner", "-i", str(media), "-an", "-sn", "-dn",
                        "-vf", f"scale=160:-2,select='gt(scene,{CUT_SCORE})',showinfo", "-f", "null", "-"],
                       capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=_NO_WINDOW)
    if r.returncode != 0 or "Video:" not in r.stderr:
        return None
    cuts = [round(float(m), 3) for m in re.findall(r"pts_time:\s*([\d.]+)", r.stderr)]
    if cache:
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(json.dumps(cuts), encoding="utf-8")
    return cuts


def _pick(times, n=MAX_SHOTS, gap=1.0):
    """컷 시간들 중 n장: 너무 붙은 컷은 하나로, 많으면 처음·가운데·끝처럼 고르게"""
    out = []
    for t in sorted(times):
        if not out or t - out[-1] >= gap:
            out.append(t)
    if len(out) <= n:
        return out
    return [out[round(k * (len(out) - 1) / (n - 1))] for k in range(n)]


def auto_plan(segments, cuts):
    """자동 사진: [(줄 번호, [찍을 시간들])]. cuts 가 None(영상 없음·감지 실패)이면 예전 규칙으로 한 장씩.
    규칙: 장면 제목 줄은 항상, 그 밖에는 앞 사진에서 CUT_GAP초 넘게 지났고 그사이 컷이 있는 대사,
    컷이 오래 없으면 CUT_EVERY초마다. 한 줄에 지난 사진 뒤로 생긴 컷을 최대 3장까지 가로로"""
    if cuts is None:
        return [(i, [_mid(segments[i])]) for i in auto_targets(segments)]
    out, last = [], None
    rows = [(i, s) for i, s in enumerate(segments) if not s.get("kind") or s["kind"] == "scene"]
    cuts = sorted(cuts)
    for k, (i, s) in enumerate(rows):
        scene = s.get("kind") == "scene"
        # 이 줄 몫의 컷: 앞 줄이 시작한 뒤 ~ 이 줄 끝 (이미 지나간 장면은 넣지 않는다)
        since = rows[k - 1][1]["start"] if k else -1
        pool = [c for c in cuts if since < c <= (s["start"] if scene else s["end"])]
        if shots_of(s):
            last = s["start"]
            continue
        if scene:
            nxt = rows[k + 1][1] if k + 1 < len(rows) else None
            if nxt is not None and shots_of(nxt):
                continue  # 장면 첫 대사에 이미 사진이 있다
            # 장면은 시작한 뒤 15초 안의 컷들로
            ahead = [c for c in cuts if s["start"] <= c <= s["start"] + 15]
            out.append((i, [c + 0.4 for c in _pick(ahead)] or [s["start"] + 0.5]))
            last = s["start"]
            continue
        if out and segments[out[-1][0]].get("kind") == "scene" and segments[out[-1][0]]["start"] == s["start"]:
            last = s["start"]
            continue  # 바로 앞 장면 줄에 넣었다
        if last is None or (pool and s["start"] - last >= CUT_GAP) or s["start"] - last >= CUT_EVERY:
            # 컷 바로 뒤 0.4초 (넘어가는 중간 화면을 피한다). 대사 끝을 넘으면 대사 가운데
            times = [min(c + 0.4, s["end"]) for c in _pick(pool)] or [_mid(s)]
            out.append((i, times))
            last = s["start"]
    return out


def _mid(s):
    return s["start"] + 0.5 if s.get("kind") else (s["start"] + s["end"]) / 2


def auto_targets(segments, gap=2.0, every=45.0):
    """장면이 바뀌었을 법한 줄 번호: 첫 줄, 앞 대사와 gap초 이상 떨어진 줄, 마지막 캡처에서 every초 지난 줄"""
    out, last = [], None
    lines = [(i, s) for i, s in enumerate(segments) if not s.get("kind") or s["kind"] == "scene"]
    for k, (i, s) in enumerate(lines):
        if shots_of(s):
            last = s["start"]
            continue
        prev_end = lines[k - 1][1]["end"] if k else None
        scene = s.get("kind") == "scene"
        if scene and k + 1 < len(lines) and shots_of(lines[k + 1][1]):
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
    assert shot_file("C:/a/b.json", "L3.png") == Path("C:/a/b_캡처/L3.png")
    assert shot_file("C:/a/b.json", "../x.jpg") is None
    assert shot_file("C:/a/b.json", "L3_2.jpg") and shot_file("C:/a/b.json", "L3_3.jpg") is None
    # 컷 규칙: 대사 0~2, 3~5(컷 2.5), 20~22(컷 10, 12, 14, 16 → 3장), 23~24(8초 안 됨)
    d = [{"start": 0, "end": 2}, {"start": 3, "end": 5}, {"start": 20, "end": 22}, {"start": 23, "end": 24, "shots": []}]
    plan = auto_plan(d, [2.5, 10, 12, 14, 16, 23.5])
    assert [i for i, _ in plan] == [0, 2], plan
    assert plan[1][1] == [10.4, 14.4, 16.4], plan
    assert auto_plan(d, [])[0] == (0, [1.0]) and len(auto_plan(d, [])) == 1  # 컷이 없으면 첫 장만 (45초 안)
    sc2 = [{"kind": "scene", "start": 30, "end": 30}, {"start": 30, "end": 32}]
    assert auto_plan(sc2, [31, 33]) == [(0, [31.4, 33.4])], auto_plan(sc2, [31, 33])
    assert auto_plan(segs, None) == [(0, [1.0]), (2, [7.5]), (4, [60.5])], auto_plan(segs, None)
    print("capture ok")
