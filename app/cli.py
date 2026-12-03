"""개발용 CLI: python -m app.cli 영상.mp4 [--speakers 2] [--quality 보통] [--lang ko|auto]
같은 폴더에 영상이름.json / .srt / .txt 를 만든다."""
import argparse
import sys
from pathlib import Path

from app.core import export, pipeline
from app.core.models import WHISPER_MODELS


def main():
    p = argparse.ArgumentParser()
    p.add_argument("media", nargs="+")
    p.add_argument("--speakers", type=int, default=0, help="0 = 자동")
    p.add_argument("--quality", choices=list(WHISPER_MODELS), default="보통")
    p.add_argument("--lang", default="ko", help="ko, en, ... 또는 auto")
    a = p.parse_args()

    failed = 0
    for media in a.media:  # 여러 개면 순서대로 (대기열)
        print(f"\n== {media}")
        try:
            proj = pipeline.run(media, a.speakers, a.quality, a.lang,
                                lambda stage, f: print(f"\r{stage} {f:4.0%}", end="", flush=True))
        except RuntimeError as e:
            print(f"\n실패: {e}")
            failed += 1
            continue
        base = Path(media).with_suffix("")
        export.save_json(proj, f"{base}.json")
        export.write_text(export.to_srt(proj), f"{base}.srt")
        export.write_text(export.to_txt(proj), f"{base}.txt")
        print(f"\n완료: {len(proj['segments'])}줄, 화자 {len(proj['speakers'])}명 → {base}.json/.srt/.txt")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
