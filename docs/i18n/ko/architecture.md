> 이 문서는 [영문판](../../architecture.md)을 옮긴 번역본이며, 내용이 다르면 영문판이 우선합니다. 설계의 한국어 원본은 [desk-structure.md](../../ko/desk-structure.md)입니다.

# endue 아키텍처

이 문서는 설계의 영문 요약입니다. 기준 문서는 `docs/ko/desk-structure.md`이며, 되돌리기 어려운 결정은
`docs/adr/`에 있습니다.

endue는 하나의 앱으로 만든 하나의 OS입니다. Chromium(CEF) 위의 Rust 셸과 작은 Rust 코어가 웹 런타임을 싣고, 그 런타임 위의
설정과 키바인딩을 제외한 기능은 앱입니다. Emacs처럼 코어는 프리미티브만 갖고, 나머지는 모두 앱이 실행되는 동안 바꿀 수 있습니다.

설정 UI, 기본 키바인딩과 개인 설정 저장은 앱이 아닌 런타임 코어 기능입니다. 앱을 모두 꺼도 사용할 수 있으며, 앱은 추가 단축키를 제공할 수 있습니다. [ADR 0055](../../adr/0055-core-settings-and-keybindings.md).

셸과 화면은 바뀌는 중입니다. endue는 Tauri와 OS 웹뷰에서 Chromium(CEF) 위의 Rust 셸로 옮겨 왔고, 이제 모든 창이
자기 프로세스에서 그리는 endue만의 컴포지터로 옮겨 갑니다([ADR 0140](../../adr/0140-a-wgpu-compositor-over-cef-off-screen-surfaces.md)).
1단계는 Tauri 셸을 지우며 끝났고, 아래에서 설명하는 셸은 CEF 셸입니다. 단계는 계층 표 아래의
"셸과 화면이 가는 곳"에 있습니다.

## 한눈에 보기

```text
 off the device ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
 ┆  endue AI (cloud brain: agentic loop · models · credits)      changed on the server ┆
 ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄│ specs/brain ┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄
 the user's computer               │                           cost of change
 ┌─────────────────────────────────┴──────────────────────────────┐
 │ Apps         UI (iframe) · logic (Wasm) · tools (MCP, in a VM) │  instant
 │              · connectors (Wasm · MCP · http) · views (data)   │
 ├────────────────────────────────────────────────────────────────┤
 │ Web runtime  compositor (3D/2D) · surfaces · input · layout    │  restart
 │              · UI app host · desk shell (until ADR 0026)       │
 ├────────────────────────────────────────────────────────────────┤
 │ endue bridge specs/bridge · specs/item · specs/view            │  rebuild
 │              · specs/connector → TS client · Rust types        │
 ├────────────────────────────────────────────────────────────────┤
 │ Rust core    permissions · event bus · storage · item index    │  rebuild
 │              · logic app and connector host (Wasm) · VM        │
 │              · built-in connectors · brain clients             │
 ├────────────────────────────────────────────────────────────────┤
 │ Shell (CEF)  windows · browsers · primitives (fs, proc, net,   │  rebuild
 │              audio)                                            │
 ├────────────────────────────────────────────────────────────────┤
 │ OS           macOS · Windows · Linux (signing, notarisation,   │  —
 │              OS permissions)                                   │
 └────────────────────────────────────────────────────────────────┘
```

위쪽 계층은 앱이 실행되는 동안 바뀌고, 아래쪽 계층은 앱 업데이트가 필요합니다. 기기 밖에 있는 것은 endue AI뿐입니다.
나머지는 모두 사용자의 컴퓨터에서 실행됩니다.

설치할 수 있는 앱은 `app.json` 매니페스트를 갖습니다. `apps/<id>/`의 내장 앱과 커뮤니티 앱은 같은 매니페스트 형식과
SDK를 사용합니다. 데스크톱 프런트엔드와 CEF 호스트는 `desktop/desk/`에 있습니다.

