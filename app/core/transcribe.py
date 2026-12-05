"""faster-whisper 음성 인식. GPU(CUDA)가 되면 쓰고, 안 되면 CPU int8로 다시 한다."""
import os
import re
import sys
from pathlib import Path

import numpy as np

from .audio import SAMPLE_RATE
from .models import whisper_model


# 말소리 찾기: 기본값(2초 쉬어야 줄 나눔, 기준 0.5)은 빠르게 주고받는 말을 한 줄로 합치고 "응." "어?" 를 버렸다
# (TTS 시험 6인 장면: 놓친 줄 2 → 0, 화자 섞인 줄 2 → 0, 글자 오류 3.0% → 1.5%)
VAD = {"threshold": 0.35, "min_silence_duration_ms": 300, "speech_pad_ms": 200}


# 한 줄 안에서 단어 사이가 이만큼 비면 두 줄로 나눈다 (34초 떨어진 말이 한 줄로 묶여 38초짜리 줄이 생겼다).
# 줄의 시작·끝도 첫 단어 시작 ~ 마지막 단어 끝으로 맞춘다
MAX_GAP = 1.5
END = re.compile(r"[、。，,.!?！？…]$")  # 말이 한 번 끊기는 문장 부호


def split_gaps(seg):
    """{start, end, text, words[(시작, 끝, 글)]} → 단어 사이가 MAX_GAP 넘게 빈 곳에서 나눈 줄들"""
    words = seg["words"]
    if not words:
        return [seg]
    out, cur = [], [words[0]]
    for w in words[1:]:
        gap = w[0] - cur[-1][1]
        if gap > MAX_GAP and not out and len(cur) == 1:
            # whisper 는 줄 첫 단어의 시간을 앞쪽 말소리에 잘못 찍는다 ("운 | 좋게 제일…", "저 | 아저씨 약한 거…")
            # → 첫 단어 하나만 떨어졌으면 자르지 않고 뒷말 시간에 붙인다
            cur = [(w[0], w[0], cur[0][2])]
        elif gap > MAX_GAP:
            # 빈 곳 바로 앞 단어가 쉼표·마침표 뒤 한두 글자뿐이면 뒷말의 첫 글자를 앞에 잘못 찍은 것
            # ("これはですね、キ | ラだから": 키라를 キ 20.9초 · ラ 24.7초로 찍었다) → 뒷말로 옮긴다
            tail = cur[-1][2].strip()
            lone = len(cur) > 1 and len(tail) <= 2 and END.search(cur[-2][2].strip()) and not END.search(tail)
            if lone:
                cur.pop()
            out.append(cur)
            cur = [(w[0], w[0], tail)] if lone else []
        cur.append(w)
    out.append(cur)
    return [{"start": ws[0][0], "end": ws[-1][1], "text": "".join(w[2] for w in ws).strip(), "words": ws} for ws in out]


# 박스 다듬기: whisper 는 줄 첫·끝 단어를 앞뒤 침묵·음악까지 늘려 찍는다
# → 파형(소리 크기)이 둘레 바닥보다 확 커지는 곳을 목소리 시작·끝으로 본다.
# 목소리 감지(VAD)는 숨소리·잡음도 목소리로 봐서 뺐다. 목소리만 분리한 파형과 거의 같았다 (오징어게임3: 차이 0.02초 안팎)
PAD_A, PAD_B, TRIM_MAX = 0.1, 0.15, 2.0  # 목소리 앞·뒤 여유, 한 번에 줄이는 최대(초)


# 확 커진 곳(바닥 +12dB)에서 "바로 앞 배경 소리 +3dB" 넘는 소리를 따라 되짚는다. 0.06초(6칸)까지 끊겨도 이어서, 최대 0.25초.
# 배경을 바로 앞에서 재는 까닭: 음악이 바닥보다 2~6dB 높게 깔린 줄(데스노트)에서 바닥 기준으로 되짚으면 음악을 따라 1.5초 넘게 일찍 시작했다
RISE, DIP, BACK = 3, 6, 25


