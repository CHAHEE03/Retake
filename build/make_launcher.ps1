# 실행기 Retake.exe 를 빌드한다 (build\Retake.cs → 윈도우에 들어 있는 .NET Framework 4 csc, 따로 설치할 것 없음)
# 실행: powershell -ExecutionPolicy Bypass -File build\make_launcher.ps1 [-Out 폴더]   (기본: 저장소 맨 위, 개발 때 바로 실행해 보기용)
param([string]$Out = (Split-Path $PSScriptRoot -Parent))
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$csc = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) { throw "csc.exe 를 찾지 못했어요: $csc" }
$exe = Join-Path $Out "Retake.exe"
& $csc /nologo /target:winexe /optimize+ /codepage:65001 `
    "/win32icon:$(Join-Path $root 'app\resources\app.ico')" "/out:$exe" `
    /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll (Join-Path $PSScriptRoot "Retake.cs")
if ($LASTEXITCODE -ne 0) { throw "실행기 빌드 실패" }
"실행기: $exe"
