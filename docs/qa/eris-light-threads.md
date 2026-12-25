# Eris's light threads: by-hand check on a Mac

Her work runs on threads of light from her to the windows she uses (ADR 0760), calm, rich or off
(ADR 0767), out to other apps' windows over them (ADR 0790), with ticks in their margins (ADR 0792), with soft
sounds (ADR 0791). The tests
check each piece on a fake desk; only a Mac shows the whole picture with real apps. Run this on the
latest macOS with Listening on, Mail, Notes, Reminders and Safari set up, and the threads at Rich
(Settings › Eris › Work › Work display).

## Automatic

| What | Where | Runs |
| --- | --- | --- |
| Threads on the desk: colours, phases, at most six, calm and off | `packages/runtime/src/eris/threads*.test.ts`, `thread-canvas.test.ts` | `pnpm exec vitest run packages/runtime/src/eris` |
| Threads outside the desk: which leave, calm level, the setting, the bridge | `outside-threads.test.ts`, `outside-way.test.ts`, `os-apps.test.ts`, `desktop/desk/src/shell-threads.test.ts` | the same |
| The overlay's strands: rim, dots off every window, displays, finding windows | `crates/desk-overlay/tests/strands.rs`, `displays.rs`, `draw.rs` | `cargo test -p desk-overlay` |
| Ticks in other apps' windows: the computer app's focus, the page's regions, the overlay's ticks | `apps/computer/tests/focus.test.ts`, `outside-threads.test.ts`, `crates/desk-overlay/tests/ticks.rs` | `pnpm exec vitest run apps/computer`, `cargo test -p desk-overlay` |
| Sounds: which change, the gap, quiet while anyone speaks, calm, the switch | `thread-earcons.test.ts` | `pnpm exec vitest run packages/runtime/src/eris/thread-earcons.test.ts` |
| Reduced motion: drawn once and still, chips stand | `thread-reduced.test.ts`, `threads-mount.test.ts` | the same |
| On the real desk: a thread grows, fades, runs back; cut; calm; no chip while sharing | `packages/runtime/e2e/eris-threads.spec.ts` | `node scripts/e2e.mjs test eris-threads --trace off` |

## Three requests

Say each to her (or type it on the talk line) and watch the desk and the screen. Tick a row only
when everything in it holds.

### 1. "내일 투자자 미팅 준비해 줘"

Calendar, Mail, a sheet, an agent and a document.

| Moment | Look for |
| --- | --- |
| She hears it | One ripple from her; the task shows in Eris 작업 |
| Her plan | Her progress line counts the steps, for example "5개 중 1개 · 20%" |
| She goes to the calendar, mail, the sheet | A gold thread grows to each window's frame and the frame lights from outside; never a line over a window's content |
| She reads | A tick in the window's margin beside what she read; its title bar says what she does there |
| A value comes back | A chip with it ("4.20억 · +18%") rides back along the thread to her; two soft notes |
| She hands work to an agent | A blue thread to the agent's window or face; it waits, then the answer comes back along it |
| She checks | Threads she is done with fade to faint |
| The end | Every thread runs back into her; the brief is in Documents with its sources |

### 2. "이번 주 미리 알림이랑 메모 보고 할 일 정리해 줘"

Reminders, Notes and a document: apps outside the desk.

| Moment | Look for |
| --- | --- |
| She reads Reminders and Notes | Her rows name Reminders and Notes; with their windows open, a calm thread leaves the desk and reaches each window's frame over other apps: a still rim and still dots, only over open desktop, never over a window |
| A window in front | The rim is cut where another window lies in front of Reminders or Notes |
| Two displays | With the desk on one display and Notes on the other, the dots run on both and meet at the edge |
| Off | Settings › Work display › Show outside the desk off: nothing leaves the desk |
| The end | The threads outside go when she is done with those windows |

### 3. "Safari에 열린 기사들 요약해서 팀장님께 보낼 메일 초안 써 줘"

Safari, Mail and an approval.

| Moment | Look for |
| --- | --- |
| She reads Safari's tabs | A calm thread to Safari's window over other apps |
| She finds or presses a control in Safari or Mail with the computer (say "Safari에서 공유 버튼 눌러 줘") | A short tick in that window's margin beside the control, on the side facing her, outside the frame; a dot beside what she found before; none where another window lies in the margin |
| She asks before the draft | The thread to Mail turns amber and stands; she asks aloud; no sound of the threads while she speaks |
| A step fails (close Mail while she works) | That thread alone is cut, red, with a low tone, and her caption says why |
| Sharing | Start sharing the screen (or ⇧⌘5 recording): every thread over other apps and every chip goes, on screen and in the share; they come back after |

## Also check

- Rich, Calm and Off in Settings › Eris › Work › Work display: calm is still and faint, with only
  the cut tone; off draws nothing round the windows and makes no thread sound, and the title bar tag
  stays.
- Motion set to Reduce motion in the desk's settings (or the system's Reduce motion while Motion
  follows the system): nothing of her threads grows, runs or breathes; the sounds still play.
- Settings › Eris › Talk › Sounds off: no thread sound at all.
- A thread over other apps never takes a click: click through the dots and the rim.

Record the macOS version, the displays and each row's result in the PR or issue that ran it.
