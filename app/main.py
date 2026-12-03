"""진입점 (Retake.bat이 콘솔 없이 실행). 개발용 명령줄은 python -m app.cli 를 쓴다."""
import sys

from app.core.models import app_dir

if __name__ == "__main__":
    if sys.stdout is None:  # pythonw: 콘솔이 없으니 오류를 파일에 남긴다
        sys.stdout = sys.stderr = open(app_dir() / "log.txt", "a", encoding="utf-8", buffering=1)
    else:
        sys.stdout.reconfigure(encoding="utf-8")
    # 작업 표시줄이 이 창을 '파이썬'으로 묶지 않고 Retake 아이콘으로 따로 보여 주게 한다
    import ctypes
    ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("Retake.App")
    from app.ui import window
    window.run(sys.argv[1:])
