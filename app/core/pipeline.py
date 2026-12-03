"""영상 1개 → 프로젝트 dict. UI(QThread)와 CLI가 같이 쓴다."""
from pathlib import Path

from .audio import load_audio
from .diarize import diarize
from .merge import merge
from .script import add_scenes
from .transcribe import transcribe
from .voice import guess_genders


def run(media_path, num_speakers=0, quality="보통", language="ko", progress=None):
    """progress(단계 문구, 0~1)."""
    report = progress or (lambda stage, frac: None)
    report("오디오 읽는 중", 0)
    samples = load_audio(media_path)
    report("대사 인식 중", 0)
    segments, lang = transcribe(samples, quality, language, lambda f: report("대사 인식 중", f),
                                lambda f: report("음성 인식 모델 받는 중 (처음 한 번만)", f))
    report("화자 구분 중", 0)
    labels, unsure = diarize(samples, segments, num_speakers, lambda f: report("화자 구분 중", f),
                             lambda f: report("화자 구분 모델 받는 중 (처음 한 번만)", f))
    segs = merge(segments, labels)
    for s, u in zip(segs, unsure):
        if u:
            s["unsure"] = True  # 화면에 "?" (사용자가 화자를 고르면 지운다)
    ids = sorted({s["speaker"] for s in segs}, key=lambda k: int(k.split("_")[1]))
    genders = guess_genders(samples, segs)
    return {
        "version": 1,
        "media_path": Path(media_path).resolve().as_posix(),
        "language": lang,
        "title": Path(media_path).stem,
        "speakers": {k: f"화자{n}" for n, k in enumerate(ids, 1)},
        # 배역 정보: 성별(목소리로 짐작), 소개, 맡을 사람(배역 나누기 코드)
        "cast": {k: {"gender": genders.get(k, "")} for k in ids},
        "segments": add_scenes(segs),
    }
