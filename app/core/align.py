"""고친 대사에 맞춰 시간 자르기.
음성 인식이 낸 단어별 시간을 글자 단위로 펴고, 사용자가 쓴 대사 글자와 짝지어(difflib)
각 줄의 첫 글자·끝 글자가 소리에서 나온 시간을 그 줄의 시작·끝으로 삼는다.
shortcut: 정확도는 whisper 단어 시간(보통 ±0.1~0.3초) 수준. 프레임 단위가 필요하면 CTC 강제정렬 모델로 바꾼다."""
from difflib import SequenceMatcher


def _chars(text):
    return [c for c in text.lower() if c.isalnum()]


def align(words, lines):
    """words: [(start, end, word)], lines: [대사 글]. returns 줄마다 (start, end) 또는 소리를 못 찾으면 None"""
    asr, times = [], []
    for ws, we, w in words:
        cs = _chars(w)
        step = (we - ws) / max(len(cs), 1)  # 단어 안에서는 글자마다 고르게 나눈다
        for k, c in enumerate(cs):
            asr.append(c)
            times.append((ws + step * k, ws + step * (k + 1)))
    user, owner = [], []
    for i, line in enumerate(lines):
        cs = _chars(line)
        user += cs
        owner += [i] * len(cs)
    hit = {}  # 사용자 글자 위치 → 인식 글자 위치
    for b in SequenceMatcher(None, asr, user, autojunk=False).get_matching_blocks():
        for k in range(b.size):
            hit[b.b + k] = b.a + k
    out = []
    for i in range(len(lines)):
        got = [hit[u] for u, o in enumerate(owner) if o == i and u in hit]
        out.append((round(times[got[0]][0], 2), round(times[got[-1]][1], 2)) if got else None)
    return out


def redo(asr_segs, lines, lo, hi):
    """한 번 인식한 결과로 고른 줄들을 다시 맞춘다. 사람이 한 것은 절대 덮어쓰지 않는다:
    고친 글(edited)은 글을, 손으로 맞춘 시간(fix.start / fix.end)은 그 시간을 지킨다.
    asr_segs: [{"words": [(start, end, word)]}] (영상 기준 시간)
    lines: [{"text", "edited", "start", "end", "fix": {"start", "end"}}], lo~hi: 고른 구간
    returns (times, texts, fresh)
      times: 남는 줄(고친 글이나 손으로 맞춘 시간이 있는 줄)의 최종 (start, end) / 나머지는 None
      texts: 시간만 손으로 맞추고 글은 안 고친 줄의 새 글 (그 시간 안의 말소리) / 없으면 None
      fresh: None인 줄 자리에 들어갈 새 인식 [{start, end, text}] (남는 줄이 차지한 말소리는 뺀다)"""
    words = [w for s in asr_segs for w in s["words"]]
    n = len(lines)
    times, texts = [None] * n, [None] * n
    fix = lambda ln, w: bool((ln.get("fix") or {}).get(w))
    mid = lambda w: (w[0] + w[1]) / 2
    taken = lambda w: any(a - 0.05 <= mid(w) <= b + 0.05 for a, b in (t for t in times if t))

    def final(ln, a, b):  # 손으로 맞춘 끝은 그대로, 나머지만 새 시간. 뒤집히면 원래대로
        a, b = (ln["start"] if fix(ln, "start") else a), (ln["end"] if fix(ln, "end") else b)
        return (round(a, 2), round(b, 2)) if a < b else (ln["start"], ln["end"])

    ed = [i for i in range(n) if lines[i]["edited"]]
    for i, t in zip(ed, align(words, [lines[i]["text"] for i in ed]) if ed else []):
        times[i] = final(lines[i], *t) if t else (lines[i]["start"], lines[i]["end"])
    for i, ln in enumerate(lines):  # 글은 안 고치고 시간만 손으로 맞춘 줄: 그 시간 안의 말소리가 새 글
        if ln["edited"] or not (fix(ln, "start") or fix(ln, "end")):
            continue
        inside = [w for w in words if ln["start"] - 0.05 <= mid(w) <= ln["end"] + 0.05 and not taken(w)]
        times[i] = final(ln, inside[0][0], inside[-1][1]) if inside else (ln["start"], ln["end"])
        texts[i] = "".join(w[2] for w in inside).strip() or None
    fresh = []
    if None in times or not lines:  # 줄 없이 구간만 끌었으면 그 구간의 말소리가 모두 새 줄
        for s in asr_segs:
            keep = [w for w in s["words"]
                    if lo - 0.15 <= mid(w) <= hi + 0.15 and not taken(w)]  # 앞뒤 여유로 들어온 옆 대사도 뺀다
            text = "".join(w[2] for w in keep).strip()
            if text:
                fresh.append({"start": round(keep[0][0], 2), "end": round(keep[-1][1], 2), "text": text})
    return times, texts, fresh