def _loud(db, a, b):
    """[a, b] 에서 목소리의 처음·끝 (db: 10ms 마다).
    소리 크기가 둘레 바닥보다 12dB 넘게 0.05초 이어지는 곳을 찾고, 거기서 여린 소리까지 앞뒤로 조금 되짚는다
    (확 커진 곳만 쓰면 여린 첫소리(ㅅ·ㅎ·숨)만큼 박스가 늦게 시작했다. 타임라인 파형은 작은 소리도 크게 보여서 그 차이가 보인다)"""
    i0, i1 = int(a * 100), int(b * 100)
    seg = db[i0:i1]
    if len(seg) < 6:
        return None
    floor = np.percentile(db[max(0, i0 - 150): i1 + 150], 15)
    k = np.flatnonzero(np.convolve(seg > floor + 12, np.ones(5), "valid") == 5)
    if not len(k):
        return None
    lo, hi = k[0], k[-1] + 5
    on, off = lo, hi
    # 배경: 확 커진 곳 0.2~0.6초 앞 (끝은 0.2~0.6초 뒤) 의 가운데 값. 줄 밖까지 본다
    def bg(x, y):
        v = db[max(0, x):max(0, y)]
        return np.median(v) if len(v) else floor
    thr = max(floor, bg(i0 + on - 60, i0 + on - 20)) + RISE
    j = lo
    while j > max(0, on - BACK) and lo - j <= DIP:
        j -= 1
        if seg[j] > thr:
            lo = j
    thr = max(floor, bg(i0 + off + 20, i0 + off + 60)) + RISE
    j = hi - 1
    while j < min(len(seg), off + BACK) - 1 and j - (hi - 1) <= DIP:
        j += 1
        if seg[j] > thr:
            hi = j + 1
    return a + lo / 100, a + hi / 100


def _trim(seg, db):
    """파형이 조용한 앞뒤만 줄인다. 늘어난 첫·끝 단어 안에서만 줄여서 단어 하나를 통째로 버리지는 않는다.
    줄 시작부터 음악·소음이 크면 못 줄인다 (목소리를 잘라먹는 쪽보다 낫다)"""
    a, b, words = seg["start"], seg["end"], [list(w) for w in seg["words"]]
    loud = _loud(db, a, b)
    if not words or not loud:
        return seg
    # 첫 단어만 뒷말과 떨어져 있고 그 자리에 목소리가 없으면, whisper 가 첫 글자를 앞쪽에 잘못 찍은 것 → 뒷말에 붙인다
    # (데스노트: "し | なくては…" 1.5초, "何 | も…" 1.3초, "さ | ような…" 0.7초. split_gaps 는 1.5초 넘을 때만 붙인다)
    if len(words) > 1 and words[1][0] - words[0][1] > 0.3 and loud[0] >= words[0][1]:
        words[0][0] = words[0][1] = words[1][0]
    na = min(max(a, loud[0] - PAD_A), a + TRIM_MAX, words[0][1] - 0.05)
    nb = max(min(b, loud[1] + PAD_B), b - TRIM_MAX, words[-1][0] + 0.05)
    na, nb = round(max(na, a), 2), round(min(nb, b), 2)
    if nb - na < 0.3:
        return seg
    words[0][0] = min(max(words[0][0], na), words[0][1])
    words[-1][1] = max(min(words[-1][1], nb), words[-1][0])
    return {**seg, "start": na, "end": nb, "words": [tuple(w) for w in words]}


def trim_to_voice(segs, samples):
    """줄마다 박스를 실제 목소리(파형)에 맞춘다"""
    hop = SAMPLE_RATE // 100
    n = len(samples) // hop
    db = 20 * np.log10(np.sqrt((samples[: n * hop].reshape(n, hop) ** 2).mean(1)) + 1e-6)
    return [_trim(s, db) for s in segs]


def _add_cuda_dlls():
    # pip의 nvidia-cublas/cudnn 휠은 DLL을 site-packages/nvidia/*/bin 에 둔다
    for base in sys.path:
        for bin_dir in Path(base).glob("nvidia/*/bin"):
            os.add_dll_directory(str(bin_dir))
            os.environ["PATH"] = str(bin_dir) + os.pathsep + os.environ["PATH"]


def _devices():
    import ctranslate2
    if ctranslate2.get_cuda_device_count() > 0:
        _add_cuda_dlls()
        yield "cuda", "int8"  # Pascal(GTX 10xx)은 fp16이 느리다
    yield "cpu", "int8"


def transcribe(samples: np.ndarray, quality="보통", language="ko", progress=None, download_progress=None):
    """returns (segments, 감지된 언어). progress(0~1). 모델이 없으면 받으면서 download_progress(0~1)."""
    from faster_whisper import WhisperModel

    model_path = whisper_model(quality, download_progress)  # 다운로드 실패는 그 메시지 그대로 올린다
    duration = len(samples) / SAMPLE_RATE
    last_error = None
    for device, compute in _devices():
        try:
            model = WhisperModel(model_path, device=device, compute_type=compute)
            segs, info = model.transcribe(samples, language=None if language == "auto" else language,
                                          word_timestamps=True, vad_filter=True, vad_parameters=VAD)
            out = []
            for s in segs:  # 생성기라서 CUDA 오류는 여기서 터진다
                out += split_gaps({"start": s.start, "end": s.end, "text": s.text.strip(),
                                   "words": [(w.start, w.end, w.word) for w in (s.words or [])]})
                if progress:
                    progress(min(s.end / duration, 1.0))
            return trim_to_voice(out, samples), info.language
        except Exception as e:  # GPU 실패 → CPU로 재시도
            last_error = e
    raise RuntimeError("음성 인식에 실패했어요. 다시 시도해 주세요.") from last_error