| 계층 | 폴더 |
| --- | --- |
| endue AI (클라우드) | 저장소 밖에 있습니다. 이 저장소에는 그 계약(`specs/brain`, `specs/platform`, `specs/crash`)과 클라이언트(`crates/desk-brain-endue`, `crates/desk-platform`)만 있습니다 |
| 앱 | `apps/` · `packages/app-sdk` · `specs/app` · `specs/wit` · `examples/` |
| 웹 런타임 | `packages/runtime`: 데스크의 시스템 표면(ADR 0160). UI 앱 호스트(ADR 0012), 정책, 그리고 ADR 0026이 정해질 때까지 데스크 셸의 각 부분(ADR 0025). 앱에서는 창을 배치하지 않고 앱 프레임도 갖지 않음 · `packages/ui` |
| endue 브리지 | `specs/bridge` · 통합 계층의 계약인 `specs/item`, `specs/view`, `specs/connector`(ADR 0032) · `packages/bridge` · `crates/desk-bridge` (이 계약들과 `specs/app`에서 생성한 타입) |
| Rust 코어 | `crates/desk-core`(통합 계층의 `data.*`, `connector.*`, `view.*`, `catalog.get`도 제공하고 OS 캘린더 위에 내장 커넥터 `desk.calendar`와 `desk.reminders`를 정의, 아직 제안 상태인 ADR 0036. http 커넥터는 매니페스트대로 코어가 직접 실행하고 토큰도 코어만 읽는다, ADR 0106) · `crates/desk-index`(SQLite 파일 하나에 두는 아이템 색인, ADR 0033) · `crates/desk-app-host`(로직 앱과 Wasm 커넥터를 Wasmtime에서 실행, ADR 0019 · 아직 제안 상태인 ADR 0034) · `crates/desk-vm` · `crates/desk-brain*` · `crates/desk-pg`: 코어가 `db:connect` 아래에서 `db.*`로 제공하는 PostgreSQL 세션. 세션마다 연 앱만의 것이고, 그 앱이 멈추거나 허가를 잃으면 닫힌다(ADR 0281) |
| 셸(CEF) | `desktop/desk/shell`: winit과 CEF 위의 앱 `endue-desk`(ADR 0143), 그리고 `crates/desk-web`: 엔진 없이, 그 URL 스킴이 무엇을 답하고 페이지마다 어느 호출자인지를 정하는 부분 · `crates/desk-sys` · `crates/desk-computer`(macOS의 컴퓨터 사용: 스크린샷, 접근성 트리, 입력, 앱). 코어가 이를 `computer:see`와 `computer:control` 아래 `computer.*`로 제공하며, 에이전트의 모든 동작은 사람의 승인을 기다립니다(ADR 0120, ADR 0123) |
| OS | `desktop/desk/shell/packager`: 번들, CEF 도우미 앱과 그 entitlements(ADR 0145) · 릴리스 워크플로 (서명, 공증) |

## 셸과 화면이 가는 곳

