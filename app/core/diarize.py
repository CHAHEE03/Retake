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
# 애매한 줄("?" 표시): 자기 화자(자기 줄은 빼고)와 닮은 정도 - 가장 닮은 다른 화자와 닮은 정도 < UNSURE.
# 오징어게임3: 47줄 중 16줄 표시, 그중 12줄이 실제로 틀린 줄 (틀린 16줄 중 12줄을 잡음). TTS는 87줄 중 10줄 표시
UNSURE = 0.1


def embed(samples: np.ndarray, segments, progress=None, download_progress=None):
    """줄마다 정규화한 목소리 특징 (줄 수 × 차원)"""
    import sherpa_onnx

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
    return np.array(feats)


def diarize(samples: np.ndarray, segments, num_speakers=0, progress=None, download_progress=None):
    """segments: transcribe 결과. returns (줄마다 화자 번호, 줄마다 애매한지). num_speakers<=0 이면 자동."""
    import sherpa_onnx

    if not segments:
        return [], []
    feats = embed(samples, segments, progress, download_progress)
    if num_speakers > 0:  # 사람 수를 정해 주면 그대로 (시험에서 가장 정확)
        n = min(num_speakers, len(segments))
        labels = [int(x) for x in sherpa_onnx.FastClustering(sherpa_onnx.FastClusteringConfig(num_clusters=n))(feats)]
    else:
        labels = auto_cluster(feats, [s["end"] - s["start"] for s in segments])
    return labels, unsure(feats, labels)


def unsure(feats, labels):
    """줄마다 화자가 애매한지. 그 화자의 줄이 그 줄 하나뿐이어도 애매하다"""
    lab = np.array(labels)
    ids = sorted(set(labels))
    if len(ids) < 2:
        return [False] * len(labels)
    cent = {i: feats[lab == i].sum(0) for i in ids}
    out = []
    for k, f in enumerate(feats):
        own = cent[lab[k]] - f  # 자기 줄을 뺀 나머지의 중심
        own_sim = float(own @ f / np.linalg.norm(own)) if np.linalg.norm(own) > 1e-6 else -1.0
        other = max(float(cent[i] @ f / np.linalg.norm(cent[i])) for i in ids if i != lab[k])
        out.append(own_sim - other < UNSURE)
    return out


def suggest(feats, speakers, ratio=0.3):
    """대사가 가장 많은 화자의 ratio 이하(적어도 2줄 이하)인 화자(단역)마다 목소리 중심이 가장 비슷한 주연(그보다 많은 화자).
    returns [{"id", "to", "sim"}] 비슷한 순. 자동으로 합치지 않고 들어 보고 고르는 후보로만 쓴다:
    시험(오징어게임3 + TTS 6장면)에서 가장 비슷한 주연에 합쳐서 맞은 건 단역 7명 중 2명뿐이었다"""
    spk = np.array(speakers)
    ids = list(dict.fromkeys(speakers))
    cnt = {i: int((spk == i).sum()) for i in ids}
    cen = {}
    for i in ids:
        c = feats[spk == i].mean(0)
        cen[i] = c / (np.linalg.norm(c) or 1)
    minor = max(2, max(cnt.values()) * ratio)
    major = [i for i in ids if cnt[i] > minor]
    out = []
    for i in ids:
        if cnt[i] <= minor and major:
            to = max(major, key=lambda m: float(cen[i] @ cen[m]))
            out.append({"id": i, "to": to, "sim": round(float(cen[i] @ cen[to]), 3)})
    return sorted(out, key=lambda r: -r["sim"])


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
    # 뚜렷한 줄은 애매하지 않고, 화자에 줄이 하나뿐이거나 다른 사람 목소리에 더 가까운 줄은 애매하다
    flags = unsure(np.array([voice(w, 0.3) for w in who] + [voice(1, 0.3)]), who + [0])
    assert not any(flags[:10]) and flags[10], flags
    assert unsure(feats, [0] * len(feats)) == [False] * len(feats)
    # 단역 후보: 1번 목소리 한 줄짜리 화자 "x" 는 주연 "B"(1번 목소리) 쪽으로
    sp = ["A"] * 3 + ["B"] * 3 + ["x"]
    fs = np.array([voice(0, 0.3)] * 3 + [voice(1, 0.3)] * 3 + [voice(1, 0.3)])
    r = suggest(fs, sp)
    assert [(x["id"], x["to"]) for x in r] == [("x", "B")] and r[0]["sim"] > 0.5, r
    assert suggest(fs[:1], ["A"]) == []
    # 가장 많은 화자(10줄)의 30% = 3줄 이하면 단역
    assert [x["id"] for x in suggest(np.array([voice(0, 0.3)] * 10 + [voice(1, 0.3)] * 3), ["A"] * 10 + ["y"] * 3)] == ["y"]
    print("diarize ok")
