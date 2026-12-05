# 배포용 폴더와 zip을 만든다: dist\Retake\ (Retake.exe 실행기, uv.exe, app\, pyproject.toml, uv.lock, ffmpeg.exe)
# 실행: powershell -ExecutionPolicy Bypass -File build\make_dist.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$out = Join-Path $root "dist\Retake"

uv lock --check --project $root  # pyproject와 uv.lock이 어긋나면 여기서 멈춘다

if (Test-Path $out) {
    # dist 안의 프로그램이 실행 중이면 지우다 말고 폴더가 반쯤 사라진다. 먼저 확인하고 멈춘다
    foreach ($exe in Get-ChildItem $out -Filter "*.exe") {
        try { [IO.File]::Open($exe.FullName, "Open", "ReadWrite", "None").Close() }
        catch { throw "dist\Retake 의 $($exe.Name) 이(가) 실행 중이에요. 그 창을 닫고 다시 실행해 주세요." }
    }
    Remove-Item $out -Recurse -Force
}
New-Item -ItemType Directory $out | Out-Null
Copy-Item (Join-Path $root "app") $out -Recurse -Exclude "__pycache__"
Get-ChildItem $out -Recurse -Directory -Filter "__pycache__" | Remove-Item -Recurse -Force
foreach ($f in "pyproject.toml", "uv.lock", "LICENSE") { Copy-Item (Join-Path $root $f) $out }
Copy-Item (Join-Path $PSScriptRoot "처음 읽어 주세요.txt") $out  # 받은 사람용 첫 실행 안내 (README 는 zip 에 안 들어감)
& (Join-Path $PSScriptRoot "make_launcher.ps1") -Out $out  # Retake.bat 대신 실행기 (진행 창 · 콘솔 없음)

# shortcut: 개발 PC에 깔린 uv.exe와 ffmpeg.exe를 그대로 복사한다. 버전을 고정하려면 릴리스 zip을 받도록 바꾼다
$uv = (Get-Command uv).Source
Copy-Item $uv $out
Copy-Item (Join-Path (Split-Path $uv) "uvw.exe") $out  # 콘솔 창 없이 실행용
New-Item -ItemType Directory (Join-Path $out "app\resources") -Force | Out-Null
$ff = (Get-Command ffmpeg).Source
Copy-Item $ff (Join-Path $out "app\resources\ffmpeg.exe")
# ffmpeg는 GPLv3 빌드라 라이선스 전문을 같이 넣는다 (정보 화면에서 보인다)
$ffLicense = Join-Path (Split-Path (Split-Path $ff)) "LICENSE"
if (-not (Test-Path $ffLicense)) { throw "ffmpeg 라이선스 파일(LICENSE)을 찾지 못했어요: $ffLicense" }
Copy-Item $ffLicense (Join-Path $out "app\resources\ffmpeg-LICENSE.txt")

$zip = Join-Path $root "dist\Retake.zip"
if (Test-Path $zip) { Remove-Item $zip }
Compress-Archive $out $zip
"완료: $zip ({0:N0} MB)" -f ((Get-Item $zip).Length / 1MB)
