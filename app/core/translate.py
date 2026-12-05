"""대사 번역 (원문 → 한국어). NLLB-200 (CTranslate2) 을 내 PC에서 돌린다. 모델은 처음 쓸 때 받는다 (models.nllb_model)."""
import re
from pathlib import Path

from .models import nllb_model

# whisper 언어 코드 → NLLB 언어 코드 (자주 쓰는 것만)
LANGS = {"ja": "jpn_Jpan", "en": "eng_Latn", "zh": "zho_Hans", "es": "spa_Latn", "fr": "fra_Latn", "de": "deu_Latn",
         "ru": "rus_Cyrl", "it": "ita_Latn", "pt": "por_Latn", "vi": "vie_Latn", "th": "tha_Thai", "id": "ind_Latn"}
TARGET = "kor_Hang"
BATCH = 16  # 한 번에 번역하는 줄 수 (진행률을 이만큼씩 올린다)

_cache = {}  # 모델은 한 번만 읽는다 (1.4GB라 매번 읽으면 느리다)


def _prep(text):
    """호흡 표시(/)는 번역에 방해만 돼서 띄어쓰기로"""
    return re.sub(r"\s*/\s*", " ", text).strip()


def _load(download_progress=None):
    if "m" not in _cache:
        import ctranslate2
        from tokenizers import Tokenizer
        from .transcribe import _devices
        path = nllb_model(download_progress)
        last = None
        for device, compute in _devices():  # GPU 되면 GPU, 안 되면 CPU
            try:
                _cache["m"] = (ctranslate2.Translator(path, device=device, compute_type=compute),
                               Tokenizer.from_file(str(Path(path) / "tokenizer.json")))
                break
            except Exception as e:  # GPU 라이브러리가 모자라면 CPU로
                last = e
        else:
            raise RuntimeError("번역 모델을 열지 못했어요.") from last
    return _cache["m"]


def _sentences(text):
    """문장 끝(。！？!?.)마다 나눈다. NLLB 는 한 줄에 문장이 여럿이면 뒷문장을 빼먹었다
    ("Hello. How are you?" → "안녕하세요", "待って！行かないで。お願い。" → 느낌표가 사라짐)"""
    return [p for p in re.split(r"(?<=[。！？!?.…])\s*", _prep(text)) if p.strip()]


def translate(texts, lang, progress=None, download_progress=None):
    """texts: 원문 대사들, lang: whisper 언어 코드 (ja, en …). returns 한국어 번역 (같은 순서·개수)"""
    src = LANGS.get(lang)
    if not src:
        raise RuntimeError(f"이 언어({lang})는 아직 번역할 수 없어요.")
    model, tok = _load(download_progress)
    owner, flat = [], []  # 문장 → 몇 번째 대사인지
    for i, t in enumerate(texts):
        for s in _sentences(t):
            owner.append(i)
            flat.append(s)
    done = []
    for k in range(0, len(flat), BATCH):
        part = flat[k:k + BATCH]
        sources = [[src, *tok.encode(t, add_special_tokens=False).tokens, "</s>"] for t in part]
        res = model.translate_batch(sources, target_prefix=[[TARGET]] * len(part), beam_size=4, max_batch_size=BATCH)
        for r in res:
            ids = [tok.token_to_id(x) for x in r.hypotheses[0][1:]]  # 맨 앞은 언어 표시
            done.append(tok.decode([i for i in ids if i is not None], skip_special_tokens=True).strip())
        if progress:
            progress(min(k + BATCH, len(flat)) / len(flat))
    out = [[] for _ in texts]
    for i, s in zip(owner, done):
        out[i].append(s)
    return [" ".join(x) for x in out]


if __name__ == "__main__":
    from .models import nllb_local
    assert _prep("그래서 / 갔어") == "그래서 갔어" and _prep(" a/b ") == "a b"
    assert _sentences("待って！行かないで。お願い") == ["待って！", "行かないで。", "お願い"], _sentences("待って！行かないで。お願い")
    assert _sentences("Hi. How / are you?") == ["Hi.", "How are you?"] and _sentences("  ") == []
    try:
        translate(["x"], "xx")
        raise AssertionError("모르는 언어는 오류여야 한다")
    except RuntimeError:
        pass
    if nllb_local():  # 모델을 받아 둔 PC에서만 실제 번역까지
        ko = translate(["Hello. / How are you?", "", "ありがとう。"], "en")[:2] + translate(["ありがとう。"], "ja")
        print(ko)
        assert len(ko) == 3 and ko[1] == "" and all(re.search("[가-힣]", x) for x in (ko[0], ko[2])), ko
    print("translate ok")
