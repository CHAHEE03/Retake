@echo off
chcp 65001 >nul
rem 더블클릭하면 실행. 영상 파일을 이 파일 위에 끌어다 놓으면 그 파일로 시작한다.
rem 처음 실행 때 uv가 파이썬과 필요한 패키지를 %LOCALAPPDATA%\Retake 에 받는다.
setlocal
cd /d "%~dp0"

set "DATA=%LOCALAPPDATA%\Retake"
rem 시작이 어디서 멈추는지 보려고 단계마다 시각을 남긴다 (프로그램 log.txt 와 같은 파일)
set "LOG=%APPDATA%\Retake\log.txt"
if not exist "%APPDATA%\Retake" mkdir "%APPDATA%\Retake"
>>"%LOG%" echo %date% %time% bat 시작
set "UV_PYTHON_INSTALL_DIR=%DATA%\python"
set "UV_CACHE_DIR=%DATA%\cache"
set "UV_PROJECT_ENVIRONMENT=%DATA%\venv"
rem 사용자 PC에 깔린 다른 파이썬은 쓰지 않는다 (버전 문제 방지)
set "UV_PYTHON_PREFERENCE=only-managed"
set "HF_HUB_DISABLE_SYMLINKS_WARNING=1"
rem 모델 내려받을 때 나오는 영어 경고를 사용자에게 보이지 않게
set "HF_HUB_VERBOSITY=error"

rem NVIDIA 드라이버 528 이상이면 GPU용 패키지도 설치 (CUDA 12 최소 드라이버)
set "EXTRA="
set "DRV="
for /f "tokens=1 delims=." %%v in ('nvidia-smi --query-gpu^=driver_version --format^=csv^,noheader 2^>nul') do set "DRV=%%v"
if defined DRV if %DRV% GEQ 528 set "EXTRA=--extra gpu"
if defined DRV if not defined EXTRA echo 그래픽 드라이버를 업데이트하면 변환이 더 빨라져요. 지금은 CPU로 실행할게요.

rem 배포 폴더에는 uv.exe가 옆에 있다. 개발 폴더에서 실행하면 PC에 설치된 uv를 쓴다
set "UVDIR=%~dp0"
if not exist "%UVDIR%uv.exe" for /f "delims=" %%u in ('where uv.exe 2^>nul') do if not defined UVFOUND set "UVFOUND=%%~dpu"
if not exist "%UVDIR%uv.exe" set "UVDIR=%UVFOUND%"
if not exist "%UVDIR%uv.exe" (
    echo 실행에 필요한 uv.exe가 없어요. 배포용 zip을 다시 받아서 압축을 풀어 주세요.
    pause
    exit /b 1
)

if not exist "%UV_PROJECT_ENVIRONMENT%" echo 처음 실행이라 필요한 파일을 받고 있어요. 몇 분 걸릴 수 있어요...
>>"%LOG%" echo %date% %time% uv sync 시작 %EXTRA%
"%UVDIR%uv.exe" sync --frozen --quiet %EXTRA%
if errorlevel 1 (
    >>"%LOG%" echo %date% %time% uv sync 실패
    echo.
    echo 필요한 파일을 받지 못했어요. 인터넷 연결을 확인하고 다시 실행해 주세요.
    pause
    exit /b 1
)
>>"%LOG%" echo %date% %time% uv sync 끝

rem 바탕화면과 시작 메뉴에 Retake 아이콘 바로가기를 만든다 (처음 실행 때, 또는 폴더를 옮긴 뒤 한 번)
set "MARK=%DATA%\shortcut.txt"
set "OLD="
if exist "%MARK%" set /p OLD=<"%MARK%"
if /i not "%OLD%"=="%~f0" (
    powershell -NoProfile -Command "$w=New-Object -ComObject WScript.Shell; foreach($d in [Environment]::GetFolderPath('Desktop'),[Environment]::GetFolderPath('Programs')){ $s=$w.CreateShortcut((Join-Path $d 'Retake.lnk')); $s.TargetPath='%~f0'; $s.WorkingDirectory='%~dp0'; $s.IconLocation='%~dp0app\resources\app.ico'; $s.WindowStyle=7; $s.Save() }" >nul 2>&1 && (echo %~f0)>"%MARK%"
)

>>"%LOG%" echo %date% %time% 프로그램 실행
rem uvw + pythonw: 검은 콘솔 창 없이 프로그램 창만 띄우고 이 창은 닫는다
start "" "%UVDIR%uvw.exe" run --frozen --no-sync pythonw -m app.main %*
