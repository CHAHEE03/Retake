; Retake 설치기 (Inno Setup 6). build\make_dist.ps1 이 dist\Retake 를 만든 뒤 ISCC 로 빌드한다:
;   ISCC /DRVer=0.1.2 build\Retake.iss  →  dist\Retake-Setup-0.1.2.exe
; 관리자 권한 없이 사용자 폴더(%LOCALAPPDATA%\Programs\Retake)에 설치, 제어판 '앱 및 기능'에 등록된다.
; 업데이트는 실행기(Retake.exe)가 새 설치기를 받아 /SILENT 로 돌린다 (같은 AppId 라 덮어 설치).
#ifndef RVer
  #define RVer "0.0.0"
#endif

[Setup]
AppId={{6F1C2B7A-4E3D-4B8F-9A51-2C7E0D9B3A64}
AppName=Retake
AppVersion={#RVer}
AppVerName=Retake {#RVer}
AppPublisher=CHAHEE03
AppPublisherURL=https://github.com/CHAHEE03/Retake-release
AppUpdatesURL=https://github.com/CHAHEE03/Retake-release/releases
DefaultDirName={localappdata}\Programs\Retake
DisableProgramGroupPage=yes
DisableDirPage=auto
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
LicenseFile=..\LICENSE
SetupIconFile=..\app\resources\app.ico
UninstallDisplayIcon={app}\Retake.exe
UninstallDisplayName=Retake
OutputDir=..\dist
OutputBaseFilename=Retake-Setup-{#RVer}
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
; 6.7+ 기본값 yes 면 lowest 설치에서 이 제한이 [Run] 의 Retake 까지 물려져 uv 가 파이썬 정션을 못 따라간다 (os error 448)
RedirectionGuard=no
; 프로그램(파이썬)이 실행 중이면 닫아 달라고 한다 (window.py _already_running 의 Local\Retake-single-instance)
; 개발 PC 시험용 (/DNoMutex): 열어 둔 Retake 를 닫지 않고 설치 시험
#ifndef NoMutex
AppMutex=Retake-single-instance
#endif

[Languages]
Name: "ko"; MessagesFile: "compiler:Languages\Korean.isl"

[Tasks]
Name: "desktopicon"; Description: "바탕화면에 바로가기 만들기"

[InstallDelete]
; 업데이트 때 예전 버전에만 있던 파일이 남지 않게 (무결성 목록과 맞게) 프로그램 폴더를 비우고 새로 넣는다
Type: filesandordirs; Name: "{app}\app"

[Files]
Source: "..\dist\Retake\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\Retake"; Filename: "{app}\Retake.exe"
Name: "{autodesktop}\Retake"; Filename: "{app}\Retake.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\Retake.exe"; Description: "Retake 실행"; Flags: nowait postinstall

[UninstallDelete]
; 실행 중에 파이썬이 만든 캐시 (__pycache__)
Type: filesandordirs; Name: "{app}\app"

[Code]
// 지우기: 받아 둔 실행 환경·모델·설정까지 지울지 묻는다. 만든 대본(문서\Retake)은 건드리지 않는다
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if (CurUninstallStep = usPostUninstall) and not UninstallSilent then
    if MsgBox('받아 둔 실행 환경 · 음성 인식 모델 · 설정도 지울까요? (약 10GB)' + #13#10 +
              '다시 설치하면 처음부터 다시 받아요.' + #13#10#13#10 +
              '만든 대본(문서\Retake)은 지우지 않아요.', mbConfirmation, MB_YESNO) = IDYES then
    begin
      DelTree(ExpandConstant('{localappdata}\Retake'), True, True, True);
      DelTree(ExpandConstant('{userappdata}\Retake'), True, True, True);
    end;
end;
