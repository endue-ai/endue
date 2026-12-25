# endue 요구사항

2026-10-30 · 2026-12-23 고침 · Team endue

> 프로덕션 수준의 오픈소스 뼈대가 갖춰야 할 것을 층마다 번호를 붙여 적은 문서입니다. 구조는 `desk-structure.md` 가, 첫 실행은 `first-run-scenario.md` 가, 셸 UI 는 이슈 #21 이 맡습니다. 이 문서는 그 사이의 빈 곳, 곧 *무엇이 있어야 뼈대가 완성인가* 를 채웁니다. 요구사항 한 줄이 Task 이슈 하나의 요구사항 칸이 됩니다. 코드와 어긋나면 이 문서를 고치고, 되돌리기 어려운 갈림길은 ADR 로 남깁니다.

endue는 사용자가 자기 뜻대로 짜는 데스크입니다. 자유도가 높다는 건 해야 할 게 많다는 뜻이고, 그 비용은 기본 앱과 마켓플레이스가 흡수합니다. Emacs 가 그랬듯 코어는 작고 기능은 조합이며, 마켓플레이스까지 전부 오픈소스입니다. 에이전트가 필요하면 endue AI 에서 만들고, 로그인 하나로 어느 데스크에서든 같은 데스크가 됩니다.

## 약속

| # | 약속 | 뜻 | 지키는 요구사항 |
| --- | --- | --- | --- |
| 1 | 고정된 화면이 없다 | 표면은 만들고 나누고 저장한다. 모드가 화면을 통째로 바꾼다 | RT-02 · RT-07 |
| 2 | 기본 기능도 앱이다 | 팔레트·설정·권한 창까지 같은 형식. 역할을 다른 앱으로 갈아끼운다 | SYSP · BR-05 |
| 3 | 모든 것은 커맨드다 | 클릭·키·음성·Eris·에이전트·CLI 가 같은 레지스트리를 부른다 | CORE-04 · RT-03 · AG-03 |
| 4 | 들여다보기 전에 묻는다 | 사람이든 에이전트든 원시 기능은 권한 검사를 거친다. 허락은 보이고 회수된다 | CORE-02 · CORE-03 |
| 5 | 로그인 하나로 같은 데스크 | 설정·모드·앱 목록이 endue ID 로 따라온다 | SY-01 ~ SY-05 |
| 6 | 에이전트는 사용자다 | endue AI 의 에이전트가 여기서 일하고, 도구는 로컬에서 권한대로 돈다 | AG-01 ~ AG-10 |
| 7 | 오프라인에서도 데스크는 돈다 | 네트워크가 필요한 건 두뇌뿐. 나머지는 전부 기기 안 | RT-15 · CORE-15 |

사용자는 넷입니다. 쓰는 사람(기본값으로 일함), 꾸미는 사람(앱과 모드를 조합함), 만드는 사람(앱·테마·에이전트를 만듦), 그리고 에이전트(사람과 같은 커맨드를 자기 이름으로 부름). 요구사항은 넷 모두를 겨냥하고, 단계는 쓰는 사람이 첫날부터 일할 수 있게 하는 것부터 올라갑니다.

## 빌린 개념

Emacs 에서 *작은 코어 + 모든 것은 커맨드 + 실행 중에 고친다* 를, VS Code 에서 *기여 지점 + 격리된 확장 + 마켓플레이스 운영* 을 빌립니다. 둘 다 없는 것(에이전트 · 권한 · 계정)은 endue가 더합니다.

