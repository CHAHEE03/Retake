"""인식된 대사 줄과 화자 번호를 합쳐 JSON segments로 만든다. 화자 번호는 처음 등장한 순서로 다시 매긴다."""


def merge(segments, labels):
    order = {}
    out = []
    for i, (s, label) in enumerate(zip(segments, labels)):
        spk = order.setdefault(label, len(order))
        seg = {"id": i, "start": round(s["start"], 2), "end": round(s["end"], 2), "speaker": f"SPEAKER_{spk}", "text": s["text"]}
        if s.get("words"):  # 단어 시간: 줄을 자를 때 글자를 어디서 나눌지 (화면의 splitLine)
            seg["words"] = [[round(float(a), 2), round(float(b), 2), w] for a, b, w in s["words"]]
        out.append(seg)
    return out


if __name__ == "__main__":
    segs = [{"start": t, "end": t + 1, "text": str(t)} for t in range(3)]
    assert [s["speaker"] for s in merge(segs, [2, 0, 2])] == ["SPEAKER_0", "SPEAKER_1", "SPEAKER_0"]
    assert merge([], []) == []
    assert merge([{"start": 0, "end": 1, "text": "a b", "words": [(0.001, 0.4, " a"), (0.5, 1, " b")]}], [0])[0]["words"] == [[0.0, 0.4, " a"], [0.5, 1, " b"]]
    print("merge ok")
