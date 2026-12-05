"""진입점 (Retake.exe 실행기 · 개발 때 Retake.bat 이 콘솔 없이 실행). 개발용 명령줄은 python -m app.cli 를 쓴다."""
import sys

from app.core.models import app_dir

if __name__ == "__main__":
    import ctypes
    import os
    import time
    # 창 프로그램 전용 진입점이라 출력은 늘 파일로 (바로가기 · 다시 띄우기 등 실행 방식마다 콘솔 유무가 달라서 가리지 않는다)
    log = app_dir() / "log.txt"
    if log.exists() and log.stat().st_size > 1_000_000:  # 매번 실행마다 쌓이니 1MB 넘으면 새로
        log.unlink()
    sys.stdout = sys.stderr = open(log, "a", encoding="utf-8", buffering=1)
    print(time.strftime("%Y-%m-%d %H:%M:%S") + f".{int(time.time() * 1000) % 1000:03d}", "파이썬 시작", os.getpid(), flush=True)
    # 작업 표시줄이 이 창을 '파이썬'으로 묶지 않고 Retake 아이콘으로 따로 보여 주게 한다
    ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("Retake.App")
    from app.ui import window
    window.run(sys.argv[1:])
