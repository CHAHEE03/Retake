# Retake

영상에서 **화자별 대본**을 자동으로 만들어, 성우 지망생이 따라 읽으며 연습할 수 있게 돕는 Windows 프로그램이에요.

- 영상이나 음성 파일을 넣으면 대사와 말한 사람을 나눠 `시간 | 화자 | 대사` 대본을 만들어요.
- 처음엔 **일반 모드**: 대사 글자와 화자 바로잡기에 집중 (시간은 시작만). 위쪽 오른쪽 **전문가 모드**를 켜면 타임라인 블록·끝 맞추기·화자 트랙·넣기(장면·감정·효과·음악·메모)·자막 영상까지 쓸 수 있어요
- **기능 둘러보기** (F1): 13장 움직이는 장면으로 기능 소개
- 대사를 누르면 그 장면부터 재생, 한 줄 반복, 멈추면 제자리로 돌아가기
- 파형 타임라인에서 대사 시간 맞추기, 고친 대사에 맞춰 다시 인식
- 일본어·영어 등 외국어 대본을 한국어로 번역 (원문은 따로 남아서 같이 볼 수 있어요)
- 배역 맞추기(대사를 듣고 누구인지 고르기), 배역 나누기 (예: 2남 1녀 `ㄱ ㄴ ㄷ`, 3남 1녀 `a) b) c) d)`)
- 목소리 빼기(MR): 내 배역 대사만 목소리를 빼고 들으며 연습
- 내보내기: 인쇄용(PDF), 워드(DOCX), 웹페이지 대본(HTML), 마크다운(MD), 자막 넣은 영상(MP4 · 편집용 MOV · 무손실 MKV), 자막(SRT), 텍스트(TXT)

## 받기 · 실행

1. [Releases](https://github.com/CHAHEE03/Retake-release/releases)에서 `Retake-Setup-<버전>.exe`를 받아 실행해요 (관리자 권한 필요 없음).
2. 설치가 끝나면 Retake가 켜져요. 처음 실행 때 필요한 파일(파이썬, 음성 인식 모델)을 받느라 몇 분 걸려요.
3. 영상을 창에 끌어다 놓으면 바로 시작돼요.

새 버전은 켤 때 알려 주고(하루 한 번 확인), 설정 › 정보에서 직접 확인할 수도 있어요. 지우기는 제어판 '앱 및 기능' 또는 설정 › 정보 › [Retake 지우기…].

설치기를 열 때 "Windows의 PC 보호" 창이 뜨면 [추가 정보] → [실행]을 눌러요 (서명이 없는 프로그램이라 떠요).

NVIDIA 그래픽카드(드라이버 528 이상)가 있으면 자동으로 GPU를 써서 더 빨라요.

## 개발

```powershell
uv sync
uv run python -m app.main
```

설치기 만들기 (Inno Setup 6.7 필요): `powershell -ExecutionPolicy Bypass -File build\make_dist.ps1` → `dist\Retake-Setup-<버전>.exe`
실행기(`Retake.exe`)만 만들기: `powershell -ExecutionPolicy Bypass -File build\make_launcher.ps1` (윈도우에 든 .NET Framework 4 로 빌드, 설치할 것 없음)
(PC에 `uv`와 `ffmpeg`가 설치돼 있어야 해요.)

## 오픈소스 · 면책

음성 인식은 [faster-whisper](https://github.com/SYSTRAN/faster-whisper), 화자 구분은 [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), 영상 처리는 [FFmpeg](https://ffmpeg.org)(GPLv3, 별도 프로그램으로 실행), 번역은 Meta의 [NLLB-200](https://huggingface.co/facebook/nllb-200-distilled-1.3B)(CC-BY-NC 4.0, **비상업 용도만**)을 써요. 전체 목록과 라이선스 전문은 프로그램의 **설정 › 정보**에 있어요.

Retake 는 무료로 개인 사용만 허락해요. 재배포·수정·판매는 허락 없이 안 돼요 ([LICENSE](LICENSE)).

이 프로그램은 있는 그대로 제공되며 어떤 보증도 하지 않아요. 불러온 영상과 만든 대본·자막의 저작권은 원래 권리자에게 있으니, 개인 연습 용도로 쓰고 공개·배포할 때는 권리자의 허락을 받으세요.
