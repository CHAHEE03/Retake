"""대본 구성: 대사 사이에 장면(#)·지문( )·효과(E.)·음악(▶M.)·메모 줄을 끼운다.
이런 줄은 segments 안에 kind 가 붙은 길이 0짜리 줄로 둔다 (speaker 없음)."""

KINDS = ("scene", "act", "effect", "music", "memo")
SCENE_GAP = 6.0  # 초. 대사가 이만큼 끊기면 장면이 바뀐 것으로 본다


def is_line(s):
    return not s.get("kind")


def add_scenes(segments, gap=SCENE_GAP):
    """첫 대사 앞과 gap초 이상 끊긴 곳에 '# 장면 N' 줄을 넣은 새 목록"""
    out, n = [], 0
    next_id = max((s["id"] for s in segments), default=-1) + 1
    prev = None
    for s in segments:
        if is_line(s) and (prev is None or s["start"] - prev["end"] >= gap):
            n += 1
            out.append({"id": next_id, "kind": "scene", "start": s["start"], "end": s["start"], "text": f"장면 {n}"})
            next_id += 1
        out.append(s)
        if is_line(s):
            prev = s
    return out


if __name__ == "__main__":
    segs = [{"id": 0, "start": 0, "end": 2}, {"id": 1, "start": 3, "end": 4}, {"id": 2, "start": 12, "end": 13}]
    r = add_scenes(segs)
    assert [x.get("text") for x in r if x.get("kind")] == ["장면 1", "장면 2"], r
    assert r[0]["id"] == 3 and r[3]["start"] == 12 and r[4]["id"] == 2, r
    print("script ok")
