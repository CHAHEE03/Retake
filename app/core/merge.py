"""인식된 대사 줄과 화자 번호를 합쳐 JSON segments로 만든다. 화자 번호는 처음 등장한 순서로 다시 매긴다."""


def merge(segments, labels):
    order = {}
    out = []
    for i, (s, label) in enumerate(zip(segments, labels)):
        spk = order.setdefault(label, len(order))
        out.append({"id": i, "start": round(s["start"], 2), "end": round(s["end"], 2),
                    "speaker": f"SPEAKER_{spk}", "text": s["text"]})
    return out


if __name__ == "__main__":
    segs = [{"start": t, "end": t + 1, "text": str(t)} for t in range(3)]
    assert [s["speaker"] for s in merge(segs, [2, 0, 2])] == ["SPEAKER_0", "SPEAKER_1", "SPEAKER_0"]
    assert merge([], []) == []
    print("merge ok")
