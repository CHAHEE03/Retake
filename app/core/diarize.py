"""sherpa-onnx 화자 구분: 인식된 대사 줄마다 목소리 특징을 뽑고 비슷한 줄끼리 묶는다.
sherpa의 OfflineSpeakerDiarization은 같은 창 안의 두 목소리를 한 사람으로 묶는 경우가 있어서
대사 줄 단위로 직접 묶는다. 한 줄 안에서 화자가 바뀌면 그 줄 전체가 한 화자로 간다."""
import numpy as np

from .audio import SAMPLE_RATE
from .models import embedding_model

MIN_WINDOW = 1.0  # 너무 짧은 줄은 목소리 특징이 불안정해서 앞뒤로 넓혀 읽는다


def diarize(samples: np.ndarray, segments, num_speakers=0, progress=None, download_progress=None):
    """segments: transcribe 결과. returns 줄마다 화자 번호 리스트. num_speakers<=0 이면 자동."""
    import sherpa_onnx

    if not segments:
        return []
    config = sherpa_onnx.SpeakerEmbeddingExtractorConfig(model=embedding_model(download_progress))
    if not config.validate():
        raise RuntimeError("화자 구분 모델 파일이 손상됐어요. 프로그램 폴더의 models를 지우고 다시 실행해 주세요.")
    extractor = sherpa_onnx.SpeakerEmbeddingExtractor(config)

    feats = []
    for i, s in enumerate(segments):
        start, end = s["start"], s["end"]
        if end - start < MIN_WINDOW:
            mid = (start + end) / 2
            start, end = max(0.0, mid - MIN_WINDOW / 2), mid + MIN_WINDOW / 2
        stream = extractor.create_stream()
        stream.accept_waveform(SAMPLE_RATE, samples[int(start * SAMPLE_RATE):int(end * SAMPLE_RATE)])
        stream.input_finished()
        v = np.array(extractor.compute(stream), dtype=np.float32)
        feats.append(v / (np.linalg.norm(v) or 1))
        if progress:
            progress((i + 1) / len(segments))

    n = min(num_speakers, len(segments)) if num_speakers > 0 else -1
    clustering = sherpa_onnx.FastClustering(sherpa_onnx.FastClusteringConfig(num_clusters=n, threshold=0.5))
    return list(clustering(np.array(feats)))
