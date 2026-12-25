> 이 문서는 [영문판](../../../README.md)을 옮긴 번역본이며, 내용이 다르면 영문판이 우선합니다.

<h1 align="center">
  <a href="https://endue.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="../../../brand/endue/endue-original-dark-color-lockup.svg">
      <img src="../../../brand/endue/endue-original-light-color-lockup.svg" alt="endue" width="300">
    </picture>
  </a>
</h1>

<div align="center">

**UI Less is Ultimate UI.**

Eris가 컴퓨터 전체를 움직이고, 부탁한 앱을 만들고, 여러분의 에이전트를 이끄는 오픈소스 데스크톱입니다. 모든 것이 하나의 캔버스 위에 있습니다.

[웹사이트](https://endue.ai) · [다운로드](#install) · [첫 5분](#your-first-five-minutes) ·
[앱 만들기](apps/authoring.md) · [로드맵](../../../docs/roadmap.md)

[![릴리스](https://img.shields.io/github/v/release/endue-ai/endue?label=release)](https://github.com/endue-ai/endue/releases/latest)
[![라이선스: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](../../../LICENSE)
![플랫폼: macOS](https://img.shields.io/badge/platform-macOS-lightgrey)

<a href="#install"><img src="../../../docs/media/readme/hero.gif" alt="Eris에게 한 줄을 입력하면 볼륨을 30%로 낮추고, 방해 금지 모드를 켜고, 10시 30분 Zoom 회의에 들어가고, 데스크를 라이트 모드로 바꾸며, 각 단계를 카드에 보여 준 뒤 한 일을 말합니다" width="49%"></a> <img src="../../../docs/media/readme/relay.gif" alt="Eris에게 한 줄을 말하면 세 에이전트에게 일을 한꺼번에 맡깁니다. 빛의 실이 Claude Code와 Codex에게 뻗어 나가고, 둘의 답이 실을 타고 Eris에게 돌아오며, 두 에이전트의 바통이 잠시 Eris 곁에서 기다렸다가 릴리스 노트를 쓰는 Miso에게 건너가고, 끝나면 Eris가 정리해 말합니다" width="49%">

</div>

endue는 하나의 앱이 곧 하나의 OS인 데스크톱 앱입니다. 터미널, 브라우저, Git, 데이터베이스, 문서, 그리고 여러분의 에이전트가 하나의 캔버스에 창으로 열리고, 그곳에 사는 비서 Eris는 그 모두를 넘나들며, 컴퓨터 자체의 설정과 다른 앱, 그 창까지 넘나들며 부탁한 일을 합니다. 도구가 필요하다고 하면 앱으로 만들어 줍니다. 일을 맡기면 Claude Code, Codex, endue 에이전트에게 나눠 맡기고 서로 발을 맞추게 합니다. 모든 화면은 실행 중에도 스타일을 바꾸고 다시 쓰고 없앨 수 있는 앱입니다. 코드는 Apache-2.0이고, 텔레메트리가 없으며, 계정 없이도 동작합니다.

> [!NOTE]
> endue는 아직 초기 단계이며 빠르게 바뀝니다. Apple silicon용 macOS 앱은 0.5.0부터 서명과 공증을 받고 스스로 업데이트합니다.
> Windows와 Linux용 데스크톱 패키지는 아직 배포하지 않습니다. Linux에는 명령줄 도구가 있습니다.

## Eris가 하는 일

데스크에서 `Enter`를 누르고 입력하거나 "Hey Eris"라고 말하세요. Eris는 데스크의 명령으로 일하고, 단계마다 옆의 카드에 보여 주며, 무엇을 했는지 말합니다. 이 컴퓨터의 모델, 지정한 OpenAI 호환 서버, 이미 가진 에이전트 프로그램, 또는 로그인하면 endue AI 위에서 동작합니다.

### 컴퓨터 전체를 움직입니다

문장 하나가 데스크만이 아니라 컴퓨터가 하는 모든 일에 닿습니다.

- **설정.** 볼륨, 소리 출력과 입력, 밝기, 라이트·다크 모드, Night Shift와 True Tone, 방해 금지 모드, Wi-Fi와 Bluetooth, 키보드 백라이트, 저전력 모드, 잠자기 막기, 화면 잠금과 잠자기.
- **다른 앱.** 앱이나 문서를 열고, 그 앱으로 전환하고, 메뉴가 제공하는 일을 하고, 창을 옮기고 크기를 바꾸고 닫으며, 앱을 가리거나 종료합니다. Mac의 창을 캔버스에 실시간 카드로 둘 수 있고, 누르면 실제 창이 나옵니다.
- **여러분의 도구.** 단축어를 이름으로 실행하고, Mail, 메모, 미리 알림, 캘린더, Safari 페이지를 읽으며, 카드에서 승인하면 메모, 초안, 일정을 씁니다.
- **화면.** 화면을 보고, 컨트롤을 찾아 가리키며, 여러분의 포인터와 키보드를 빼앗지 않고 여러분 창 뒤에 있는 창에서 클릭하고 입력할 수 있습니다. 여러분이 마우스나 키보드에 손을 대는 순간 기다립니다.

Eris가 하는 일에는 등급이 있습니다. 중요한 일은 먼저 묻고, 문장 하나나 단축키 하나("전부 멈춰")로 모두 멈추며, 되돌리기는 요청 하나를 통째로 한 번에 되돌립니다. macOS에서는 에이전트가 시작한 프로그램이 허락받은 폴더와 호스트 안에서만 실행됩니다.

<img src="../../../docs/media/readme/mac.gif" alt="Mac의 실제 창 네 개(Safari, Mail, 캘린더, 음악)를 데스크에 실시간 화면으로 두고 나란히 정리합니다. Eris에게 한 줄을 말하면 Northwind의 메일을 읽고, Mac 캘린더에 통화 일정을 넣어 그 자리에 나타나게 하고, 단축어로 Focus Mix를 틉니다" width="100%">

### 어떤 앱 위에서나 곁에 있습니다

다른 앱을 쓰는 동안 Eris는 화면 위쪽의 작은 아일랜드에 머뭅니다. 메뉴 막대에 접힌 채로 무엇을 하고 있는지 알려 주고, 포인터를
올리면 펼쳐져 Eris와 에이전트가 하는 일을 보여 줍니다. `Option+Enter`를 누르면 쓰던 앱을 앞에 둔 채 Eris에게 입력할 수 있습니다.
답도 그 자리에 나오고, Eris가 물어보는 것도 그 자리에서 허용하거나 거절합니다.

<img src="../../media/readme/island.png" alt="화면 위쪽에 있는 Eris의 아일랜드 세 순간: Codex를 기다리며 메뉴 막대에 접힌 모습, 포인터를 올려 Eris와 에이전트 둘이 하는 일과 Type 버튼, 마이크가 나온 모습, 한 가지 동작을 허용할지 묻는 모습" width="100%">

### 앱을 부탁하면 앱이 생깁니다

"독서 목록 앱 하나 만들어 줘"라고 하면 몇 초 만에 앱이 생깁니다. 어떤 브레인이든 되고, 이 컴퓨터의 가장 작은 모델이라도 됩니다. 체크리스트, 메모, 카운터, 타이머, 표, 차트에서 시작하거나 페이지를 직접 써서, 창으로 열고 런처에 넣습니다. 앱은 데이터를 간직하고 다시 시작해도 남아 있습니다. 되돌리기로 없앨 수 있습니다. 보여 주기만 할 다이어그램이나 페이지는 스케치로, 간직하지 않으면 일주일 동안 남습니다. Eris가 만든 것은 내장 앱과 같은 앱입니다. 열고, 스타일을 바꾸고, 바꿔 달라고 부탁하세요.

<img src="../../../docs/media/readme/make.gif" alt="Eris가 Reading 메모를 읽고 그 안의 책 네 권으로 Reading list 앱을 만들어 메모 옆 창에 열고, 그 앱에서 책 두 권에 체크합니다" width="100%">

### 모든 에이전트를 위한 하나의 데스크

Claude Code, Codex, 그리고 여러분의 endue 에이전트가 Eris 곁에서 일합니다. Eris에게 일을 맡기면 동시에 돌 수 있는 부분으로 나누고, 각 부분을 그 일을 이미 가진 세션의 에이전트, 그 일에 가장 맞는 에이전트, 또는 한도가 가장 많이 남은 에이전트에게 맡기며, 어떤 이유로 골랐는지 말합니다. 각 에이전트는 Eris와 실로 이어진 자기 얼굴로 데스크에 떠 있고, 일은 바통처럼 한 에이전트에서 다음 에이전트로 넘어가며, 여러분이 필요할 때는 여러분이 승낙할 때까지 Eris가 바통을 들고 기다립니다. 작업 패널은 끝난 일을 세고, **작업 지도**는 여러분의 창과 Eris가 하는 일 하나하나를 섬으로 그립니다. 섬을 누르면 그곳으로 갑니다.

<img src="../../../docs/media/readme/agents.gif" alt="데스크에 Claude Code와 Codex의 세션 창이 열려 있습니다. Eris에게 한 줄을 말하면 일을 나눕니다. Claude Code는 불안정한 테스트를 고치고, Codex는 API 문서를 고치며, endue 에이전트 Miso는 차례를 기다렸다가 릴리스 노트를 씁니다. 각 에이전트는 Eris와 실로 이어져 떠 있고, 작업 패널은 셋이 모두 끝날 때까지 누가 일하고 누가 기다리는지 보여 줍니다" width="100%">

### 기억하고, 배웁니다

Eris는 기억을 이 컴퓨터에 두고, 여러분은 그 전부를 읽고 지울 수 있습니다. 한 번 보여 준 작업은 스킬로 간직하고, 여러 단계에 붙인 말 한마디를 배웁니다. 화면 기억을 켜 두면 어디서 무엇을 봤는지 찾아 줍니다. 심부름마다 일주일 동안 남는 짧은 다시보기가 생기고, 통화나 영상에는 여러분의 언어로 실시간 자막이 붙습니다. 하루를 브리핑으로 열고 마무리로 닫으며, 자리로 돌아오면 그사이 일을 알려 줍니다.

## Eris 곁의 데스크

### 전환하는 화면이 아니라, 팬(pan)으로 옮겨 다니는 캔버스

데스크는 넓은 캔버스 하나입니다. 창은 놓아 둔 자리에 그대로 있고, 여러분이 그 사이를 옮겨 다닙니다.
스크롤하거나 Shift를 누른 채 드래그하면 캔버스가 팬(pan)되고, 구석의 지도가 지금 어디에 있는지 보여 줍니다.
창을 가장자리로 끌면 화면의 절반을, 모서리로 끌면 4분의 1을 차지합니다. 모든 창을 펼쳐 놓고 하나를 고르고,
일마다 데스크톱을 따로 두고, 어떤 창이든 독립된 OS 창으로 꺼냈다가 다시 데스크로 되돌릴 수 있습니다. Eris의 작업이 여는 창은 여러분의 창 옆 섬에 모이므로, 키 입력은 여러분의 창에 그대로 남습니다.

<img src="../../../docs/media/readme/canvas.gif" alt="캔버스가 다른 창들 쪽으로 팬되었다가 돌아오는 동안 지도가 따라 움직이고, 왼쪽 가장자리로 끈 창이 화면의 절반을, 모서리로 끈 다른 창이 4분의 1을 차지하며, 창들이 펼쳐져 하나를 고릅니다" width="100%">

### UI가 사라질 때까지 모든 뷰와 앱을 다듬으세요

화면에 고정된 것은 없습니다. 테마와 디자인 시스템을 바꾸고, 키를 다시 바인딩하고, 어떤 앱의 페이지에든
자신만의 스타일과 스크립트를 얹을 수 있습니다. 직접 해도 되고 Eris에게 말해도
됩니다("노트 글자를 더 크게 해 줘"). 뷰는 데이터이고, 테마는 코드 없는 값이며, 내장 기능도 여러분의
앱과 같은 폴더 형식의 앱입니다. 그러니 다른 것으로 바꾸거나 끄면 됩니다. 프로필은 앱
묶음과 설정, 배치를 저장해 두고 한 번에 전환합니다.

### 이미 들어 있는 것

터미널, 브라우저, 파일 탐색기, 노트, Git Studio. 스프레드시트, 문서, 슬라이드, PDF, 전자책, 이미지, 동영상, 압축 파일, 구조화된 데이터를 여는
뷰어. 캘린더와 메일, 그리고 한 인터페이스에 모은 모든 채팅 서비스. 에이전트와 프로그램이 하는 일을 보는 Ports, Traffic, Usage.
Docker Studio, API Studio, 데이터베이스 클라이언트, Image Studio, 이 컴퓨터에서 도는 언어 모델을 위한 클라이언트 등은
마켓에 있어서, 그 앱이 하는 일을 부탁하면 데스크가 설치를 제안합니다. 이
하나하나가 [`apps/`](../../../apps/README.md)에 있는 앱입니다. 직접 만들려면
[`examples/`](../../../examples/README.md)에서 가장 작은 예제를 복사하고 `just dev`를 실행하세요. 파일을
저장하면 그 앱만 다시 로드됩니다.

<a id="your-first-five-minutes"></a>

## 첫 5분

1. **endue를 설치하세요.** [최신 릴리스](https://github.com/endue-ai/endue/releases/latest)에서 받아서 열면
   됩니다(자세한 내용은 [설치](#install)에 있습니다).
2. **Eris를 만나세요.** 첫 실행은 Eris를 소개하고, 마이크(**Not now**를 골라도 괜찮습니다)와
   endue ID(**Skip for now**를 골라도 괜찮습니다. 계정이 필요한 것은 없습니다)를 요청합니다.
3. **무언가를 여세요.** `Mod+Alt+L`을 누르고(`Mod`는 macOS에서 `Cmd`입니다) `term`을 입력한 뒤 Enter를
   누르세요. `notes`도 같은 방법으로 여세요. `Mod+K`는 앱, 명령, 문서, 파일을 한 목록에서 검색합니다.
4. **돌아다니세요.** 스크롤하거나 Shift를 누른 채 드래그해 캔버스를 팬(pan)하세요. 창의 제목을 왼쪽 가장자리로
   끌면 그 창이 화면의 절반을 차지합니다.
5. **부탁하세요.** 데스크에서 `Enter`를 누르고 문장을 입력하세요. "볼륨 줄여 줘", "Safari를 왼쪽 절반에 둬", "장보기 앱 하나 만들어 줘"처럼요. 창을 정리하려면 `tile`을 입력하세요.
6. **내 것으로 만드세요.** 말하는 줄에 `theme studio`를 입력한 다음, 화살표 키와 Enter로 테마를 고르세요.

여러분이 다듬은 모든 것은 `~/.desk`에 있습니다. `init.yaml`, 프로필, `keys.yaml`, 뷰와 `apps.lock`은 읽고
고치고 git으로 관리할 수 있는 평범한 파일입니다. `endue export <folder|file.zip>`으로 다른 컴퓨터에
옮기고(`--with-data`는 데스크 자체의 상태도 함께 담되, 비밀은 담지 않습니다), `endue import`로 `init.yaml`을
덮어쓰지 않고 다시 가져오며, `endue doctor`는 모든 파일과 각 파일이 스펙대로 읽히는지를 보여 줍니다.

<a id="install"></a>

## 설치

| 플랫폼 | 받는 방법 |
| --- | --- |
| macOS, Apple silicon | [최신 릴리스](https://github.com/endue-ai/endue/releases/latest)의 `darwin-aarch64` 디스크 이미지 |
| macOS, Intel | 배포하지 않습니다. [소스에서 빌드](#build-from-source)하세요 |
| Linux x86_64, 명령줄 | `curl -fsSL https://github.com/endue-ai/endue/releases/latest/download/install-cli.sh \| sh`, 또는 [최신 릴리스](https://github.com/endue-ai/endue/releases/latest)의 `endue-cli` 압축 파일 |
| Windows, Linux 데스크톱 | 아직 배포하지 않습니다. [소스에서 빌드](#build-from-source)하세요 |

macOS에서는 디스크 이미지의 SHA-256을 릴리스 페이지에 있는 `SHA256SUMS-macos`와 비교한 뒤 이미지를 열고
`endue.app`을 응용 프로그램 폴더에 복사하세요. 그 뒤로는 앱이 새 버전을 스스로 제안합니다.

공식 명령은 `endue`입니다. 소스 체크아웃에서는 `cargo run -p desk-cli -- --help`로 실행해 볼 수 있습니다.
기존 스크립트에서는 현재 메이저 버전 동안 `desk`를 계속 사용할 수 있습니다.

<details>
<summary>Desk에서, 또는 0.4.0 이하 버전에서 업그레이드하기</summary>

endue는 예전에 Desk라고 부르던 그래픽 앱입니다. 0.5.0은 앱의 식별자를 `ai.endue.desktop`으로 바꾸므로, 이전
설치본을 이어받지 않고 새 프로필로 시작합니다. 이전 프로필을 유지하려면 endue를 종료하고, 처음 실행하기 전에
`~/Library/Application Support/ai.endue.desk`를 `~/Library/Application Support/ai.endue.desktop`으로
복사하세요.

- macOS에서는 Desk를 종료하고 새 `.dmg`를 연 뒤 `Install endue.command`를 실행하세요. 설치 프로그램은 응용 프로그램
  폴더에서 번들 ID로 기존 앱을 찾아 업데이트합니다. 앱 이름을 바꾼 경우에도 같은 위치를 사용합니다. 복사본이
  여러 개이거나 다른 앱이 endue라는 이름을 사용 중이면 디스크 이미지 안에서 터미널을 열고
  `"./Install endue.command" --to "/Applications/Studio.app"`를 실행하세요. 예시 경로 대신 기존 Desk 앱의
  경로나 비어 있는 새 경로를 지정하세요.
- Windows와 Linux에서는 해당 릴리스에 기존 설치본과 같은 형식의 패키지가 있으면 그 파일을 사용하세요.
  Windows는 기존 설치 폴더를 사용하고 Debian의 패키지 이름은 계속 `endue-desk`입니다.
- 앱을 다시 열면 `~/.desk`에 있던 프로필과 `apps.lock`, 기존 설정, 권한, 자격 증명 참조를 그대로
  사용합니다.

앱 형식을 지원하는 버전을 처음 실행하면 endue가 기존 앱 목록, 프로필과 권한을 변환합니다.
수정한 설정 파일 옆에는 이름이 `.pre-app`으로 끝나는 백업이 생깁니다.
실행 코드를 포함한 커뮤니티 앱은 작성자가 새 SDK로 빌드한 버전을 배포해야 합니다.

</details>

<details>
<summary>Linux x86_64 서버용 명령줄 도구</summary>

릴리스의 `install-cli.sh`는 그 릴리스의 압축 파일을 내려받아 `SHA256SUMS-cli`로 확인하고, `~/.local/share/endue/cli`에 두고 `endue`를 `~/.local/bin`에 연결합니다. `--no-profile`을 주면 셸 시작 파일은 건드리지 않습니다. 같은 일을 직접 하려면 [최신 릴리스](https://github.com/endue-ai/endue/releases/latest)에서 `endue-cli_<version>_linux-x86_64.tar.gz`와 `SHA256SUMS-cli`를 빈 디렉터리에 내려받으세요. `sha256sum -c SHA256SUMS-cli`를 실행한 뒤 `tar -xzf endue-cli_<version>_linux-x86_64.tar.gz`로 풀고, `ENDUE_BRAIN_URL`을 쓰려는 brain v0 서비스로 설정한 다음 `./endue-cli_<version>_linux-x86_64/bin/endue run "hello"`를 실행하세요.
[서명된 CLI 릴리스 검증](../../../docs/releasing.md#verify-a-linux-cli-download)

</details>

## endue와 endue.ai

[endue.ai](https://endue.ai)는 같은 팀이 만든 에이전트 플랫폼입니다. 그곳의 에이전트는 클라우드에서 여러분을
위해 일합니다. 이 앱은 그 에이전트들이 찾아오는 오픈소스 데스크톱입니다. endue ID로 로그인하면 여러분의
endue 에이전트와 스페이스가 로컬의 것들과 나란히 데스크에 나타납니다.

로그인은 선택 사항입니다. 계정이 없으면 Eris는 이 컴퓨터의 모델이나 이미 갖고 있는 에이전트 프로그램으로
동작하고, 이 저장소에 있는 모든 것이 동작합니다. endue AI와 endue ID는 비공개 서비스이며, 앱은
[`specs/`](../../../specs)의 공개 계약을 통해서만 두 서비스에 닿습니다.

**개인정보.** endue에는 텔레메트리가 없습니다. 크래시 리포트는 크래시 카드에서 허용한 뒤에만 보내며,
여러분의 이름도 컴퓨터 이름도 담지 않습니다.

## 왜 endue인가

빌더의 차고를 떠올려 보세요. 빌더가 가운데에서 일하고, 비서는 기억하고 묻고, 로봇 팔이 손이 되고, 모든 벽이
빌더가 원하는 모양으로 작업을 비춰 주는 방 하나. endue는 여러분의 컴퓨터 안에 있는 그 차고입니다. 에이전트
네이티브이고, 여러분의 데이터를 어떤 뷰로든 그리며, 여러분이 마음대로 바꿀 수 있는, 매일 쓰는 도구입니다.
endue가 지금 어디에 있고 어디로 가는지는 [`docs/roadmap.md`](../../../docs/roadmap.md)에 있습니다.

<a id="build-from-source"></a>

## 소스에서 빌드하기

```bash
pnpm install
just check && just test
just dev
```

Rust(버전은 `rust-toolchain.toml`에 고정되어 있습니다), Node 22+, pnpm, `just`, 그리고 앱의 Chromium(CEF)을
위한 cmake와 ninja가 필요합니다. CEF는 첫 빌드 때 내려받습니다. Linux에서는 GTK 3, xdo, AppIndicator, ALSA
헤더도 필요합니다. 런타임 테스트는 앱과 같은 버전의 헤드리스 Chromium에서 돌며, `just test-e2e`가 처음 한 번
`~/.cache/desk`에 받아 둡니다. 테스트는 Playwright를 직접 부르지 말고 `just test-e2e`로 실행합니다.

## 더 알아보기

| 하고 싶은 일 | 시작할 곳 |
| --- | --- |
| 앱, 뷰, 테마 만들기 | [`docs/apps/authoring.md`](apps/authoring.md), [`examples/`](../../../examples/README.md) |
| 무엇이 내장되어 있는지 보기 | [`apps/`](../../../apps/README.md) |
| 각 계층이 어떻게 맞물리는지 이해하기 | [`docs/architecture.md`](architecture.md) |
| 어떤 결정을 왜 내렸는지 알기 | [`docs/adr/`](../../../docs/adr) |
| endue가 어디로 가는지 보기 | [`docs/roadmap.md`](../../../docs/roadmap.md) |
| 버그를 알리거나 변경을 제안하기 | [`CONTRIBUTING.md`](CONTRIBUTING.md), [`AGENTS.md`](../../../AGENTS.md) (사람과 AI 에이전트를 위한 지도) |
| 취약점 제보하기 | [`SECURITY.md`](SECURITY.md) |

## 라이선스

코드는 [Apache-2.0](../../../LICENSE) 라이선스를 따릅니다. `brand/`에 있는 endue와 Eris의 이름, 로고,
일러스트레이션은 예외입니다. 자세한 내용은 [brand/LICENSE](../../../brand/LICENSE)와
[TRADEMARK.md](TRADEMARK.md)에 있습니다.
