"""sherpa-onnx 화자 구분: 인식된 대사 줄마다 목소리 특징을 뽑고 비슷한 줄끼리 묶는다.
sherpa의 OfflineSpeakerDiarization은 같은 창 안의 두 목소리를 한 사람으로 묶는 경우가 있어서
대사 줄 단위로 직접 묶는다. 한 줄 안에서 화자가 바뀌면 그 줄 전체가 한 화자로 간다."""
import numpy as np

from .audio import SAMPLE_RATE
from .models import embedding_model

MIN_WINDOW = 1.0  # 너무 짧은 줄은 목소리 특징이 불안정해서 앞뒤로 넓혀 읽는다
# 자동 화자 수: 긴 줄로만 먼저 묶고(기준 0.6), 비슷한 묶음끼리 합친 뒤(중심 유사도 0.55) 짧은 줄은 가까운 묶음에 붙인다.
# 기준 0.5 하나로 묶으면 같은 사람이 여러 화자로 쪼개졌다 (TTS 6장면 시험: 화자 수 맞음 0/6 → 5/6, 줄 정확도 70% → 97%)
LONG_LINE, CUT, MERGE = 1.5, 0.6, 0.55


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

    feats = np.array(feats)
    if num_speakers > 0:  # 사람 수를 정해 주면 그대로 (시험에서 가장 정확)
        n = min(num_speakers, len(segments))
        return [int(x) for x in sherpa_onnx.FastClustering(sherpa_onnx.FastClusteringConfig(num_clusters=n))(feats)]
    return auto_cluster(feats, [s["end"] - s["start"] for s in segments])


def _cluster(feats):
    import sherpa_onnx
    if len(feats) < 2:
        return np.zeros(len(feats), int)
    return np.array(sherpa_onnx.FastClustering(sherpa_onnx.FastClusteringConfig(num_clusters=-1, threshold=CUT))(feats))


def _merge_close(feats, lab):
    """묶음 중심끼리 코사인 유사도가 MERGE 넘으면 가장 비슷한 쌍부터 합친다"""
    lab = lab.copy()
    while len(ids := sorted(set(lab))) > 1:
        c = np.array([feats[lab == i].mean(0) for i in ids])
        c /= np.linalg.norm(c, axis=1, keepdims=True)
        sim = c @ c.T
        np.fill_diagonal(sim, -1)
        a, b = np.unravel_index(np.argmax(sim), sim.shape)
        if sim[a, b] < MERGE:
            break
        lab[lab == ids[b]] = ids[a]
    return lab


def auto_cluster(feats, durs):
    """feats: 줄마다 정규화한 목소리 특징, durs: 줄 길이(초). returns 줄마다 0부터 매긴 화자 번호"""
    long = np.array(durs) >= LONG_LINE
    if long.sum() < 2:  # 긴 줄이 거의 없으면 전부로 묶는다
        long[:] = True
    lab = np.full(len(feats), -1)
    lab[long] = _merge_close(feats[long], _cluster(feats[long]))
    ids = sorted(set(lab[long]))
    c = np.array([feats[lab == i].mean(0) for i in ids])
    for k in np.where(~long)[0]:
        lab[k] = ids[int(np.argmax(c @ feats[k]))]
    order = {}  # 처음 나온 순서대로 0, 1, 2…
    return [order.setdefault(int(x), len(order)) for x in lab]


if __name__ == "__main__":
    rng = np.random.default_rng(0)
    base = rng.normal(size=(2, 192))
    def voice(i, noise):
        v = base[i] + rng.normal(scale=noise, size=192)
        return v / np.linalg.norm(v)
    # 두 사람, 긴 줄은 또렷하고 짧은 줄은 흐릿하다
    who = [0, 1, 0, 1, 0, 1, 0, 1, 0, 1]
    durs = [3, 3, 0.5, 0.4, 3, 2, 0.6, 0.3, 2.5, 4]
    feats = np.array([voice(w, 0.6 if d >= LONG_LINE else 1.2) for w, d in zip(who, durs)])
    got = auto_cluster(feats, durs)
    assert got == who, got
    assert auto_cluster(feats[:1], durs[:1]) == [0]
    print("diarize ok")
