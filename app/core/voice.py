"""목소리 높이로 남/여를 대충 짐작한다. 배역 나누기의 첫 제안용이라 틀리면 사용자가 고친다."""
import numpy as np

SR = 16000
SPLIT_HZ = 165.0  # 성인 남성 평균 ~120Hz, 여성 ~210Hz 사이


def _f0(frame):
    """한 프레임의 기본 주파수(Hz), 목소리가 아니면 None"""
    frame = frame - frame.mean()
    if np.sqrt(np.mean(frame ** 2)) < 0.01:
        return None
    ac = np.correlate(frame, frame, "full")[len(frame) - 1:]
    lo, hi = SR // 400, SR // 70  # 70~400Hz 범위만 본다
    k = lo + int(np.argmax(ac[lo:hi]))
    return SR / k if ac[k] > 0.3 * ac[0] else None


def pitch(samples, segments):
    """구간들의 중간 음높이(Hz), 못 재면 None"""
    vals = []
    n = int(0.04 * SR)
    for s in segments:
        a = samples[int(s["start"] * SR):int(s["end"] * SR)]
        for i in range(0, len(a) - n, n * 2):  # 프레임을 건너뛰며 본다 (빠르게)
            if (f := _f0(a[i:i + n])) is not None:
                vals.append(f)
            if len(vals) >= 300:
                break
    return float(np.median(vals)) if len(vals) >= 5 else None


def guess_genders(samples, segments):
    """{speaker_id: "남"/"여"} (못 재면 빠짐)"""
    out = {}
    for spk in {s["speaker"] for s in segments}:
        hz = pitch(samples, [s for s in segments if s["speaker"] == spk])
        if hz:
            out[spk] = "여" if hz >= SPLIT_HZ else "남"
    return out


if __name__ == "__main__":
    t = np.arange(SR * 2) / SR
    low = (0.3 * np.sin(2 * np.pi * 120 * t)).astype(np.float32)
    high = (0.3 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
    x = np.concatenate([low, high])
    segs = [{"start": 0, "end": 2, "speaker": "A"}, {"start": 2, "end": 4, "speaker": "B"}]
    g = guess_genders(x, segs)
    assert g == {"A": "남", "B": "여"}, g
    print("voice ok", round(pitch(x, segs[:1])), round(pitch(x, segs[1:])))
