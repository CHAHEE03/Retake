"""faster-whisper 음성 인식. GPU(CUDA)가 되면 쓰고, 안 되면 CPU int8로 다시 한다."""
import os
import sys
from pathlib import Path

import numpy as np

from .audio import SAMPLE_RATE
from .models import whisper_model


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
                                          word_timestamps=True, vad_filter=True)
            out = []
            for s in segs:  # 생성기라서 CUDA 오류는 여기서 터진다
                out.append({"start": s.start, "end": s.end, "text": s.text.strip(),
                            "words": [(w.start, w.end, w.word) for w in (s.words or [])]})
                if progress:
                    progress(min(s.end / duration, 1.0))
            return out, info.language
        except Exception as e:  # GPU 실패 → CPU로 재시도
            last_error = e
    raise RuntimeError("음성 인식에 실패했어요. 다시 시도해 주세요.") from last_error
