# 설치기를 만든다: dist\Retake\ (Retake.exe 실행기, uv.exe, app\, pyproject.toml, uv.lock, ffmpeg.exe, manifest.sha256)
# → Inno Setup 으로 dist\Retake-Setup-<버전>.exe + dist\SHA256SUMS.txt (둘 다 공개 저장소 Releases 에 올린다)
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

# 무결성 목록: 설치되는 파일마다 SHA-256 (실행기가 시작할 때 맞춰 본다)
$base = (Resolve-Path $out).Path.TrimEnd("\") + "\"
$lines = Get-ChildItem $out -Recurse -File | Sort-Object FullName | ForEach-Object {
    "{0}  {1}" -f (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower(), $_.FullName.Substring($base.Length)
}
[IO.File]::WriteAllLines((Join-Path $out "manifest.sha256"), [string[]]$lines, (New-Object Text.UTF8Encoding $false))

# 설치기 (버전은 pyproject.toml)
$ver = [regex]::Match((Get-Content (Join-Path $root "pyproject.toml") -Raw), '(?m)^version\s*=\s*"([^"]+)"').Groups[1].Value
$iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw "Inno Setup 6 (ISCC.exe)을 찾지 못했어요. winget install JRSoftware.InnoSetup" }
& $iscc /Q "/DRVer=$ver" (Join-Path $PSScriptRoot "Retake.iss")
if ($LASTEXITCODE -ne 0) { throw "설치기 빌드 실패" }
$setup = Join-Path $root "dist\Retake-Setup-$ver.exe"
# 실행기가 업데이트를 받을 때 이 해시와 맞춰 본다
$sum = "{0}  {1}" -f (Get-FileHash $setup -Algorithm SHA256).Hash.ToLower(), (Split-Path $setup -Leaf)
[IO.File]::WriteAllText((Join-Path $root "dist\SHA256SUMS.txt"), $sum + "`n", (New-Object Text.UTF8Encoding $false))
"완료: $setup ({0:N0} MB) · dist\SHA256SUMS.txt" -f ((Get-Item $setup).Length / 1MB)