1단계 전까지 endue는 OS 웹뷰 하나를 가진 Tauri 창 하나였고, 앱 창은 모두 그 한 페이지 안의 샌드박스
iframe이었습니다. 셸과 모든 앱이 한 프로세스와 한 메인 스레드를 나눠 썼으므로, 루프에 빠진 앱 하나가
데스크 전체를 멈췄고, Linux에는 WebGPU가 없었습니다. ADR 0140이 이것을 바꿉니다. 모든 창이 자기 프로세스에서
그리고, wgpu 위의 endue 자체 컴포지터가 그 결과를 배치합니다. 1단계부터 앱 표면은 각각 자기 Chromium
렌더러라서, 렌더러가 죽어도 잃는 것은 그 창 하나뿐입니다. #83부터는 컴포지터가 유일한 데스크입니다(ADR 0156).
앱 표면은 모두 자기 브라우저에서 화면 밖에 그려지고, 컴포지터는 `crates/desk-wm`이 그 창을 놓은 자리에
그것을 그리며, desk-wm이 창 제스처와 창 명령, 라이브 예산을 맡습니다. 웹으로 남는 것은 컴포지터가 모든 창
위에 놓는 시스템 표면으로 돕니다(ADR 0160). 데스크 자신의 페이지(바, Eris, 알림, 메뉴, 설정, 스튜디오. 각 부분은
통째로 그려짐)와 검색 팔레트 창이며, 각각 자기 창의 호출자로 부릅니다. 셸은 데스크의 앱 호스트를
각 앱의 브라우저에 연결합니다. Option+Enter는 데스크를 앞으로 가져오고 Eris의 말하기 줄을 엽니다
(ADR 0280). 다른 앱이 앞에 있는 동안 Eris는 화면 위쪽에 작은 섬으로 머물고, 알릴 것이 있을 때까지 접혀 있습니다
(ADR 0968). 섬은 지금 하는 일을 알려 주고, 단축키나 입력 버튼을 누르면 그 앱을 떠나지 않고 거기서 바로
입력하며(ADR 0872), Eris를 누르면 데스크가 그 자리에서 열립니다(ADR 0832). 권한 요청과 에이전트 승인은
데스크에서 답합니다. 표시된 알림은 `desk.notify.system` 설정에 따라 운영체제에도 전달됩니다(ADR 0240).