if __name__ == "__main__":
    w = [(0.0, 0.5, " 안녕하세요."), (0.6, 1.0, " 오늘"), (1.1, 1.6, " 날씨가"), (2.0, 2.4, " 좋네요"),
         (3.0, 3.5, " 산책"), (3.5, 4.0, " 갈까요?")]
    # 인식이 '좋네요'를 줄 하나로, 사용자는 '좋네요 산책'을 뒷줄로 옮기고 오타도 고쳤다
    r = align(w, ["안녕하세요 오늘 날씨가", "좋네요! 산책 갈까요", "없는 말"])
    assert r[0] == (0.0, 1.6) and r[1] == (2.0, 4.0) and r[2] is None, r
    # 섞인 선택: 첫 줄은 사람이 고쳤고, 둘째 줄은 안 고침. 인식은 둘을 한 덩어리로 냈다
    segs = [{"words": w[:4]}, {"words": w[4:]}, {"words": [(9.0, 9.5, " 옆대사")]}]
    L = lambda text, edited, a, b, **fix: {"text": text, "edited": edited, "start": a, "end": b, "fix": fix}
    t, x, f = redo(segs, [L("안녕하세요 오늘 날씨가", True, 0, 2), L("좋네여", False, 2, 4)], 0, 4)
    assert t == [(0.0, 1.6), None] and x == [None, None], t
    assert f == [{"start": 2.0, "end": 2.4, "text": "좋네요"}, {"start": 3.0, "end": 4.0, "text": "산책 갈까요?"}], f
    t, x, f = redo(segs, [L("아무거나", False, 0, 4)], 0, 4)  # 아무것도 안 고쳤으면 그냥 다시 인식
    assert t == [None] and len(f) == 2 and f[0]["text"] == "안녕하세요. 오늘 날씨가 좋네요", f
    # 고친 글 + 손으로 맞춘 시작: 시작은 그대로(0.3), 끝만 소리에 맞춘다
    t, x, f = redo(segs, [L("안녕하세요 오늘 날씨가", True, 0.3, 1.0, start=True)], 0, 2)
    assert t == [(0.3, 1.6)] and f == [], t
    # 글은 안 고치고 시간만 손으로 맞춘 줄: 시간은 그대로, 그 안의 말소리가 새 글. 나머지는 새 줄로
    t, x, f = redo(segs, [L("엉뚱", False, 1.9, 2.5, start=True, end=True), L("뒤", False, 2.5, 4)], 0, 4)
    assert t == [(1.9, 2.5), None] and x == ["좋네요", None], (t, x)
    assert [g["text"] for g in f] == ["안녕하세요. 오늘 날씨가", "산책 갈까요?"], f
    t, x, f = redo(segs, [], 2.9, 4.1)  # 줄 없이 구간만: 그 안의 말소리만 새 줄
    assert t == [] and [g["text"] for g in f] == ["산책 갈까요?"], f
    print("align ok")