| 개념 | Emacs | VS Code | endue | 요구사항 |
| --- | --- | --- | --- | --- |
| 작은 코어, 확장으로 기능 | C 코어 + Elisp | 코어 + 확장 호스트 | Rust 코어 + 앱 세 종류 | CORE |
| 화면 단위 | buffer · window · frame | editor · group · window | surface · pane · desktop · (OS 창) | RT-02 · RT-18 |
| 커맨드 | `interactive` · M-x | command · Command Palette | 커맨드 레지스트리 · 팔레트 · Eris | CORE-04 · RT-03 |
| 키맵 계층 | global · major · minor · local | keybindings.json + `when` | 전역 < 모드 < 표면 < 앱, `when` 문맥식 | RT-04 |
| 키 힌트 | which-key | Keyboard Shortcuts 편집기 | prefix 뒤 다음 키 목록, 팔레트에 키 표시 | RT-05 |
| 동작 바꿔치기 | hook · advice | (이벤트만) | 커맨드 before/after/around 훅 · override | CORE-05 |
| 설정 | `defcustom` · customize | settings.json + 스키마 + Settings UI | 매니페스트 스키마 → 생성된 설정 UI, 범위 | SET |
| 초기화 파일 | init.el | settings.json · profiles | `~/.desk/init.yaml`(#31) + 모드 · 키맵 · 레이아웃 파일 | SY-02 |
| 모드 | major/minor mode | profiles | 모드 = 앱 집합 + 설정 + 레이아웃 + 키맵 | RT-07 |
| 패키지 | package.el · MELPA · use-package | Marketplace · VSIX · extension pack | 공개 인덱스 레포 · 서명 · pack | MKT |
| 기여 지점 | autoload · define-key · add-hook | `contributes` | 매니페스트 `contributes` | BR-02 |
| 지연 로드 | autoload | `activationEvents` | `activation` | BR-03 |
| 격리 | 없음(한 프로세스) | 확장 호스트 프로세스 | 앱 페이지 · Wasm · OS 샌드박스(VM 은 계획) + 권한 엔진 | CORE-10 ~ 12 |
| 신뢰 | 없음 | Workspace Trust | grant · 광역 권한 경고 · 검증 안 된 앱 표시 | CORE-03 · MKT-05 |
| 자기 문서화 | `C-h k/f/v` describe | hover · 확장 상세 | describe: 키·커맨드·앱·권한·설정 | RT-06 |
| 메시지·로그 | `*Messages*` · `*scratch*` | Output · Log · Dev Tools | messages 표면 · scratch 표면 · 상태 검사기 | SYSP · RT-19 |
| 데몬·클라이언트 | `--daemon` · emacsclient | `code` CLI | `desk` CLI 가 소켓으로 실행 중 데스크를 부름 | PKG-02 · PKG-03 |
| 안전 모드·이등분 | `-Q` · bug-hunter | `--disable-extensions` · Extension Bisect | 안전 모드 · 앱 이등분 | CORE-09 |
| 테마 | custom theme | color · icon theme | 토큰 기반 테마 앱 | RT-09 · BR-05 |
| 터미널·파일 | term · eshell · dired | 통합 터미널 · 탐색기 | terminal · files 시스템 앱 | SYSP |
| 동기화 | dotfiles | Settings Sync | endue ID 가 설정 디렉터리를 옮김 | SYNC |
| 프로토콜 | — | LSP · DAP | MCP(도구) · specs/brain(두뇌) · specs/agent | AG-01 · CORE-11 |
| 온보딩 | `C-h t` tutorial | walkthroughs | onboarding 앱 + `walkthroughs` 기여 | SYSP · BR-02 |
| 웹 판 | — | vscode.dev | 브라우저 빌드(브리지 스텁) | BR-07 · DX-02 |
| 국제화 | — | `package.nls.json` | 앱 `messages` 카탈로그(ADR 0250) | RT-13 |

## 요구사항

표의 *현재* 는 `main` 의 `b69e1c0f`(2026-12-23) 기준(있음 · 일부 · 없음, 괄호에는 그 근거가 되는 코드 · ADR · PR)이고, *단계* 는 아래 §단계의 번호입니다. 2026-12-23 에 모든 행을 코드에 대어 다시 적었습니다.

### Rust 코어 (CORE)

코어는 커널입니다. 기능이 아니라 원시 기능·권한·레지스트리·수명 관리만 갖고, 마켓·동기화·에이전트 런타임은 코어가 트레이트로만 아는 별도 crate 에 둡니다(PKG-01).

| ID | 요구사항 | 현재 | 단계 |
| --- | --- | --- | --- |
| CORE-01 | 브리지 v0 메서드를 전부 처리한다. `fs.write` · `fs.watch` · `proc.*` · `net.fetch` · `audio.capture.*` · `ui.*` 가 `unsupported` 가 아니다 | 있음 (`crates/desk-core/src/dispatch.rs` 가 브리지 요청 414 종류를 모두 받는다. `net.fetch` · `audio.capture.*` · `ui.surface.*` · `perm.list` · `perm.answer` · `settings.*` · `log.*` · `events.*` 도 코어가 처리. `unsupported` 는 그 기기에 없는 기능에만 남음) | 1 |
| CORE-02 | grant 는 디스크에 남아 재시작 뒤 유지된다. 기간은 한 번 · 이번 세션 · 항상 중 하나. 호출자(런타임 · 앱 · 에이전트 · CLI)마다 따로 갖고, 사람이 언제든 목록을 보고 회수하며 `perm.changed` 로 알린다 | 있음 (항상 grant 는 `grants.json` 한 파일에 남고 세션 · 한 번 grant 는 메모리에, ADR 0029. 호출자마다 따로, `perm.list` · `perm.revoke` 로 보고 회수하며 `perm.changed` 로 알림) | 1 |
| CORE-03 | 프롬프트 정책: 같은 요청을 반복해 묻지 않는다. 광역 권한(임의 `proc` · `net *`)은 경고 문구를 붙인다. 에이전트가 낸 요청은 에이전트 이름과 이유를 보인다. 사람이 정한 승인 정책(항상 묻기 · 세션 · 자동)을 따른다 | 있음 (`crates/desk-core/src/prompt_policy.rs`: 거절한 요청은 다시 묻지 않고, 같은 요청은 프롬프트 하나를 나눠 씀. 광역 권한 경고 · 에이전트 이름과 이유. 승인 수준 `eris.approvals`(every · important · never), ADR 0464 의 승인 수준) | 1 |
| CORE-04 | 커맨드 레지스트리: id(reverse-domain) · 설명 · 인자 JSON Schema · 제공자 · 가용 조건(`when`). 등록 · 조회 · 호출은 브리지 `cmd.*` 로. 클릭 · 키 · 팔레트 · Eris · 에이전트 · CLI 가 같은 경로로 부르고, 호출마다 호출자가 기록된다 | 있음 (코어의 `cmd.*` 에 `undo` · `redo` · `recent` · `tools` 까지, 되돌리기는 레지스트리 속성, ADR 0077. 인자 스키마 검사 · 호출자 기록. `when` 은 저장만 하고 아직 평가하지 않음) | 1 |
| CORE-05 | 훅과 advice: 커맨드마다 before · after · around 훅과 override. 순서와 소유자가 보이고, 앱이 내려가면 같이 풀린다. 남의 커맨드에 걸려면 `cmd:advise` 권한 | 없음 (명세에 권한 이름 `cmd:advise` 만 있고 `cmd.advise` 메서드는 없음) | 2 |
| CORE-06 | 이벤트 버스를 브리지로 연다. 코어 이벤트(perm · app · mode · agent · fs.changed …)를 구독 권한을 가진 호출자에게 호출자별로 거른다 | 있음 (`events.subscribe` · `events.unsubscribe`, 구독 권한에 따라 호출자별로 거름) | 1 |
| CORE-07 | 저장소: 호출자별 네임스페이스(있음) + 용량 상한 · 키 목록 · 삭제 · 내보내기. 앱을 지울 때 데이터를 남길지 묻는다. 스키마 버전과 마이그레이션 훅 | 일부 (호출자별 네임스페이스 · 값 하나 64 KiB 상한. 앱을 지우면 데이터도 묻지 않고 지움. 키 목록 · 삭제 · 내보내기 메서드와 스키마 버전 · 마이그레이션 훅은 없음) | 1 |
| CORE-08 | 앱 수명: 설치(폴더 · 마켓 · URL) · 갱신 · 제거 · 켜기 · 끄기 · 리비전 · 핫리로드 · 크래시 격리(하나가 죽어도 데스크는 산다) · 실패 이유 보고 | 일부 (마켓 앱 설치 · 갱신 · 되돌리기 · 제거, ADR 0836 · 0912 · 0914. Eris 는 사람이 자기 말로 청한 앱을 갱신 · 제거하고 그 제거는 7일 동안 되돌린다, ADR 0929. 앱마다 어디서 왔는지(기본 · 공식 · 마켓 · Eris 가 만듦 · 개발 폴더)와 지금 버전이 언제 · 왜 들어왔는지를 `app.list` 가 말하고, 설정 › 앱 한 화면에서 켜고 끄기 · 권한 · 갱신 · 되돌리기 · 고정 · 제거를 한다(⇧⌘X), ADR 0930. Eris 가 만든 로컬 앱, ADR 0807. 개발 폴더 · 켜기 · 끄기 · 리비전 · 핫리로드. 한 페이지가 죽어도 데스크는 산다, ADR 0202 · 0429. URL 설치는 없음) | 1 · 2 |
| CORE-09 | 안전 모드와 이등분: `--safe` 는 시스템 앱만 켠다. 연속 크래시 3회면 안전 모드를 제안한다. 앱 이등분으로 범인을 찾는다 | 일부 (`--safe` · `DESK_SAFE` 는 시스템 앱만 켠다. 연속 크래시면 묻지 않고 안전 모드로 뜨고 범인 앱을 격리, ADR 0061 · `crates/desk-boot/src/start.rs`. 앱 이등분은 없음) | 1 · 2 |
| CORE-10 | 로직 앱 호스트: Wasmtime 컴포넌트. WIT `desk:host` 가 브리지 전체를 덮는다. 메모리 · CPU · 시간 상한, 핫리로드, 권한은 매니페스트에서 | 일부 (Wasmtime 컴포넌트 · epoch 시간 상한 · 메모리 상한 · 리로드, ADR 0019. WIT `desk:host` 가 fs 읽기 · 쓰기 · 기록 · 복원, `net.fetch`, `ui.notify`, perm, store, cmd, events, settings, log 를 덮음. `proc` · `audio` · `fs.watch` 는 없음) | 2 |
| CORE-11 | 도구 앱 감독: MCP 프로세스의 시작 · 헬스 · 재시작 · 중지, stdio 와 HTTP 전송, 도구 목록 캐시, 호출마다 권한 검사(폴더 · 호스트). VM 안 실행(ADR 0002)과 VM 없는 기기의 "격리 없음" 모드 | 일부 (`crates/desk-mcp-client`: stdio 와 로컬 Streamable HTTP, ADR 0098 · 0562. 시작 · 재시작 · 중지 감독, 도구는 커맨드로. 격리는 VM 대신 OS 샌드박스, ADR 0505. VM 안 실행은 없음) | 2 |
| CORE-12 | VM: 부팅 · vsock · 허락한 폴더만 virtiofs · 유휴 정지 · 이미지 갱신 · 부팅 시간 예산 | 없음 (`crates/desk-vm` 은 빈 자리. 에이전트가 띄운 프로그램은 OS 샌드박스로 가둔다, ADR 0505) | 2 · 4 |
| CORE-13 | 두뇌 세션을 에이전트마다 하나씩 갖는다. 임대 · 전사 · 오프라인 재개는 세션마다 | 일부 (데스크에 두뇌 하나. Eris 의 대화마다 세션과 임대, ADR 0506 · 0507. 에이전트마다 세션은 없음) | 3 |
| CORE-14 | 도구 라우팅: 두뇌의 `tool.call` 을 로컬 도구 앱 또는 커맨드로 보내고, 권한 검사와 승인을 거쳐 `tool.result` 로 돌려준다 | 있음 (두뇌의 `tool.call` 을 앱 커맨드로 보내고, 되돌리기 어려운 것은 승인을 거쳐 돌려줌, ADR 0088 · 0078) | 3 |
| CORE-15 | 로컬 두뇌 어댑터(Ollama · llama.cpp)가 `specs/brain` 적합성을 통과한다. 두뇌는 설정에서 고르고 오프라인 대체가 된다 | 있음 (Ollama · OpenAI 호환 연결, ADR 0712 · 사람의 Claude Code, ADR 0109 · Codex. Eris 의 두뇌는 데스크가 고르고 오프라인이면 로컬 두뇌가 대신함, ADR 0094 · 0712. 대신할 두뇌가 없으면 턴을 돌려줌, ADR 0902) | 3 |
| CORE-16 | 로그: 구조화(시각 · 호출자 · 레벨 · 메시지), 앱별 채널, 파일 순환, `log.*` 브리지로 읽기, 비밀 마스킹 | 있음 (`crates/desk-core/src/log.rs`: JSON 줄의 `desk.log`, 4 MiB 에서 `desk.log.1` 로 순환, 비밀 가림, `log.tail`) | 1 |
| CORE-17 | 데이터 배치: OS 관례 디렉터리(config · data · cache · logs). 설정은 텍스트 파일(SY-02). 전체 내보내기 · 가져오기 | 있음 (사람이 쓴 것은 데스크 폴더의 YAML, 데스크가 배운 것은 데이터 폴더의 JSON, ADR 0079. 전체 내보내기 · 가져오기는 `desk export` · `desk import`) | 1 |
| CORE-18 | `desk-core` 는 앱 셸 없이 다른 셸(브라우저 스텁 · CLI · 테스트)에서 재사용된다 | 있음 (앱 셸은 Tauri 없이 winit 과 CEF 위의 Rust 바이너리, ADR 0143. 브라우저 스텁 · CLI · 테스트가 같은 코어를 씀) | 1 |

### 셸과 원시 기능 (SYS)

셸(`desktop/desk/shell`)과 `desk-sys` 는 드라이버입니다. 검사는 하지 않고 코어가 허락한 호출만 실행합니다.

| ID | 요구사항 | 현재 | 단계 |
| --- | --- | --- | --- |
| SYS-01 | fs: 원자적 write · notify 기반 watch(디바운스) · 심볼릭 링크와 권한 오류의 오류 코드 | 있음 (#63: 원자적 write · 디바운스 watch · 오류 코드. #55: 코어의 `fs.write` · `fs.watch`) | 1 |
| SYS-02 | proc: 셸 없는 spawn · PTY(portable-pty) · stdin/stdout/stderr 스트림 · 신호 · 환경 · cwd · 좀비 회수 | 있음 (#63: desk-sys `proc`. 터미널 변경: 코어가 `proc.*` 를 처리 — 권한 · 소유 · 이벤트 · off · 회수 때 종료, `core_proc.rs`) | 1 |
| SYS-03 | net: 호스트 allowlist · 범위 밖 리다이렉트 금지 · 타임아웃 · OS 프록시 존중. 스트리밍 바디는 뒤에 | 있음 (코어의 `net.fetch` · `net.connect` 의 TCP 소켓, ADR 0133 · WebSocket · SSE. 호스트 allowlist · 리다이렉트 검사 · 타임아웃 · 프록시와 PAC) | 1 |
| SYS-04 | audio: cpal 캡처 · 장치 선택 · 온디바이스 호출어 · 오디오는 `audio:capture` 권한 아래에서만 브리지로 나간다(ADR 0245) | 있음 (cpal 캡처 · "Hey Eris" 호출어는 기기 안 엔진, ADR 0503 · 기기 안 음성 인식 · 마이크 소리는 `audio:capture` 아래에서 브리지로, 크롬이 모든 캡처를 보이고 멈춤, ADR 0245. 장치 선택은 없음) | 3 |
| SYS-05 | ui 원시: 네이티브 알림 · 파일/폴더 선택 창 · 외부 링크 열기 · 클립보드(1) · 다중 창 · 전체 화면 · 항상 위 · 트레이 · 전역 단축키(4) | 있음 (알림 · `dialog.open` · `dialog.save` · `shell.open`, ADR 0047 · 클립보드 · 창을 OS 로 떼어 냄, ADR 0205 · 트레이 · 전역 단축키 · 모든 앱 위에 뜨는 창, ADR 0120 · `desktop/desk/shell/src` 의 `tray.rs` · `hotkeys.rs` · `float.rs`) | 1 · 4 |
| SYS-06 | 토큰과 비밀은 OS 키체인(Keychain · Credential Manager · libsecret)에만 | 일부 (endue ID 세션, ADR 0239 · DB 비밀번호, ADR 0311 · MCP 서버 비밀, ADR 0564 는 OS 키체인. 커넥터 비밀은 아직 0600 `secrets.json`, ADR 0036. 개발 빌드는 키체인 대신 파일, ADR 0730 의 개발 빌드) | 3 |
| SYS-07 | `endue://` 딥 링크: 로그인 콜백 · 앱 설치 링크 · 커맨드 호출(권한 검사 뒤) | 일부 (`endue://` 의 파일 · 앱 · 커맨드 열기, 버전이 붙은 문법, ADR 0244 · `crates/desk-link`. 로그인은 기기 코드 흐름이라 콜백이 필요 없음, ADR 0111. 앱 설치 링크는 없음) | 3 |
| SYS-08 | 창마다 페이지가 부를 수 있는 셸 커맨드는 최소(Tauri capability 였고, 1단계가 끝난 뒤 `crates/desk-web/src/sender.rs` 의 창별 목록). 코어로 가는 커맨드는 `bridge_call` 하나 | 있음 | 1 |
| SYS-09 | updater: 채널(canary · beta · stable) · 서명 검증 · 재시작 시점 선택 · 롤백 | 있음 (GitHub Release 의 서명한 업그레이드 경로, ADR 0291 · 채널 · 서명 검증 · 롤백 워크플로, ADR 0054. 0.5.0 부터 0.8.1 까지 이 길로 나감) | 1 |
| SYS-10 | `desk-app-surface://` 스킴: 앱 파일 서빙 · CSP · 리비전으로 캐시 무효화 | 있음 | 1 |

### 브리지와 명세 (BR)

`specs/` 가 열림과 닫힘의 경계입니다. 새 기능은 명세에 먼저 적고 `just codegen` 뒤에 구현합니다.

| ID | 요구사항 | 현재 | 단계 |
| --- | --- | --- | --- |
| BR-01 | 네임스페이스 추가: `cmd`(register · unregister · list · invoke · advise) · `settings` · `log` · `dialog` · `clipboard` · `shell.open`(1), `mode` · `events`(1), `agent` · `sync`(3). 각각 권한 어휘를 같이 더한다 | 일부 (`cmd` · `settings` · `log` · `events` · `dialog` · `clipboard` · `shell.open` · `agents` 가 있음. `cmd.advise` · `mode` · `sync` 는 없음) | 1 · 3 |
| BR-02 | 매니페스트 `contributes`: commands · keybindings(`when`) · settings(JSON Schema) · surfaces(있음) · menus · themes · tools · locales · walkthroughs | 일부 (commands · keys · display · files · themes · settings · profiles · paletteProviders · computerVerbs, surfaces. 문자열은 앱의 `messages` 카탈로그, ADR 0250. menus · walkthroughs · 키의 `when` 은 없음) | 1 |
| BR-03 | `activation`: onStartup · onCommand · onSurface · onEvent · onMode. 안 쓰는 앱은 뜨지 않는다 | 일부 (파일 앱 autoload, ADR 0046 · 안 보이는 표면은 내리고 상태를 남김, ADR 0070 · 0134. 활성화 이벤트(`activation`)는 없음) | 1 |
| BR-04 | `engines.desk` 범위와 `dependencies`(다른 앱 id@range). validate 가 둘 다 검사한다 | 일부 (마켓 항목의 `engines.desk` 를 SemVer 로 맞춰 돌릴 수 있는 것만 권함, ADR 0910. 매니페스트에는 `engines` · `dependencies` 가 없음) | 2 |
| BR-05 | kind 추가: `theme`(토큰만) · `pack`(앱 묶음 + 설정 = 모드 템플릿) · `agent`(AG-01). `provides` 로 역할(`role:palette` · `role:settings-ui` …)을 선언하고 설정에서 역할의 제공자를 고른다 | 일부 (kind `theme` · `design-system` · `pack` · `connector` · `view` · `library` · `native`. `provides` 로 역할을 선언하고 `desk.roles` 설정에서 제공자를 고름, ADR 0104. kind `agent` 는 없음) | 2 |
| BR-06 | 권한 어휘 확장: `cmd:invoke`(ids glob) · `cmd:advise` · `clipboard:read` · `clipboard:write` · `dialog` · `shell:open` · `settings:read`(남의 키) · `events:subscribe`(1), `agent:*`(3) | 있음 (권한 40종: `cmd:invoke` · `cmd:advise` · `clipboard:read` · `clipboard:write` · `shell:open` · `settings:read` · `events:subscribe` · `agents:manage` 등. `dialog` 는 사람이 직접 고르는 창이라 권한이 필요 없음) | 1 · 3 |
| BR-07 | 브라우저 어댑터 동등성: `browserStub` 이 모든 메서드를 알고, 브라우저 빌드가 앱 셸 없이 데스크를 띄운다(메모리 fs · 가짜 proc) | 일부 (`browserStub` 은 설정한 메서드에만 답하고 나머지는 `unsupported`. `pnpm dev` 가 그 위에 셸을 띄움) | 1 |
| BR-08 | 벡터와 codegen 유지. 메서드 · 이벤트 · 권한 · 매니페스트 레퍼런스를 명세에서 생성해 문서 사이트에 올린다 | 일부 (codegen · `just docs-api` 가 명세에서 레퍼런스를 생성, `scripts/spec-docs.mjs`. 문서 사이트 설정은 아직 이 저장소에 없음, `docs/site/README.md`) | 1 |
| BR-09 | v1 경로: `deprecated` 표시 · 호환 표 · 제거 한 버전 전 경고(ADR 0004) | 없음 | 2 |

### 웹 런타임 (RT)

런타임은 창 관리자입니다. 셸 UI 의 모양은 이슈 #21 이 정하고, 여기서는 그 위에 있어야 할 기능을 적습니다.

| ID | 요구사항 | 현재 | 단계 |
| --- | --- | --- | --- |
| RT-01 | 셸 UI(#21): 모드 · 데스크톱 1–4 · 에이전트/스페이스 바 · Eris · 상태 레일 · 아래 가장자리 · 모드가 못 옮기는 시스템 레이어 · ⌘N · 분할 · 키 재바인딩 | 있음 (CEF 데스크와 wgpu 컴포지터, 셸은 컴포지터가 놓는 시스템 표면, ADR 0143 · 0160 · 0205. 이름 붙인 데스크톱 목록, ADR 0117 · 에이전트 바 · 말하기 줄과 섬, ADR 0254 · 0832 · 레일 · 키 재바인딩. 아래 가장자리의 독은 없애고 런처가 앱을 연다, ADR 0217) | 1 |
| RT-02 | 표면 모델: pane 트리(분할 · 탭 · 플로팅 · 오버레이) · 포커스 링 · 표면 간 드래그 · 크기 제약 · 데스크톱 간 이동 · 이름 붙인 레이아웃 저장 · 복원 | 있음 (탭 · 떠 있는 창 · 칸 분할 · 표면 간 드래그 · 데스크톱 사이 이동 · 바둑판과 계단 정렬, ADR 0116 · `desk.session` 복원) | 1 |
| RT-03 | 커맨드 팔레트: 모든 커맨드를 이름 · 설명 · 키로 검색, 최근 · 빈도 정렬, 인자 입력(completing-read), 앱이 공급자(파일 · 설정 · 앱 …)를 더한다 | 있음 (`desk.palette`: 이름 · 설명 · 키 검색, 최근 순, `desk.palette.pick`(completing-read). 앱이 `paletteProviders` 로 공급자를 더함) | 1 |
| RT-04 | 키맵 계층: 전역 < 모드 < 표면 < 앱-로컬. `when` 문맥식(포커스 표면 · 모드 · 플랫폼 · 설정) · 키 시퀀스(prefix) · 충돌 표시 · 사용자 바인딩은 텍스트 파일 | 일부 (계층 · 키 시퀀스 · 충돌을 드러내 풂, ADR 0118 · 사용자 바인딩은 `~/.desk/keys.yaml`, ADR 0079. `when` 식은 없음) | 1 |
| RT-05 | 키 힌트: prefix 뒤 멈추면 다음 키 목록, 팔레트와 메뉴에 현재 키 표시 | 있음 (prefix 뒤 다음 키 목록, `packages/runtime/src/sequences/which-key.ts` · ADR 0118. 팔레트에 현재 키 표시) | 2 |
| RT-06 | describe: 키 · 커맨드 · 앱 · 권한 · 설정 아무거나 "이게 뭐야" — 문서 · 제공자 · 현재 바인딩 · 최근 호출 | 있음 (`desk.describe` 는 런타임이 답하고 CLI 는 `cmd.invoke` 로 묻는다, ADR 0075) | 2 |
| RT-07 | 모드: 앱 집합 + 설정 + 레이아웃 + 키맵. 전환은 커맨드, 저장은 텍스트 파일, 기본값은 pack 에서 온다. 모드 안의 변경은 그 모드에만 남는다 | 일부 (모드는 프로필: 앱 집합 + 설정(데스크톱과 배치는 `desk.shell` 설정), 전환은 커맨드, 저장은 `~/.desk/profiles/<id>.yaml`, ADR 0079 · 기본값은 pack, ADR 0108. 프로필마다 키맵은 없음) | 1 |
| RT-08 | 설정 UI: 스키마에서 생성, 검색, 범위 표시, 즉시 적용, "파일로 열기" | 있음 (설정 창: 선언한 행은 `contributes.settings` 에서 생성, 팔레트에서 찾기, 즉시 적용, `init.yaml` 열기, `packages/runtime/src/settings-ui/`. 범위 표시는 없음) | 1 |
| RT-09 | 테마: 토큰 기반 밝음 · 어두움 · 고대비, 시스템 따라가기, 테마 앱, iframe 에 CSS 변수로 주입 | 있음 (endue.ai/design 의 Ink · Stone · 고대비 · 시스템 따라가기 · 테마 앱과 테마 마켓, ADR 0056 · 0060. 프레임에 `--desk-*`) | 1 · 2 |
| RT-10 | 알림 센터: `ui.notify` 수신 · 레벨 · 행동 버튼 · 기록 · 방해 금지 | 있음 (알림 센터 `packages/runtime/src/notify-centre/`: 수준 · 방해 금지 · 기록 · 행동 버튼) | 1 |
| RT-11 | 입력 라우팅: 키보드 · 포인터 · 음성 · 에이전트가 같은 커맨드 큐로. IME · 포커스 트랩 · 표면 간 탭 이동 | 있음 (모든 입력이 같은 커맨드 레지스트리로. 컴포지터가 입력을 받아 데스크의 키맵을 먼저 묻는다, ADR 0150 · 한글 IME, `desktop/desk/shell/src/composed_key.rs` · 표면 간 포커스 이동 `desk.display.focus-next` · `focus-previous`) | 1 |
| RT-12 | 접근성: 키보드만으로 전부, 스크린 리더(이름 · aria-live), 동작 줄이기, 글자 배율, 양쪽 테마 대비 테스트 | 일부 (양쪽 테마 대비 검사 · 동작 줄이기 · 강제 색상 · 컴포지터의 접근성 트리, `crates/desk-compositor/src/a11y`. 글자 배율은 없음) | 1 |
| RT-13 | 국제화: 런타임과 시스템 앱 문자열 번들(en · ko · ja · zh · fr · de), 앱 `locales`, 날짜 · 숫자 로케일 | 있음 (런타임 · 셸 · 앱의 `messages` 카탈로그, en · ko · ja · zh · fr · de, ADR 0250 · 0276 · 0458) | 2 |
| RT-14 | 앱 호스트: 활성화 이벤트 · 표면별 오류 경계(죽은 표면만 "다시 열기") · 메모리 압박 때 안 보이는 표면 내리기 · 메시지 묶음 | 일부 (멈춘 데스크 페이지는 다시 띄우고, CEF 가 부른 메서드의 패닉은 그 페이지만 잃음, ADR 0202 · 0429 · 안 보이는 표면은 내림, ADR 0070 · 0134. 활성화 이벤트 · 메시지 묶음은 없음) | 1 |
| RT-15 | 오프라인: 두뇌 연결 상태가 레일에 보이고, 로컬 커맨드는 모두 그대로 동작한다 | 있음 (레일의 두뇌 상태 · 오프라인 문장 · 오프라인이면 로컬 두뇌가 대신함, ADR 0094 · 0712) | 1 |
| RT-16 | 성능 예산: 두 번째 실행 1.2초 · 입력→화면 16ms · 유휴 메모리 상한 · 표면 100개. 첫 릴리스 측정값을 기준으로 고정 | 일부 (`just perf-opening` 과 `e2e/perf/budgets.json` · `just perf-motion`, ADR 0208. 표면 100개 예산은 없음. 예산을 넘는 열린 이슈 #1582 · #1583 · #1584) | 1 · 4 |
| RT-17 | 3D 컴포지터(Three.js): 2D 와 같은 렌더 트리, WebGL 없으면 2D, 동작 줄이기 존중 | 없음 (Three.js 3D 는 없음. 컴포지터는 wgpu 2D, ADR 0140 · 0205) | 4 |
| RT-18 | 다중 창: 표면을 OS 창으로 떼어 낸다 | 있음 (창을 OS 창으로 떼어 내고 다시 붙인다, ADR 0205) | 4 |
| RT-19 | 상태 검사기: 렌더 트리 · 레이아웃 · 커맨드 큐 · 이벤트를 보는 개발자 표면 | 있음 (`desk.inspector` 앱 · CLI `desk inspect`) | 2 |

### 기본 패키지 (PKG)

| ID | 요구사항 | 현재 | 단계 |
| --- | --- | --- | --- |
| PKG-01 | crate 분리: `desk-core` 는 커널만. `desk-market`(인덱스 · 서명 검증 · 설치) · `desk-sync`(endue ID · 동기화) · `desk-agent`(에이전트 런타임 · 도구 라우팅)는 따로 두고 코어는 트레이트로만 안다 | 일부 (`desk-*` crate 42개. 마켓 · 동기화 · 에이전트 런타임은 아직 `desk-core` 안) | 2 · 3 |
| PKG-02 | `desk` CLI: `dev` · `app new` · `app validate` · `app pack` · `app publish` · `cmd list` · `cmd run` · `perm list` · `perm revoke` · `log tail` · `doctor` · `brain ping` · `state export` · `state import`. AI 와 스크립트의 손 | 일부 (`desk` CLI: cmd · app · market · perm · describe · inspect · update · theme · doctor · export · import · fs · log · undo · open · ask · mcp 등, `crates/desk-cli/src/usage.rs`. `dev` · `app new` · `app pack` · `app publish` · `brain ping` 은 없음) | 1 · 2 |
| PKG-03 | 로컬 IPC: 실행 중 데스크와 CLI 사이 유닉스 소켓 / named pipe. 같은 사용자만, 봉투는 브리지 그대로, 권한은 CLI 호출자로 | 일부 (같은 사용자 로컬 소켓 `desk.sock`, 봉투는 브리지 그대로, 호출자 `cli`, ADR 0030. 유닉스만이고 Windows named pipe 는 없음) | 1 |
| PKG-04 | `@endue-ai/app-sdk`: UI(있음) + 로직(WIT 바인딩 · Rust/TS 템플릿) + 도구(MCP 매니페스트 헬퍼) + `commands.register` · `keybindings` · `settings` · `i18n.t` · `theme.tokens` + 테스트 하네스 확장 | 일부 (UI SDK · `ctx.messages` · 테스트 하네스. 로직은 Rust 템플릿만, 도구(MCP 매니페스트) 헬퍼는 없음) | 1 · 2 |
| PKG-05 | `@endue-ai/ui`: 토큰(있음) + CSS 시트 + 프레임워크 없는 웹 컴포넌트 소수(button · input · list · dialog · menu · toast). iframe 안에서 import map 으로 쓴다 | 있음 (#72: `tokens.css` · desk-button · input · list · dialog · menu · toast, import map 으로) | 1 |
| PKG-06 | `@endue-ai/bridge`: cef · browser 어댑터(있음, tauri 어댑터는 1단계가 끝나며 지움) + 소켓 어댑터, 메서드 메타(문서 · 권한) 노출 | 일부 (cef · browser 어댑터. 소켓 어댑터와 메서드 메타는 없음) | 1 |
| PKG-07 | `@endue-ai/create-app`: `pnpm create @endue-ai/app` — ui · logic(rust · ts) · tool(ts · python) · theme · pack 템플릿, 테스트와 validate 포함 | 일부 (ui · logic(Rust) · connector(Rust) · view · policy · theme 템플릿과 `--preset visualization`. TS 로직 · 도구 · pack 템플릿은 없고 npm 에 아직 게시하지 않음) | 2 |
| PKG-08 | `@endue-ai/runtime` 은 앱과 함께(ADR 0003) 배포되고, 브라우저 진입점을 따로 갖는다 | 있음 (런타임 번들은 앱에 실려 함께 나감, ADR 0003. 브라우저 진입점은 `pnpm dev`) | 1 |

### 시스템 앱 (SYSP)

데스크가 돌려면 역할마다 제공자가 하나 있어야 합니다. endue 가 싣는 기본 제공자가 아래 목록이고, 전부 커뮤니티 앱과 같은 형식이며 `provides` 역할(BR-05)로 갈아끼울 수 있습니다. 셸의 에이전트 바 · 레일 · 말하기 줄은 런타임 코드이고, 그 자리는 역할로 앱에 넘길 수 있습니다(ADR 0026 · 0028 · 0104). Eris 를 하나로 합칠지는 ADR 0027 이 아직 제안입니다.

| 앱 | 역할 | 기여 | 현재 | 단계 |
| --- | --- | --- | --- | --- |
| `eris` | 비서. 소울 텍스트 · 구체 · 대화 · 모든 커맨드 호출(AG-10) | `brain:converse` · 커맨드 `eris.*` | 있음 (`apps/eris`: 지금 · 대화 · 섬, ADR 0832 · 0846. 셸의 말하기 줄에도 Eris 가 따로 있음, ADR 0254 · 0570. 하나로 합칠지는 ADR 0027, 제안) | 1 |
| `agents`(옛 `sidebar`) | 왼쪽 바: 에이전트 · 스페이스 | `agent:*` · 표면 left | 있음 (셸의 에이전트 바, 역할 `role:agents` 로 앱에 넘길 수 있음, ADR 0104 · `endue.agents` 카드, ADR 0112) | 1 |
| `rail`(옛 `toolbar`) | 오른쪽 상태 레일: 연결 · 두뇌 · 작업 | 표면 right | 일부 (셸의 레일은 런타임 코드, 역할 `role:rail`, ADR 0104. `apps/toolbar` 의 서랍은 다섯 모드가 모두 끈다, §기본 앱의 미정) | 1 |
| `dock` | 저장한 레이아웃 · 실행 중 작업 | 표면 bottom | 없음 (데스크는 독을 싣지 않고 런처가 앱을 연다, ADR 0217. 역할 `role:dock` 은 남아 앱이 채울 수 있음) | 1 |
| `modes` | 모드 전환 · 저장 · pack 적용 (RT-07) | `mode.*` · 커맨드 `mode.*` | 있음 (`desk.profiles` · `desk.shell` 의 다섯 모드 · pack 적용, ADR 0108) | 1 |
| `onboarding` | 첫 실행 장면 1–10 · walkthrough | `audio:capture` · 표면 overlay | 일부 (첫 실행은 데스크의 말로 말하고 사람의 말을 들음, ADR 0446 의 첫 실행. walkthrough 는 없음) | 1 |
| `palette` | 커맨드 팔레트 (RT-03) · 역할 `role:palette` | `cmd:invoke *` · 표면 overlay | 있음 (`desk.palette`, `provides: role:palette`, ADR 0104) | 1 |
| `settings` | 설정 UI (RT-08) · 역할 `role:settings-ui` | `settings:read` · 표면 center | 있음 (런타임의 설정 창, `packages/runtime/src/settings-ui/`. 역할 `role:settings-ui` 로 앱에 넘길 수 있음, ADR 0104) | 1 |
| `keybindings` | 키 편집 · 충돌 · 키 힌트 (RT-04 · 05) | 키맵 파일 쓰기 | 있음 (재바인딩 화면 · 키 힌트 · 충돌을 사람의 말로, ADR 0118 · 0191 · 키맵 파일 `~/.desk/keys.yaml`, ADR 0079) | 1 · 2 |
| `apps` | 설치됨 · 마켓 · 업데이트 · 권한 보기 · 안전 모드 | `app:manage` · 마켓 | 일부 (`apps` 앱은 없고, 런처, ADR 0866 · 0217 와 Settings › Market 이 설치됨 · 마켓 · 업데이트 · 권한을 맡음. 안전 모드는 시작 플래그, CORE-09) | 1 · 2 |
| `permissions` | 모든 grant 목록 · 회수 · `perm.request` 의 사람 쪽 창 · 역할 `role:prompter` | `perm.*` | 있음 (`endue.permissions`: grant 목록 · 회수 · 프롬프트 창, 코어의 `perm.list` · `perm.answer`) | 1 |
| `notifications` | 알림 센터 (RT-10) · 역할 `role:notifier` | `ui.notify` 수신 | 일부 (알림 센터는 런타임의 `notify-centre`. 역할 `role:notifier` 는 없음) | 1 |
| `messages` | `*Messages*`: 로그 · 오류 · 최근 커맨드 | `log.*` | 일부 (`desk.log` · `log.tail` · 상태 검사기 `desk.inspector`. `*Messages*` 표면은 없음) | 1 |
| `theme-endue` | 기본 테마 밝음 · 어두움 | kind `theme` | 있음 (Ink · Stone 은 `desk.theme`. kind `theme` 앱 `theme-*` 다섯은 설치형) | 1 |
| `help` | describe (RT-06) · 단축키 치트시트 · walkthrough 목록 | `cmd.list` · 키맵 읽기 | 일부 (`desk.describe`, ADR 0075 · 키 힌트. 단축키 치트시트 · walkthrough 목록 표면은 없음) | 2 |
| `files` | 허락한 폴더 보기(dired): 열기 · 드래그 · 감시 | `fs:read` · `dialog` | 있음 (`desk.files` 정책 · `endue.explorer`: 트리 · 열기 · 감시 · 드래그 · 이름 바꾸기 · 복사 · 휴지통과 되돌리기, ADR 0125 · `dialog.open`) | 2 |
| `terminal` | PTY 표면(term) | `proc:spawn` pty | 있음 (`endue.terminal`, 에뮬레이터 ADR 0037 · 알림 ADR 0113 · 칸 ADR 0249) | 2 |
| `scratch` | 빈 텍스트 표면, 저장 안 해도 남음 | store | 없음 | 2 |
| `account` | endue ID 로그인 · 상태 · 동기화 (SYNC) | `sync.*` | 일부 (endue ID 로그인 · 상태, ADR 0111 · 계정 설정, ADR 0130. 동기화는 없음) | 3 |

### 기본 앱 (BASE)

`apps/` 의 86개 폴더를 둘로 나눕니다(2026-12-23 에 정함). **기본** 53개는 설치 파일에 실려 첫날부터 있고, 끌 수는 있어도 받을 일은 없습니다. **설치형** 32개는 설치 파일을 떠나, 이 릴리스가 서명한 공식 앱 목록에서 필요할 때 받습니다(ADR 0860 · 0861). 그 밖의 앱은 마켓에서 옵니다(MKT). 한 폴더는 한 곳에만 있습니다.

| 나눔 | 수 | 무엇 |
| --- | --- | --- |
| 기본 · 데스크 뼈대 | 25 | 정책 앱 12, 라이브러리 2, 데스크가 서는 데 쓰는 앱 11 |
| 기본 · Eris 의 손 | 10 | Eris 가 컴퓨터 · 웹 · 파일 · 셸에서 일하는 데 쓰는 앱 |
| 기본 · 일상 | 9 | 메모 · 일정 · 메일 · 채팅 · GitHub · Git · 하루 |
| 기본 · 뷰어 | 9 | 활동별 파일 앱(ADR 0042 · 0043 · 0044 · 0045) |
| 설치형 · 첫 물결 | 21 | `scripts/release-apps.json` 의 공식 앱 |
| 설치형 · 둘째 물결 | 1 | 다음에 그 목록에 오를 앱 |
| 설치형 · 셋째 물결 | 10 | 테마 · 디자인 시스템 · 커넥터 · pack |
| 미정 | 1 | `toolbar` |

설치형 앱이 설치 파일을 정말 떠나는 것은 릴리스가 그 앱에 `installer: false` 를 적을 때입니다(`scripts/release-apps.json`). #1979(ADR 0939)부터 첫 물결의 앞 16종 가운데 Ports · Traffic 을 뺀 14종(`endue.docker` ~ `endue.system-map`)이 `installer: false` 라서, 릴리스 패키지에는 실리지 않고 `release.json` 의 서명된 번들로 나갑니다. 앱은 디딤돌(`carryFrom`)의 데스크가 그 앱이 요청하는 권한을 이미 모두 가졌을 때에만 설치 파일을 떠납니다. Ports · Traffic 은 0.8.1 데스크가 갖지 않던 `cmd:invoke` 를 요청해서, 나중에 더한 5종(Git Studio · Replay · Mac windows · Usage · Chat digest), 둘째 · 셋째 물결과 함께 아직 설치 파일에 실립니다. 셋째 물결 가운데 테마 5종과 디자인 시스템 3종은 #2003 부터 목록에 올라 공식 카탈로그에 이름이 들어가지만, `installer: false` 가 아니라서 설치 파일에 그대로 실립니다. 명령이 없어 Eris 가 제안하는 앱은 아닙니다. Social 은 Eris 가 사람들이 하는 말로 찾아내지 못해서(#2008), GitHub pack 은 데스크 자신의 id(`desk.`)라서(#2007) 아직 목록에 없습니다. 업데이트가 공식 앱을 옮겨 싣는 첫 빌드(디딤돌, `carryFrom`)는 0.8.1 이고, 앱을 싣는 릴리스의 `minFrom` 은 그 아래로 내려가지 않습니다. 개발 빌드와 앱 e2e 번들은 모든 앱을 그대로 싣습니다.

#### 기본 · 데스크 뼈대 (25)

| 앱 | id | 종류 | 역할 |
| --- | --- | --- | --- |
| `buffers` | `desk.buffers` | policy | 버퍼 목록: 전환, 저장 안 한 변경이 있으면 묻고 닫기, 닫은 뒤 보일 것 |
| `customize` | `desk.customize` | policy | 모든 앱 페이지에 사람이 고른 스타일과 스크립트를 얹는다(ADR 0398) |
| `design` | `desk.design` | policy | 데스크의 컴포넌트가 따르는 디자인 시스템: endue 디자인 시스템이나 설치한 디자인 시스템 앱 |
| `display` | `desk.display` | policy | 새 표면이 어디에 얼마나 크게 뜨고 포커스를 가져가는가 |
| `files` | `desk.files` | policy | 어느 앱이 어느 파일을 여는가, 최근 파일, 저장, 디스크에서 바뀐 파일 |
| `login` | `desk.login` | policy | 로그인할 때 endue 가 뜨는가(ADR 0225) |
| `market` | `desk.market` | policy | 마켓이 어디서 읽는가: `desk.market.indexes`(MKT-06) |
| `notify` | `desk.notify` | policy | 알림이 수준마다 머무는 시간, 방해 금지, 기록의 양 |
| `profiles` | `desk.profiles` | policy | 프로필: 앱 집합과 설정을 한 번에 바꾼다(RT-07) |
| `session` | `desk.session` | policy | 마지막 종료 때의 데스크로 돌려놓는다: 배치 · 연 파일 · 쓰던 표면(RT-02) |
| `shell` | `desk.shell` | policy | 셸의 정책: 프로필의 데스크탑과 그 배치, 데스크탑을 바꾸는 키, 다섯 모드 |
| `theme` | `desk.theme` | policy | endue.ai/design 의 테마(Ink · Stone), 고대비, 동작 줄이기, 또는 설치한 테마 |
| `formats` | `endue.formats` | library | 파일 앱들이 같이 쓰는 포맷 리더 · 디코더 한 벌(codecs · 7z · RAR · DjVu · PC 디스크 · Apple 디스크 · SquashFS/WIM). 진입점 · 표면 · 권한이 없고 끌 수 없으며, 가져다 쓰는 앱의 프레임(이나 워커)에서 그 앱의 권한으로 돈다. `@endue-ai/formats/` import map 으로 가져온다(`archives` · `reader`) |
| `owners` | `endue.owners` | library | 다른 앱이 프로세스의 주인을 묻는다: 폴더 · 프로젝트 · 브랜치, 무엇이 띄웠는가 |
| `eris` | `endue.eris` | ui | 비서: 상태 자세, 대화, 코어가 지키는 모든 대화(AG-10) |
| `onboarding` | `endue.onboarding` | ui | 첫 실행: Eris 가 와서 인사하고, 로그인하고, 데스크를 켜고, 에이전트를 데려온다 |
| `launcher` | `endue.launcher` | ui | 앱을 찾아 연다, 최근 앱 먼저. 받을 수 있는 공식 앱도 보인다(ADR 0866) |
| `palette` | `desk.palette` | ui | 앱 · 앱의 데이터 · 커맨드, 이 컴퓨터의 파일과 앱을 찾는다(RT-03) |
| `permissions` | `endue.permissions` | ui | 호출자가 권한을 청할 때 모든 것 앞에서 사람에게 묻는다. grant 목록과 회수 |
| `fleet` | `desk.fleet` | ui | 에이전트의 관제실: 먼저 봐야 할 것, 실행마다 무엇을 하는가(ADR 0100 · 0542 · 0543 · 0544) |
| `universal` | `desk.universal` | ui | 유니버설 뷰를 열고 만든다: 인라인 데이터 · 파일 · 폴더 · URL · 다른 앱 · 데스크의 색인 |
| `views` | `desk.views` | ui | 뷰 엔진: 뷰 파일을 열고, 연결된 소스에 묶어, 항목을 실시간으로 그린다 |
| `item` | `desk.item` | view | endue 의 항목 하나: 팔레트의 "endue 에서 열기" 가 보이는 것 |
| `today` | `desk.today` | view | 오늘 한눈에: 오늘 일정, 마감인 할 일, 안 읽은 메시지, 최근 메모, 열린 GitHub 일 |
| `sidebar` | `endue.sidebar` | ui | 설치한 앱 목록과 켜고 끄기 (관리는 설정 › 앱, ⇧⌘X, ADR 0930) |

#### 기본 · Eris 의 손 (10)

| 앱 | id | 역할 |
| --- | --- | --- |
| `computer` | `endue.computer` | Eris 가 컴퓨터를 쓴다(ADR 0123): 화면을 읽고 앱을 다루는 도구, 입력은 승인을 거친다 |
| `browser` | `endue.browser` | 데스크 창 안의 웹: 주소 칸 아래 살아 있는 페이지, 뒤로 · 앞으로 · 새로 고침 · 멈춤(ADR 0216) |
| `system` | `endue.system` | 컴퓨터 자체: 소리 · 음소거 · 출력, 재생 중인 것, 밝음과 어두움(ADR 0470 · 0471 · 0660) |
| `shortcuts` | `endue.shortcuts` | Eris 가 돌려도 되는 macOS 단축어와 바로 도는지 기다리는지(ADR 0640) |
| `memory` | `endue.memory` | Eris 가 사람에 대해 아는 것, 이 컴퓨터에 둔다: 기억하는 사실과 선호(ADR 0095) |
| `routines` | `endue.routines` | Eris 가 혼자 하는 일: 데스크가 도는 동안 정한 시간에 도는 루틴(ADR 0500) |
| `agents` | `endue.agents` | 모든 에이전트를 카드로: endue AI 의 에이전트와 이 컴퓨터의 에이전트 프로그램 |
| `local-agents` | `endue.local-agents` | 이 컴퓨터에 설치된 에이전트 프로그램과 그 세션 |
| `explorer` | `endue.explorer` | 사람이 허락한 폴더를 트리로 보이고, 파일을 데스크가 정한 앱으로 열고, 디스크의 변경을 따른다 |
| `terminal` | `endue.terminal` | 코어가 돌리는 의사 터미널의 셸: 한 표면에 여러 터미널, 데스크의 테마(ADR 0037) |

#### 기본 · 일상 (9)

| 앱 | id | 역할 |
| --- | --- | --- |
| `notes` | `endue.notes` | 마크다운 · 텍스트 파일을 열어 저장하고 다시 읽는다, 디스크의 변경을 따른다 |
| `calendar` | `endue.calendar` | iCalendar(RFC 5545) 파일을 월 · 주 · 일 · 목록으로: 반복 일정 · 시간대 · 알림(장면 6) |
| `mail` | `endue.mail` | 데스크 색인의 메일을 메일함의 스레드로, 메시지와 회의 초대를 읽는다(장면 7) |
| `mail-accounts` | `endue.mail-accounts` | 커넥터: endue 계정에 연결한 메일 계정의 받은 편지함 · 보낸 편지함, Mail 에 |
| `chat` | `endue.chat` | 데스크의 커넥터가 들여온 모든 채팅 서비스를 한 곳에 |
| `chat-accounts` | `endue.chat-accounts` | 커넥터: endue 계정에 연결한 채팅 계정, Chat 에 |
| `github` | `desk.github` | 커넥터: GitHub 일을 할 일로, 맡은 이슈 · 리뷰를 기다리는 PR · 내 PR |
| `git` | `endue.git` | 키보드 중심 Git 표면: 상태 · 스테이징 · 커밋 · 로그 그래프 · diff. 모든 동작이 커맨드. 요구사항은 `git-app-requirements.md` |
| `day` | `endue.day` | 하루를 담은 작은 카드: 데스크 색인의 오늘 일정과 겹침, 해야 할 것 |

#### 기본 · 뷰어 (9)

| 앱 | id | 역할 |
| --- | --- | --- |
| `docs` | `endue.docs` | 워드 문서를 한 페이지 뷰로: Word(docx · doc) · ODF · RTF · HWPX · HWP 5.0 · AbiWord 는 서식 그대로, WordPerfect/Works 는 텍스트, Pages 는 미리보기, Google Docs 는 바로가기. 개요 · 주석 · 찾기, 링크는 `shell.open` 으로. 한 문서 모델과 자체 리더, 범위 읽기 · `<desk-progress>` · 8 MiB 넘는 파일은 워커 |
| `sheets` | `endue.sheets` | 스프레드시트를 한 그리드로: Excel(xlsx · xls · xlsb) · Numbers · ODS · CSV/TSV(구분자 · 인코딩 자동, EUC-KR 포함) · DIF · SYLK · Lotus · Quattro · Google Sheets 바로가기. 시트 탭 · 수식 바 · 찾기. SheetJS 를 vendoring(ADR 0043). 큰 통합 문서는 범위 읽기와 워커 파싱, `<desk-progress>` 와 취소 |
| `slides` | `endue.slides` | 프레젠테이션을 한 뷰어로: PowerPoint(pptx · ppt, 둘 다 보이는 그대로) · ODP · Keynote(미리보기) · Google Slides 바로가기. 썸네일 레일 · 발표자 노트 · 재생 모드, pptx · ODP 의 링크는 `shell.open` 으로, 슬라이드 이동은 덱 안에서. 범위 읽기 · `<desk-progress>` · 8 MiB 넘는 파일은 워커 |
| `reader` | `endue.reader` | PDF · 전자책 · 만화를 한 리더로: PDF(pdf.js vendoring, ADR 0042) · XPS · EPUB · MOBI/KF8 · FB2 · CBZ/CBT, `endue.formats` 로 CBR · CB7 · DjVu. 목차 · 검색 · 북마크 · 노트, 링크는 `shell.open` 으로. 큰 PDF 는 필요한 범위만 읽고, 디코딩은 워커, `<desk-progress>` 와 취소 |
| `images` | `endue.images` | 이미지를 한 뷰어로: 웹 포맷 · HEIC · JPEG XL · TIFF(WebKit 이 해독하는 곳에서) · 자체 디코더(TGA · Netpbm · QOI · DDS · HDR · EXR · ICNS · KTX · DICOM · FITS · NIfTI) · RAW 내장 미리보기. 확대 · EXIF · 폴더 넘기기 · 비교. 범위 읽기 · `<desk-progress>` · 8 MiB 넘는 파일은 워커에서 해독 |
| `player` | `endue.player` | 영상 · 음성을 한 플레이어로: `fs.url` 스트리밍(ADR 0041), WebKit 이 못 트는 컨테이너는 코덱 정보, MIDI · AU 는 앱이 직접 재생. 자막(SRT · VTT · ASS · SAMI 등) · 재생목록 · 이어 보기 |
| `data` | `endue.data` | 구조화 데이터 · 설정 파일을 트리와 원문으로: JSON 계열 · YAML · TOML · XML · plist · INI · properties · dotenv · HCL · MessagePack · CBOR · BSON. 검색 · JSON Schema 검증 · 비밀 값 가림. 1 MiB 넘는 파일은 워커가 파싱 · 검색 · 검증하고 화면엔 가린 줄만 보낸다 |
| `archives` | `endue.archives` | 압축 · 패키지 · 디스크 이미지를 한 트리로: ZIP 계열 · tar(gzip · bzip2 · xz · zstd · LZ4) · 7z · RAR 4/5 · ISO · deb · rpm · gem · pkg · cab, 디스크 이미지(MBR · GPT · VHD · VHDX · VMDK · QCOW2 안의 FAT · exFAT · ext · NTFS, DMG 안의 HFS+ · APFS, SquashFS · Snap · AppImage, WIM)는 파티션과 파일까지. 미리보기와 안전한 풀기(zip-slip 차단). ARJ · LHA · MSI 는 목록만, torrent 는 상세 정보. 디코더는 `endue.formats`, 범위 읽기(ADR 0041) · `<desk-progress>` |
| `web` | `endue.web` | 저장한 웹 페이지 · 웹 아카이브 · 링크 파일 · 피드를 안전하게: allowlist sanitizer 를 거쳐 shadow root 에(ADR 0044), MHTML · webarchive · WARC · MAFF, url · webloc · desktop · lnk 는 카드, RSS · Atom · OPML. 스크립트는 돌지 않고 네트워크는 쓰지 않는다. 바깥 링크는 `shell.open` 으로 브라우저에. 8 MB 넘는 페이지 · 아카이브는 워커에서 읽고, 큰 페이지는 조각으로 그린다 |

#### 설치형 · 첫 물결 (21)

`scripts/release-apps.json` 의 앱입니다. 묶음은 그 파일의 `groups` 로, 마켓의 검토가 한 번에 보이는 단위입니다(ADR 0863 · 0865).

| 앱 | id | 묶음 | 역할 |
| --- | --- | --- | --- |
| `docker` | `endue.docker` | `dev-tools` | 컨테이너 관리 표면: 컨테이너 · Compose · 이미지 · 볼륨 · 네트워크, 따라가는 로그 · 상세 · 셸 · 정리 · 실패 알림. 모든 동작이 커맨드. 요구사항은 `docker-app-requirements.md`, CLI 를 쓰는 이유는 ADR 0039 |
| `docker-studio` | `endue.docker-studio` | `dev-tools` | Docker 엔진의 그래픽 클라이언트: 자원 사용과 손볼 것의 실시간 대시보드, 컨테이너 |
| `database` | `endue.database` | `dev-tools` | PostgreSQL · MySQL / MariaDB · SQLite 클라이언트: 연결 · 탐색기 · SQL 콘솔 · 결과 · 데이터 편집 · 가져오기 · 내보내기 · 읽기 전용과 운영 DB 보호. PostgreSQL 은 코어의 세션으로 프로그램 없이(`db.*`, ADR 0281), 다른 엔진은 공식 CLI 를 셸 없이(ADR 0038). 요구사항은 `database-app-requirements.md` |
| `api-studio` | `endue.api-studio` | `dev-tools` | HTTP 요청을 만들고 보내고 시험하는 클라이언트. 컬렉션은 평범한 파일의 폴더 |
| `projects` | `endue.projects` | — | 데스크 색인의 할 일 커넥터들이 가진 할 일을 한 목록으로 |
| `ports` | `endue.ports` | `dev-tools` | 이 컴퓨터가 듣는 모든 포트와 그 주인을 레이더나 목록으로 |
| `network` | `endue.network` | `dev-tools` | 우리 집 네트워크 표면: 사설 대역에 누가 있는지, 얼마나 안전한지, Wi-Fi 가 왜 느린지, 오가는 기기의 일지와 알림. 관리자라고 답한 네트워크만 훑는다. 요구사항은 `network-app-requirements.md`, 이유는 ADR 0266 |
| `traffic` | `endue.traffic` | `dev-tools` | 이 컴퓨터의 프로그램과 에이전트가 어디에 붙고 오가는 양이 얼마인가 |
| `local-models` | `endue.local-models` | `dev-tools` | 이 컴퓨터에서 도는 언어 모델의 클라이언트: 이미 돌고 있는 모델 서버를 찾는다 |
| `knowledge` | `endue.knowledge` | — | 이 컴퓨터의 에이전트 세션으로 만든 지식 베이스(ADR 0403 · 0404) |
| `screens` | `endue.screens` | — | 다른 컴퓨터의 화면을 VNC 로 데스크 창에: 보고 쓴다 |
| `android-emulator` | `endue.android-emulator` | — | 로컬 Android 가상 기기: 같은 조건의 시험, APK 설치, logcat |
| `astronomy` | `endue.astronomy` | — | 행성계 · 세계의 달력 · 24절기를 한 시계에 |
| `social-studio` | `endue.social-studio` | — | endue 계정이 잇는 소셜 계정을 한 창에: 글 · 답글 · 언급 |
| `image-studio` | `endue.image-studio` | — | 레이어 · 마스크 · 브러시 · 기하 · 색 조정으로 래스터 이미지를 고친다 |
| `system-map` | `endue.system-map` | — | 이 Mac 안에 무엇이 있고, 어떻게 이어지고, 어느 길로 나가는가를 지도나 목록으로 |
| `git-studio` | `endue.git-studio` | `dev-tools` | 그래픽 Git 클라이언트: 모든 브랜치의 커밋 그래프, 파일별 스테이징 |
| `replay` | `endue.replay` | — | Eris 가 컴퓨터에서 한 일을 다시 본다: 심부름마다 일한 창의 전후 그림 |
| `mac-windows` | `endue.mac-windows` | — | Mac 의 다른 앱 창을 데스크의 살아 있는 카드로, 앱별로 묶어 |
| `usage` | `endue.usage` | `dev-tools` | 이 컴퓨터의 에이전트 계정마다 한도, 쓰는 속도, 프로그램 · 모델 · 프로젝트별 토큰 |
| `chat-digest` | `endue.chat-digest` | — | 모든 채팅을 한눈에: 안 읽은 것, 나를 언급한 사람, 기다리는 DM(view) |

#### 설치형 · 둘째 물결 (1)

| 앱 | id | 역할 |
| --- | --- | --- |
| `inspector` | `desk.inspector` | 데스크가 지금 가진 것을 읽기만: 렌더 트리 · 표면과 버퍼 · 최근 커맨드 · grant · 설정 |

#### 설치형 · 셋째 물결 (10)

| 앱 | id | 종류 | 역할 |
| --- | --- | --- | --- |
| `theme-amber` | `endue.theme-amber` | theme | 호박색 형광 터미널 |
| `theme-fjord` | `endue.theme-fjord` | theme | 북쪽의 차가운 파랑 |
| `theme-glass` | `endue.theme-glass` | theme | 오로라 위의 반투명 창 |
| `theme-paper` | `endue.theme-paper` | theme | 따뜻한 종이와 남색 잉크 |
| `theme-pebble` | `endue.theme-pebble` | theme | 데스크의 색을 둥글고 매끄럽게 |
| `design-blueprint` | `endue.design-blueprint` | design-system | 제도판: 각진 모서리, 굵은 대문자 버튼, 밑줄 친 칸과 탭 |
| `design-compact` | `endue.design-compact` | design-system | 긴 하루의 조종석: 작은 컨트롤, 촘촘한 줄과 표 |
| `design-soft` | `endue.design-soft` | design-system | 조약돌: 알약 모양 버튼, 채운 칸, 떠 있는 카드 |
| `social` | `endue.social` | connector | endue 계정에 연결한 소셜 네트워크의 글 · 답글 · 언급 · 숫자 |
| `pack-github` | `desk.pack-github` | pack | GitHub 일을 한 번에: 커넥터, 이슈와 PR 의 보드와 타임라인(ADR 0108) |

#### 미정 (1)

| 앱 | id | 역할 | 왜 미정인가 |
| --- | --- | --- | --- |
| `toolbar` | `endue.toolbar` | 오른쪽 상태 패널: 데스크의 상태를 말하는 서랍 목록 | `desk.shell` 의 다섯 모드가 모두 끈다(`apps/shell/app.json`) |

#### 계획 (아직 없는 앱)

| 앱 | 역할 | 단계 |
| --- | --- | --- |
| `tasks` | 할 일 보드 (장면 8 "Plan my week") | 3 |
| `agent-chat` | 에이전트별 대화와 활동 기록 표면 (AG-05) | 3 |
| `space` | 스페이스 보드: 에이전트 여럿과 사람이 함께 쓰는 표면 (AG-06) | 3 |

### 마켓플레이스 (MKT)

마켓은 서버가 아니라 공개 git 레포의 정적 인덱스입니다(MELPA · Obsidian 방식). 심사와 서명은 ADR 0005 를 따릅니다. 이 표의 *현재* 는 `main` 의 `b69e1c0f`(2026-12-23) 기준이고, ADR 0910 – 0916 을 더했습니다.

| ID | 요구사항 | 현재 | 단계 |
| --- | --- | --- | --- |
| MKT-01 | `specs/market/v0`: 항목(id · version · kind · permissions · engines · hash · signature · publisher · repo · license) · 전체 인덱스 + 증분 · 정적 파일. 인덱스 레포는 공개 | 일부 (`specs/market/v0`: `MarketIndex` · `MarketEntry` · `AppBundle` · `OfficialBundle` 과 벡터, ADR 0107. 서명은 인덱스 옆 `.minisig`, ADR 0836. 정적 파일은 이 저장소의 `market/` 과 앱 마켓. 증분 인덱스는 없음) | 2 |
| MKT-02 | 게시: `desk app pack` → 인덱스 레포 PR → CI 자동 검사(validate · 권한 · 정적 스캔) → 마켓 서명 → 인덱스 갱신. 광역 `proc` · `net` 권한은 수동 심사 라벨 | 일부 (뷰 · 테마 · 디자인 시스템은 이 저장소 `market/` 에 PR 로, 검사는 `scripts/theme-market.mjs`, `market/views/README.md`. 앱 마켓은 버전마다 검사하고 인덱스와 철회 목록에 서명한다, ADR 0836. 공식 앱은 릴리스가 굽는다, `scripts/release-apps.mjs` · ADR 0860. `desk app pack` · `publish` 와 수동 심사 라벨은 없음) | 2 |
| MKT-03 | 설치 검증: 서명 · 해시 · `engines` 확인. 권한 차이를 설치 전에 보이고, 업데이트가 권한을 늘리면 다시 묻는다 | 있음 (서명: `crates/desk-core/src/market_sign.rs` · ADR 0836, 해시와 크기: `Core::download` · ADR 0107, 공식 앱은 릴리스 목록의 sha256 · ADR 0861, 검토한 번들만: ADR 0863. 늘어나는 권한(`added`)을 설치 전에 보이고 다 받아야 설치한다, `core_market_listing.rs`. `engines.desk` 와 버전은 SemVer 로 맞춰 본다, ADR 0910. 자동 업데이트는 늘어나는 권한이 없을 때만, ADR 0914) | 2 |
| MKT-04 | 채널: stable · pre-release. 자동 업데이트 선택 · 버전 고정 | 일부 (앱마다 업데이트를 자동 · 묻기 · 고정으로, `app.set_updates` · ADR 0914. 마켓은 updater 일정대로 읽고 새 버전을 조용히 알림, ADR 0913. 바뀐 버전으로 되돌리기 `app.go_back`, ADR 0912. 공식 앱은 데스크 업데이트를 따라온다, ADR 0864. stable · pre-release 채널은 없음) | 2 |
| MKT-05 | 개발 설치: 폴더 · git URL · `endue://install` 링크. "검증 안 됨" 표시가 늘 보인다 | 일부 (`DESK_DEV_APPS` 는 개발 빌드만, `desk-boot` `dev_var`. Eris 가 만든 `local.` 앱, ADR 0807. 테마는 파일에서, `theme.import`. 목록의 서명자 표시: ADR 0865. git URL · `endue://install` 은 없음) | 1 · 2 |
| MKT-06 | 인덱스 URL 은 설정이고 여럿을 합친다(사내 마켓 · 미러) | 있음 (`desk.market.indexes`, `apps/market/app.json`: 여러 인덱스를 차례로 읽고 먼저 든 id 가 이긴다, ADR 0107. 서명 시장의 키는 빌드에 실린다, `market_sign::shipped`) | 2 |
| MKT-07 | 게시자: endue ID 연결 · 도메인 증명 · 신고와 내리기 절차 · 라이선스 필드 필수 | 일부 (`license` 는 필수, `MarketEntry`. 내리기는 서명 시장의 `withdrawn.json`, ADR 0836, 읽을 때마다 알림, ADR 0915. 누가 서명했는지는 키로만 말한다, ADR 0865. endue ID 연결 · 도메인 증명 · 신고는 없음) | 2 |
| MKT-08 | 의존성 해결과 pack 설치(= 모드 템플릿) | 일부 (pack 은 안의 앱과 함께 설치되고 적용하면 다음 걸음을 앞에 둔다, ADR 0108 · 0178. 앱 사이 의존성 해결은 없음) | 2 |
| MKT-09 | 마켓 UI 는 `apps` 앱 안 탭. 검색 · 분류 · 권한 표시. Eris 추천은 사용자가 켠 경우에만 맥락에서. Eris 의 설치는 사람이 자기 말로 청한 때만: 공식 앱은 묻지 않고 곧바로 설치한 뒤 앱 이름과 *되돌리기* 를 알림으로 보이고(되돌리면 그날은 다시 권하지 않음), 마켓 앱은 설치 전에 한 번 확인한다. 승인 수준이 `every` 면 공식 앱도 묻는다 | 일부 (마켓 UI 는 `apps` 앱이 아니라 Settings › Market, `packages/runtime/src/settings-ui/market.ts`: 검색 · 종류 · 묶음 · 서명자 · 권한 · 상세, ADR 0107 · 0865. 할 수 있는 일로 찾기 `market.search`, ADR 0916. 런처가 받을 공식 앱을 보이고, ADR 0866, 없는 앱이 필요한 컨트롤은 공식 앱 설치를 권한다, ADR 0911. Eris 는 마켓을 찾고 검토 창으로 설치를 청하며, ADR 0839, 없는 공식 앱은 사람의 말에서만 권하고, ADR 0867, 그 앱은 곧바로 설치하고 알림에서 되돌린다, ADR 0901. 사람이 자기 말로 청하면 Eris 가 갱신 · 제거한다, ADR 0929. 설치한 앱은 설정 › 앱 한 화면에서 출처 · 버전 · 설치 이유와 날짜 · 권한 · 갱신 · 되돌리기 · 고정 · 제거, 마켓과 같은 검토 창으로, ADR 0930. 서명한 마켓은 버전마다 달라진 점(`notes`, 평문 1,000자)을 말하고, 갱신 검토 · 상세 · Eris 의 답이 그것을 마켓의 말로 보이며, 설정 › 앱의 *모두 업데이트* 는 권한이 그대로인 앱을 곧바로, 더 묻는 앱은 한 번의 검토에서 앱마다 빼고 갱신한다, ADR 0933. 권하기를 켜는 설정은 없음) | 2 |

### 에이전트 (AG)

에이전트는 endue AI 에서 만들고, 데스크에서 일합니다. 에이전틱 루프는 endue AI 에 있고(ADR 0014), 데스크는 로컬 쪽, 곧 도구 실행 · 승인 · 권한 · 표면 · 기록을 맡습니다. 로컬 두뇌일 때만 루프도 데스크가 돕니다.

| ID | 요구사항 | 현재 | 단계 |
| --- | --- | --- | --- |
| AG-01 | `specs/agent/v0`: id · 이름 · 색 · 목소리 · 두뇌(endue AI 또는 로컬) · 도구 목록 · 권한 · 표면. kind `agent` 앱이 같은 정의를 담는다 | 일부 (`specs/agent/v0` 의 에이전트 기록, 모든 에이전트가 한 레지스트리, ADR 0100. 목소리 · 표면 필드와 kind `agent` 앱은 없음) | 3 |
| AG-02 | 출처: 로그인 뒤 endue AI 의 에이전트 디렉터리가 데스크에 나타난다(#21 의 brain 명세 확장) + 로컬 정의(agent 앱) | 있음 (로그인하면 endue AI 의 에이전트와 스페이스가 바에 나타나 창으로 열림, ADR 0122 · 0129 · 이 컴퓨터의 에이전트 프로그램도 같은 카드, ADR 0110 · 0112) | 3 |
| AG-03 | 에이전트는 호출자다: 커맨드와 브리지를 자기 이름으로 부르고, grant 는 사람과 같은 엔진이 따로 관리하며, 프롬프트에 에이전트 이름이 보인다 | 있음 (에이전트는 호출자: 자기 이름으로 부르고 grant 를 따로 가지며 상한은 사람이 정함, ADR 0072) | 3 |
| AG-04 | 승인: 되돌리기 어려운 도구(허락 폴더 밖 `fs.write` · `proc` · `net` 쓰기)는 승인 정책(항상 묻기 · 세션 · 자동)을 사용자가 에이전트마다 정한다 | 있음 (되돌리기 어려운 일은 미리보기와 함께 사람의 승인을 기다림, ADR 0078 · 0123 · 승인 수준 `eris.approvals`, ADR 0464 의 승인 수준 · 허용 목록) | 3 |
| AG-05 | 상태와 기록: idle · working · waiting · error 가 바에 보이고, 무엇을 불렀고 무엇을 바꿨는지가 활동 기록 표면에 남는다. 되돌릴 수 있는 것은 되돌린다 | 있음 (Fleet: 실행마다 상태와 한 일, ADR 0100 · 0542 – 0544 · 권한 기록 · `endue.replay` · `brain.undo` · `cmd.undo`) | 3 |
| AG-06 | 스페이스: 에이전트 둘 이상 + 공유 표면 + 공유 저장소 네임스페이스. 사람도 참여한다 | 일부 (endue AI 의 스페이스를 창으로 엶, ADR 0129. 로컬의 공유 표면 · 공유 저장소는 없음) | 3 |
| AG-07 | 백그라운드: 데스크가 떠 있는 동안 작업 큐가 돌고, 오프라인이면 쌓았다가 재연결 때 처리한다 | 일부 (창 없이도 돌고 로그인할 때 뜸, ADR 0225 · 루틴, ADR 0500 · 맡긴 일과 끊긴 턴은 재시작 뒤에도 남음, ADR 0507. 오프라인 큐는 없음) | 3 |
| AG-08 | 로컬 루프: 로컬 두뇌일 때 `desk-agent` 가 도구 왕복을 돌리되, 이벤트는 endue AI 와 같은 `specs/brain` 모양 | 있음 (Eris 의 에이전틱 루프는 데스크가 앱 도구 위에서 돌림, ADR 0089. 로컬 두뇌도 같은 루프, ADR 0094) | 3 |
| AG-09 | 외부 에이전트(Claude · Codex 같은 CLI 와 MCP)는 앱으로 붙이고, 사용자가 이름을 말했을 때만 권한다(첫 실행 규칙) | 있음 (로컬 에이전트 프로그램을 찾아 세션을 읽고 일을 맡김, ADR 0084 · 0110 · MCP 서버는 자기 호출자로, ADR 0098 · 다른 앱은 MCP 로 데스크에, ADR 0086) | 3 |
| AG-10 | Eris 가 모든 커맨드를 부른다: 자연어 → 커맨드 id + 인자(팔레트와 같은 레지스트리). 실행 전 확인은 CORE-03 정책 | 있음 (앱이 커맨드를 도구로 내놓고, Eris 가 모든 데스크톱의 창과 커맨드를 앎, ADR 0088 · 0124 · 짧은 말은 두뇌 없이 한 카탈로그로, ADR 0472 · 확인은 승인 수준, ADR 0464 의 승인 수준) | 2 · 3 |

### 계정과 동기화 (SY)

| ID | 요구사항 | 현재 | 단계 |
| --- | --- | --- | --- |
| SY-01 | endue ID 로그인: 브라우저 + 딥 링크(SYS-07), 토큰은 키체인(SYS-06), 로그아웃 · 기기 목록 | 일부 (auth.endue.ai 의 기기 코드 흐름, ADR 0111 · 세션은 키체인, ADR 0239 · 로그아웃. 기기 목록은 없음) | 3 |
| SY-02 | 텍스트 파일이 진실: `~/.desk/init.yaml`(#31 · `specs/init/v0`)이 기본 설정 · `settings` · `apps` 를 맡고, 모드 · 키맵 · 레이아웃은 같은 폴더의 YAML(`modes/*` · `keybindings` · `layouts/*`)로 둔다. UI 변경은 파일에 쓰고 파일 변경은 UI 에 반영된다. 사용자가 git 으로 관리할 수 있다 | 있음 (`~/.desk` 의 `init.yaml` · `profiles/*` · `keys.yaml` · `apps.lock`, ADR 0079. 파일과 UI 가 서로 따름) | 1 |
| SY-03 | 동기화 범위: 설정 · 모드 · 키맵 · 레이아웃 · 앱 목록 · 에이전트 설정은 ○. grant · 비밀 · 로그는 ✗(기기 종속). 앱 데이터는 `sync: true` 로 선언한 키만 | 없음 (endue AI 가 동기화를 아직 제공하지 않음. `crates/desk-core/src/sync.rs` 는 `MockRemote` 로 시험. Eris 가 배운 것은 두 컴퓨터가 합칠 수 있게 버전으로 남김, ADR 0443) | 3 |
| SY-04 | 충돌: 파일 단위 3-way. 양쪽이 바뀌면 덮어쓰지 않고 endue 사본을 `*.remote.yaml` 로 둔다(#31 의 규칙을 모든 파일에). 오프라인 우선 | 일부 (#31 의 규칙이 `MockRemote` 위에서 돎) | 3 |
| SY-05 | 새 기기: 로그인 → `apps.lock` 대로 마켓에서 설치 → 모드 · 레이아웃 복원 (첫 실행 "새 기기에서 처음") | 일부 (`apps.lock` 과 `desk app sync`, 공식 앱은 이 릴리스의 서명한 목록에서, ADR 0861. 로그인 → 설치 → 복원 흐름은 없음) | 3 |
| SY-06 | 로그아웃 · 삭제: 로컬 사본을 남길지 고르고, 서버 데이터 삭제를 요청할 수 있다 | 없음 | 3 |

### 설정 (SET)

| ID | 요구사항 | 현재 | 단계 |
| --- | --- | --- | --- |
| SET-01 | 코어 · 런타임 · 앱이 `contributes.settings` JSON Schema 로 선언: 기본값 · 설명 · enum · 범위(user · mode · machine) | 일부 (`contributes.settings`: 종류 · 기본값 · 설명 · choices · min · max · pattern · `renamed`. 범위(user · mode · machine)는 없음) | 1 |
| SET-02 | 우선순위: 기본 < 사용자 < 모드 < 기기(machine 은 동기화되지 않음) | 일부 (매니페스트 기본값 < `init.yaml` < 프로필 < 실행 중 변경, ADR 0080. machine 은 없음) | 1 |
| SET-03 | `settings.get` · `set` · `onChange` 브리지. 앱은 자기 키만 쓰고, 남의 키는 `settings:read` 로 읽는다 | 있음 (`settings.get` · `set` · `list`, 이벤트 `settings.changed` · `settings.invalid`. 남의 키는 `settings:read`) | 1 |
| SET-04 | 검증과 마이그레이션: 잘못된 값은 기본값 + 경고, 키 이름 변경은 `renamed` 로 자동 이전 | 있음 (선언에 맞지 않는 값은 기본값으로 돌아가고 코어가 파일과 줄을 알림, ADR 0080 · `settings_check.rs`. 키 이름 변경은 `renamed`) | 1 |

### 개발자 경험과 운영 (DX · OPS)

CI · 테스트 층 · 릴리스 파이프라인은 `desk-structure.md` 가 정합니다. 여기는 뼈대를 공개할 때 더 있어야 할 것만 적습니다.

| ID | 요구사항 | 현재 | 단계 |
| --- | --- | --- | --- |
| DX-01 | `git clone` 뒤 `just dev` 까지 15분. `desk doctor` 가 빠진 의존성을 알려 준다 | 일부 (`desk doctor` 는 격리된 앱 · 깨진 상태 파일 · 크래시를 보고, `just doctor` 는 네트워크를 봄. 빠진 빌드 의존성 안내는 없음) | 1 |
| DX-02 | `just dev-web`: 앱 셸 없이 브라우저에서 데스크를 띄운다(BR-07) | 일부 (#70: `pnpm dev` 가 브라우저 스텁 위에 셸을 띄움. `just dev-web` 은 없음) | 1 |
| DX-03 | 문서 사이트에 명세에서 생성한 API 레퍼런스(BR-08)와 앱 가이드 로직 · 도구 편 | 일부 (앱 가이드 `docs/apps/authoring.md` · 명세에서 생성한 레퍼런스 `just docs-api`. 사이트 게시는 없음) | 1 · 2 |
| DX-04 | 예제 완성: hello-ui(있음) · hello-wasm · hello-mcp · hello-theme · hello-pack · brain-echo(있음). 전부 한 명령 | 일부 (`examples/`: app-hello-ui · wasm · mcp · theme · connector · view · universal · window · answer, app-native-wgpu, brain-echo. hello-pack 은 없음) | 2 |
| DX-05 | 앱 테스트 하네스: 로직 · 도구 앱, 커맨드 · 키 · 설정 모의, 렌더 트리 스냅샷 | 일부 (`desk app test` 가 로직 · 커넥터 앱을 돌리고, UI 는 SDK 의 시험 호스트. 도구 앱 하네스는 없음) | 2 |
| OPS-01 | 3 OS 서명 · 공증 · updater · 설치 스모크 | 일부 (macOS Apple silicon 만 서명 · 공증 · updater 서명 · 설치 스모크로 0.5.0 – 0.8.1 출시, ADR 0291 · 0402. Windows · Linux 앱은 아직 나가지 않음) | 1 |
| OPS-02 | 위협 모델 문서: 앱 · 에이전트 · 마켓 · 동기화의 경계와 가정. SECURITY.md 에서 링크 | 있음 (#71: `docs/security/threat-model.md`, SECURITY.md 에서 링크) | 1 |
| OPS-03 | SBOM 과 라이선스 검사(cargo deny 있음) + 앱 라이선스 필드 | 일부 (`cargo deny` · 마켓 항목의 `license` 필수. SBOM 은 없음) | 2 |
| OPS-04 | 텔레메트리 없음. 크래시는 opt-in(ADR 0007). `desk doctor --bundle` 진단 묶음은 사용자가 직접 보낸다 | 일부 (텔레메트리 없음 · 크래시 보고는 사람이 허락한 뒤에만, ADR 0826 의 크래시 보고. `desk doctor --bundle` 은 없음) | 1 |

## 단계

`desk-structure.md` 의 "켜는 순서"(공개 → 앱 → 두뇌 → 권한 · VM)와 같은 순서입니다. 단계마다 *쓰는 사람에게 무엇이 되는가* 로 끝을 정합니다.

| 단계 | 이름 | 끝나면 되는 것 | 주요 요구사항 |
| --- | --- | --- | --- |
| 1 | 뼈대 공개 | 낯선 사람이 받아서 빌드하고, 데스크로 하루 일하고, UI 앱을 만들어 쓴다. 브리지 전부 · 커맨드 · 팔레트 · 키맵 · 설정 · 모드 · 시스템 앱 기본 세트 · CLI · 안전 모드 · 브라우저 빌드 · 위협 모델 | CORE-01~09 · 16~18, SYS-01~03 · 08~10, BR-01~03 · 07~08, RT-01~04 · 07~12 · 14~15, PKG-02~06, SYSP 1단계, SET, SY-02, DX-01~03, OPS-01 · 02 · 04 |
| 2 | 앱 생태계 | 로직 · 도구 · 테마 · pack 앱이 돌고, 마켓에서 설치 · 갱신 · 검증된다. `create-app` 으로 5분 안에 첫 앱 | CORE-05 · 10~12, BR-04~06 · 09, RT-05 · 06 · 13 · 19, PKG-01 · 07, SYSP 2단계, BASE 2단계, MKT, DX-04 · 05 |
| 3 | 에이전트와 계정 | 로그인하면 endue AI 의 에이전트가 들어와 로컬 도구로 일하고, 설정이 기기 사이를 따라온다. 로컬 두뇌로도 돈다 | CORE-13~15, SYS-04 · 06 · 07, AG, SY, SYSP `account`, BASE 3단계 |
| 4 | 깊이 | 3D 컴포지터 · 다중 창 · 트레이 · VM 강화 · 성능 예산 고정 | RT-16~18, SYS-05(4), CORE-12(4) |

## 진행 상황

2026-12-23 에 `main`(`b69e1c0f`)의 코드를 읽어 모든 행의 *현재* 를 다시 적었습니다. 그 전에는 기본 앱 · 마켓 행만 2026-12-23 기준이고 나머지는 2026-10-29(`99ee07d`) 기준이어서, Fleet 이나 Claude Code · Codex 에 일 맡기기처럼 이미 있는 기능이 *없음* 으로 남아 있었습니다. 층마다 상태 수(시스템 앱 제외 102 행)는 이렇게 바뀌었습니다.

| 층 | 고치기 전 (있음 · 일부 · 없음) | 2026-12-23 (있음 · 일부 · 없음) |
| --- | --- | --- |
| CORE | 2 · 11 · 5 | 10 · 6 · 2 |
| SYS | 4 · 2 · 4 | 8 · 2 · 0 |
| BR | 0 · 6 · 3 | 1 · 7 · 1 |
| RT | 1 · 11 · 7 | 13 · 5 · 1 |
| PKG | 1 · 5 · 2 | 2 · 6 · 0 |
| MKT | 1 · 7 · 1 | 2 · 7 · 0 |
| AG | 0 · 2 · 8 | 7 · 3 · 0 |
| SY | 0 · 2 · 4 | 1 · 3 · 2 |
| SET | 0 · 2 · 2 | 2 · 2 · 0 |
| DX | 0 · 5 · 0 | 0 · 5 · 0 |
| OPS | 1 · 3 · 0 | 1 · 3 · 0 |
| 합 | 10 · 56 · 36 | 47 · 49 · 6 |

시스템 앱 19개는 있음 10 · 일부 7 · 없음 2 입니다.

크게 움직인 것은 다섯입니다. 괄호는 근거가 되는 ADR 입니다.

- 코어가 브리지 요청을 전부 받고, grant 는 디스크에 남고, 언제 물을지는 사람이 정합니다(CORE-01 ~ 03, ADR 0029 · 0464).
- 셸이 Tauri 를 떠나 winit · CEF 위의 Rust 바이너리와 wgpu 컴포지터가 되었고, 창이 OS 로 나갔다 돌아옵니다(CORE-18 · RT-01 · RT-18, ADR 0143 · 0205).
- 에이전트가 호출자가 되었습니다. 에이전트 바 · Fleet · 이 컴퓨터의 에이전트 프로그램 · 일 맡기기 · 승인이 있습니다(AG-02 ~ 05 · AG-09, ADR 0072 · 0078 · 0100 · 0110).
- Eris 가 컴퓨터를 쓰고(ADR 0123), 음성으로 듣고 말합니다(SYS-04, ADR 0245 · 0503). 두 가지는 이 문서에 따로 층이 없어서, 로드맵의 2026-12-23 절이 함께 정리합니다.
- 마켓과 설치형 앱이 섰습니다. 서명한 마켓 · 릴리스의 공식 앱 목록 · 자동 업데이트 · 되돌리기가 있습니다(MKT, ADR 0836 · 0860 – 0867 · 0910 – 0916).

아직 *없음* 인 여섯 행은 CORE-05 훅과 advice, CORE-12 VM, BR-09 v1 경로, RT-17 3D 컴포지터, SY-03 동기화 범위, SY-06 로그아웃 · 삭제입니다. 시스템 앱에서는 `dock`(ADR 0217 로 없앰)과 `scratch` 가 없습니다.

2026-10-30 판의 진행 표(이슈 · PR 목록)는 git 기록에 남깁니다. 그 표에서 *진행 중* 이던 작업이 지금 어디에 있는지는 해당 행의 *현재* 가 말합니다. 앞으로는 코드를 바꾸는 PR 이 같은 PR 에서 그 행을 고칩니다.

모드는 정책 스택(#54, #55 로 머지)에서 프로필로 이름이 바뀌었습니다. 이 문서의 RT-07 · SYSP `modes` 는 프로필을 뜻합니다.

## 결정이 필요한 것

ADR 후보입니다. 추천은 적되 결정은 ADR 에서 합니다. 2026-12-23 에 코드와 ADR 에 맞춰 결정된 것과 열린 것을 나눴습니다.

| 질문 | 추천 | 왜 |
| --- | --- | --- |
| 커맨드 레지스트리의 자리 | 코어. 실행은 제공자(런타임 · 앱)에게 위임. 결정됨 (#55, ADR 0017) | CLI 와 에이전트가 런타임 없이도 목록을 보고 부른다. Emacs 의 obarray 처럼 하나 |
| `contributes` · `activation` 어휘 | VS Code 어휘를 빌리되 endue에 없는 것(languages · debuggers)은 빼고 `tools` · `agents` 를 더함. `contributes` 는 결정됨 (#55, ADR 0017). `activation` 은 아직 열림, 그 자리를 파일 앱 autoload(ADR 0046)와 안 보이는 표면 내리기(ADR 0070 · 0134)가 메운다 | 저자가 아는 모양. 문서와 도구를 옮겨 쓴다 |
| 설정 파일 형식 | YAML. `init.yaml` 이 이미 YAML 이고(#31), 모드 · 키맵 · 레이아웃도 같은 형식. 결정됨 (#31, ADR 0016 · 0079) | 형식은 하나. 주석이 살고, 검증은 `specs/init` 방식(스키마 + 벡터) 그대로 |
| 키맵 `when` 식 | VS Code 식 불리언 식(`focusedSurface == 'x' && !mode.locked`). 아직 열림: 커맨드의 `when` 은 저장만 되고 평가하는 곳이 없다 | 익숙하고 파서가 작다 |
| 시스템 앱 교체 | `provides` 역할 슬롯 + `desk.roles` 설정에서 제공자 선택. 결정됨 (ADR 0026 · 0104) | Emacs 의 `completing-read-function` 교체와 같다. 역할 하나에 제공자 하나 |
| 마켓 인덱스 호스팅 | 정적 인덱스 + 서명. 결정됨 (ADR 0107 · 0836, 테마 · 디자인 시스템은 이 저장소 `market/`, ADR 0060) | 서버 없이 돌고, PR 이 곧 심사 기록이다 |
| 로컬 IPC | 같은 사용자 로컬 소켓 위에 브리지 봉투 그대로. 결정됨 (ADR 0030). Windows named pipe 는 아직 없음 | 어댑터 하나 더 쓰면 끝. 권한 모델이 그대로 적용된다 |
| 에이전트 정의의 자리 | `specs/agent/v0` 를 따로 두고 `specs/brain` 은 디렉터리 조회만. 결정됨 (ADR 0100) | 에이전트는 두뇌 없이도(로컬) 정의된다 |
| 동기화 전송 | `specs/sync/v0` 로 계약을 긋고 endue AI 가 구현. 아직 열림: endue AI 가 동기화를 제공하지 않는다 | 계약만 공개하면 다른 백엔드도 가능하다 |
| 로직 앱의 JS | QuickJS-in-Wasm 템플릿을 SDK 가 제공. 아직 열림: 로직 템플릿은 Rust 만 있다 | Wasm 생태계가 작아 JS 저자를 받아야 한다 |
| Eris 하나로 | 추천 없음. 셸의 말하기 줄 Eris(`packages/runtime/src/eris/`)와 `apps/eris`(지금 · 대화 · 섬) 중 무엇을 남길지는 사람이 정한다. ADR 0027, 제안 | 두 얼굴이 이미 코어의 대화 기록 하나를 같이 읽는다(ADR 0575). 남은 것은 어느 얼굴이 남는가뿐 |
| 멈춘 페이지와 motion 게이트 | ADR 0279 의 제안: 다시 띄우기는 그대로 두고, resize loop 의 멈춤을 `e2e/perf/motion.json` 의 `sometimes` 에 #345 와 함께 올린다. 올리는 일은 유지보수자 몫이고 지금 그 목록은 비어 있다 | 셸이 부를 수 있는 것으로는 그 페이지를 살리지 못하고, 다시 띄우기만 통한다 |
| 데스크의 코덱 | 아직 열림. 그동안 Player · Images 는 이 빌드가 못 푸는 것을 말로 알린다(ADR 0174) | 싣는 CEF 는 독점 코덱이 없는 표준 빌드이고, 코덱을 더하는 방식은 라이선스가 걸린 갈림길이다 |

## 하지 않는 것

- IDE 가 아닙니다. LSP · 디버거 · 코드 편집기를 내장하지 않습니다. 앱으로는 가능합니다.
- 자체 스크립트 언어가 없습니다. Elisp 의 자리는 앱 세 종류와 커맨드 레지스트리가 맡습니다.
- 브라우저 엔진을 따로 만들지 않습니다. 웹 표면은 셸이 싣는 CEF 위에서 돕니다(ADR 0143).
- 텔레메트리가 없습니다. 크래시 리포트는 opt-in 입니다.
- 두뇌 말고는 클라우드 없이 안 되는 기능이 없습니다.
- 앱끼리 직접 통신하지 않습니다. 커맨드 · 이벤트 · 공유 저장소로만 만납니다.

## 열린 질문

- [ ] 표면 100개 예산이 iframe 메모리로 현실적인가. 안 보이는 표면을 내리는 기준은 무엇인가
- [x] 역할 슬롯을 바꿔 끼울 때의 UX. 팔레트 제공자가 둘 설치되면 어느 쪽을 쓰는가. `desk.roles` 설정이 정하고, 이름이 없으면 기본 제공자가 맡는다(ADR 0104)
- [x] 에이전트의 grant 는 사람의 grant 의 부분집합이어야 하는가, 독립인가. 에이전트는 자기 grant 를 따로 갖고, 그 상한은 사람이 정한다(ADR 0072)
- [ ] 마켓 수동 심사를 누가 하는가. 초기에는 유지보수자 한 명
- [x] 기본 앱 목록의 최종안. 2026-12-23 에 정함: 기본 53 · 설치형 32 · 미정 1(§기본 앱). 설치형은 이 릴리스의 공식 앱 목록에서 받는다(ADR 0860 · 0861)
- [x] 커맨드 undo 를 레지스트리 속성(`undo` 커맨드 짝)으로 둘지, 앱 몫으로 둘지. 레지스트리 속성이고 `cmd.undo` 로 되돌린다(ADR 0077)