데스크의 창은 자기 OS 창에서 살 수도 있습니다 (ADR 0205, #235). 앱을 보여 주는 창은 어느 앱이든
캔버스에서 나와 창이 있는 브라우저로 옮겨 가고, 제자리로 되돌아옵니다. 탭이 있는 창은 보이는 탭을 데리고
나가고, 나머지 탭은 캔버스에 남습니다. `crates/desk-wm` 은 안에 있든 밖에
있든 그 창의 id 하나를 지키므로 `desk.windows.*` 와 Eris의 도구가 양쪽에 똑같이 작용합니다. 밖에 있는 창은
디스플레이마다 자리를 기억하고, 타일 · 캐스케이드 · 스프레드 · 지도에서는 빠집니다. 안팎으로 옮길 때마다
앱의 페이지는 남겨 둔 상태와 함께 다시 불립니다. 창이 어떻게 열리는지는 앱의 매니페스트가
말합니다 (ADR 0226, #239). 서피스의 `window` 블록이 페이지의 처음 크기와 최소 크기, 사람이 크기를 바꿀 수
있는지, 캔버스에 열리는지 밖에 열리는지를 정합니다. 창 관리자와 셸이 같은 힌트를 읽으므로 앱은 양쪽에서 같게
열리고, 창이 있는 모든 앱이 파일 오프너와 같은 방식으로 새 창마다 키를 받습니다 (ADR 0212, ADR 0441).
앱의 페이지와 브리지 호출은 캔버스 위에서나 밖에서나 같습니다. 드래그만 OS 창의 가장자리에서 멈춥니다.

```text
 desk (Rust, one process): winit · compositor (wgpu) · CEF host · core · updater
        │ surface             │ surface             │ surface              │ no surface
 web app             web app            native app          logic app
 (CEF renderer)         (WebGPU, 3D)          (its own process)      (Wasm, unchanged)
 each: its own process · its own main thread · its own GPU queue · a crash empties one window
```

| 단계 | 바뀌는 것 | 상태 |
| --- | --- | --- |
| 0 | Tauri 앱 위에서: 표면마다 `desk-app-surface` 스킴의 자기 origin. 살아 있는 프레임은 보이는 창과 최근 포커스한 8개만. 무거운 작업은 worker로. 응답하지 않는 프레임은 그 창에서만 "기다리기" 또는 "멈추기"를 제안 | 완료 |
| 1 | 셸이 winit과 CEF 위의 Rust 바이너리(`desktop/desk/shell`, ADR 0143)가 되어 지금의 셸 페이지를 띄우고, Tauri는 없어짐. 앱 iframe은 각각 자기 Chromium 렌더러. 앱 단위 e2e는 Chromium 원격 디버깅으로 구동(ADR 0144) | 완료(#97): CEF 데스크가 Tauri 앱을 그 이름 `endue-desk` 그대로 대신했고, canary가 이것을 빌드함. Windows와 Linux의 WebGPU는 그 OS에서 확인하고(#61), 업데이터로 설치되는 첫 beta는 다음 릴리스 라인과 함께 나옴 |
| 2 | 컴포지터(`crates/desk-compositor`)가 데스크를 그리고 표면마다 텍스처를 배치. 표면은 하나의 프로토콜로 말함(`specs/surface`, ADR 0141). CEF는 앱마다 화면 밖에서 렌더링. 창 관리자는 `packages/runtime`에서 Rust로 옮겨 감 | 진행 중: 컴포지터가 유일한 데스크가 되었고, desk-wm이 모든 창을 놓고 그 제스처와 명령, 라이브 예산을 맡음(#83). 웹으로 남는 것은 시스템 표면으로 돌고 데스크 페이지에 앱이 없음(#55). 다음은 펼쳐 보기의 시각 효과 |
| 3 | 네이티브 앱: 표면 프로토콜과 브리지를 `desk.sock`으로 말하는 프로세스 | 예정 |

어느 단계에서도 앱 코드는 바뀌지 않습니다. 매니페스트, SDK, 브리지의 전송 형식은 그대로입니다. 앱은
자기 프로세스와 origin, 그리고 모든 OS에서의 WebGPU를 얻습니다. 살아 있는 프로세스는 보이는 창과 최근 포커스한
8개만 갖고, 나머지는 상태를 지닌 채 잠듭니다(ADR 0142). macOS의 개념 증명은 화면 밖 CEF 표면 30개를 wgpu로
합성하고 그 안에서 WebGPU를 돌렸으며, 렌더러 하나를 죽이는 동안에도 나머지 표면은 계속 그렸습니다. 가벼운
렌더러는 약 40 MiB였습니다(ADR 0140). Windows와 Linux는 아직입니다.

## Emacs처럼, OS처럼

Emacs는 작은 C 코어 위에서 거의 모든 것을 Elisp로 실행하며, 실행 중에도 바꿀 수 있습니다. endue도 같은 형태를
취하고, 각 부분에 운영체제식 이름을 붙입니다.

| 역할 | 운영체제 | Emacs | endue |
| --- | --- | --- | --- |
| 커널 | 커널 | C 코어 | Rust 코어 |
| 시스템 콜 | syscall | Lisp 프리미티브 | endue 브리지 API |
| 드라이버 | 디바이스 드라이버 | OS 연동 코드 | 셸(winit, CEF) + Rust 크레이트 |
| 창 관리자 | 창 관리자 | 프레임 · 창 | 3D 캔버스 컴포지터 |
| 셸 | 터미널 셸 | M-x | Eris · 명령 팔레트 |
| 앱 | 애플리케이션 | 패키지 (Elisp) | 앱 (UI · Wasm · MCP) |
| 연결한 데이터 | 마운트한 파일 시스템 · 검색 색인 | Gnus 백엔드 · Org agenda | 커넥터 · 색인 하나에 모이는 아이템 · 뷰 (ADR 0032) · YAML 형식 하나면 어떤 출처든 그리는 유니버설 뷰 (ADR 0087) |
| 부트 설정 | init | init.el | `init.yaml` (프로필 + 앱 + 설정) |
| 패키지 관리자 | apt · brew | package.el · MELPA | 마켓플레이스 |
| 동작 재정의 | 없음 | advice · hook | 이벤트 훅 · 명령 재정의 |
| 계정 | 사용자 계정 | 없음 | endue ID |

여기서 여섯 가지 원칙이 나옵니다.

1. **작은 코어.** Rust 코어는 기능이 아니라 프리미티브(fs, proc, net, audio, ui)를 담습니다.
2. **내장 기능도 앱입니다.** Eris, 사이드바, 툴바, 프로필 전환은 커뮤니티 앱과 같은 API를 쓰므로,
   API에 빈틈이 없고 내장 기능조차 교체할 수 있습니다. 데스크의 기본 정책(화면을 둘 곳, 파일, 테마, 알림)도
   데이터만 가진 `desk.*` 앱입니다(ADR 0017). 데스크 셸(`mountDesk`)은 아직 아닙니다. 셸은 `packages/runtime`
   안의 코드이고(ADR 0025), 어디에 둘지는 아직 제안 상태인 ADR 0026이 정합니다. 그때까지 Eris는 `apps/eris`와
   셸 안에 하나씩 두 번 있고(ADR 0027), 데스크의 가장자리도 독 · 툴바 · 사이드바 앱과 셸의 아래 가장자리 ·
   레일 · 에이전트 바로 두 번 있습니다(ADR 0028).
3. **모든 것은 명령입니다.** 클릭, 음성, 단축키, 에이전트가 모두 같은 명령을 호출합니다. 사람이 할 수 있는
   일은 Eris와 에이전트도 할 수 있습니다.
4. **실행 중에 바꿉니다.** 앱을 저장하면 다시 로드됩니다. 앱 상태는 코어 스토리지에 있으므로
   교체 후에도 유지됩니다.
5. **무엇에든 훅을 겁니다.** 어떤 명령이든 실행 전후에 훅을 붙이거나, Emacs의 advice처럼 아예 대체할 수
   있습니다.
6. **보기 전에 묻습니다.** 사람이 하든 에이전트가 하든, 모든 프리미티브 호출은 브리지의 권한 검사를
   거칩니다.

## 무엇이 얼마나 빨리 바뀌는가

```text
 ┌─ rebuild ──────────────────────────────────────────────────────┐
 │  Rust core · Shell (CEF) · bridge types   restart after update │
 │  ┌─ restart ────────────────────────────────────────────────┐  │
 │  │  web runtime                         window reload, ~2 s │  │
 │  │  ┌─ instant ──────────────────────────────────────────┐  │  │
 │  │  │  one app (iframe · Wasm · MCP)           < 1 s  │  │  │
 │  │  └────────────────────────────────────────────────────┘  │  │
 │  └──────────────────────────────────────────────────────────┘  │
 └────────────────────────────────────────────────────────────────┘
```

안쪽으로 갈수록 변경 비용이 낮습니다. 사용자에게 재빌드는 자동 업데이트 후 재시작 한 번이고, 개발자에게는
컴파일, 서명, 공증까지 뜻합니다.

| 범위 | 다시 로드되는 것 | 목표 | 유지되는 것 |
| --- | --- | --- | --- |
| 즉시 (instant) | 변경된 앱 (iframe, Wasm 인스턴스 또는 MCP 프로세스) | 1초 미만 | 다른 서피스, 실행 중인 작업, 음성 대기 상태 |
| 재시작 (restart) | 웹 런타임 (창 새로고침) | 약 2초 | Rust 코어, MCP 도구, 실행 중인 CLI |
| 재빌드 (rebuild) | 앱 전체 (자동 업데이트 후 재실행) | 다운로드 시간 + 몇 초 | 저장된 상태, 프로필, 설치된 앱 |

개발도 같은 세 단계를 따릅니다. 앱 폴더는 저장하면 다시 로드되고, 웹 런타임은 Vite HMR을 쓰며,
Rust 코어는 `cargo watch`로 재빌드됩니다.

## 계약

`specs/`가 공개된 부분과 비공개 부분의 경계를 긋습니다. 브리지, 브레인, 앱 타입은 이 디렉터리에서
Rust와 TypeScript로 생성되며, 양쪽은 같은 벡터로 테스트합니다. 자세한 내용은 `specs/README.md`에 있습니다.