if __name__ == "__main__":
    seg = {"start": 65.0, "end": 103.5, "text": "x", "words": [(65.6, 65.9, " 일이"), (99.9, 100.8, " 생겨도"), (101.0, 101.5, " 놀라서")]}
    (a,) = split_gaps(seg)
    assert (a["start"], a["end"], a["text"]) == (99.9, 101.5, "일이 생겨도 놀라서"), a
    a, b = split_gaps({"start": 0, "end": 30, "text": "x", "words": [(0, 1, " 그만"), (1, 2, " 해"), (20, 21, " 너")]})
    assert (a["text"], b["text"], b["start"]) == ("그만 해", "너", 20), (a, b)
    one = split_gaps({"start": 37.8, "end": 42, "text": "x", "words": [(37.87, 38.35, " 운"), (40.28, 40.42, " 좋게"), (40.42, 41.0, " 제일")]})
    assert len(one) == 1 and (one[0]["start"], one[0]["text"]) == (40.28, "운 좋게 제일"), one
    assert split_gaps({"start": 1, "end": 2, "text": "t", "words": []})[0]["text"] == "t"
    # 데스노트 실제 인식: 키라(キラ)의 キ 를 앞말 끝에 찍었다 → 뒷말로
    kira = [(19.8, 20.28, "これは"), (20.28, 20.6, "ですね、"), (20.86, 21.22, "キ"), (24.72, 24.9, "ラ"), (24.9, 25.16, "だから")]
    a, b = split_gaps({"start": 19.8, "end": 25.16, "text": "x", "words": kira})
    assert (a["text"], a["end"], b["text"], b["start"]) == ("これはですね、", 20.6, "キラだから", 24.72), (a, b)
    # 쉼표 없이 끝난 말은 그대로 나눈다 (진짜 말 끝일 수 있다)
    a, b = split_gaps({"start": 0, "end": 9, "text": "x", "words": [(0, 1, " 그만"), (1, 2, " 해"), (8, 9, " 너")]})
    assert (a["text"], b["text"]) == ("그만 해", "너"), (a, b)
    # 박스 다듬기: 0~1초 조용, 1~2초 목소리, 2~3초 조용. 첫 단어가 0.2초부터, 끝 단어가 2.9초까지 늘어나 있다
    db = np.full(300, -60.0)
    db[100:200] = -10
    db[95:100] = -50  # 확 커지기 전 0.05초 동안 커지기 시작한다
    db[88:92] = -52  # 그 앞에 0.03초 끊겼다가 여린 첫소리 → 시작은 0.88초 기준
    w = [(0.2, 1.4, "게임을"), (1.5, 2.9, "죽습니다")]
    t = _trim({"start": 0.2, "end": 2.9, "text": "x", "words": w}, db)
    assert (t["start"], t["end"], t["words"][0][0], t["words"][-1][1]) == (0.78, 2.15, 0.78, 2.15), t
    assert _trim({"start": 0.2, "end": 2.9, "text": "x", "words": w}, np.full(300, -60.0))["start"] == 0.2  # 소리를 못 찾으면 그대로
    bgm = np.full(300, -60.0)
    bgm[0:100] = -55  # 음악이 바닥보다 조금 높게 계속 깔리고, 1초부터 목소리 → 음악을 따라 되짚지 않는다
    bgm[100:200] = -10
    assert _trim({"start": 0.2, "end": 2.9, "text": "x", "words": w}, bgm)["start"] == 0.9
    lone = np.full(300, -60.0)
    lone[200:280] = -10  # 목소리는 2초부터인데 첫 글자만 0.2초에 따로 찍혔다
    t = _trim({"start": 0.2, "end": 2.9, "text": "x", "words": [(0.2, 0.5, "し"), (2.0, 2.4, "なく"), (2.4, 2.9, "て")]}, lone)
    assert (t["start"], t["words"][0]) == (1.9, (2.0, 2.0, "し")), t
    music = db.copy()
    music[0:100] = -10  # 줄 시작부터 음악이 크다 → 앞은 못 줄인다
    assert _trim({"start": 0.2, "end": 2.9, "text": "x", "words": w}, music)["start"] == 0.2
    print("transcribe ok")
