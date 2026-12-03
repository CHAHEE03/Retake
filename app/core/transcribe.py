"""faster-whisper 음성 인식. GPU(CUDA)가 되면 쓰고, 안 되면 CPU int8로 다시 한다."""
import os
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
            out.append(cur)
            cur = []
        cur.append(w)
    out.append(cur)
    return [{"start": ws[0][0], "end": ws[-1][1], "text": "".join(w[2] for w in ws).strip(), "words": ws} for ws in out]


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
            return out, info.language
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
    print("transcribe ok")
