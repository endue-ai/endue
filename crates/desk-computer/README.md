# desk-computer

Computer use (ADR 0120): see and operate every app on this computer, and report and request the OS
permissions it takes. Layer: the shell, beside desk-sys. No endue grants are checked here: the core
authorizes callers and supplies the guard. Errors are desk-sys's `Error { code, message }`.

## Public API

- `Computer` (trait): `permissions` (Accessibility, Screen Recording, the bundle TCC asks about),
  `request`, `open_settings` (the System Settings pane; `Permission::settings_url`), `displays`,
  `windows(WindowScope)`, `screenshot(&Capture)` (PNG, size, scale, bounds; `Capture::fit`),
  `focused`, `front(pid)` (title, selection, page, document; ADR 0615), `element_at(point)` (ADR 0617),
  `tree(&ElementRef, Budget)`, `find(.., &Query, ..)`, `apps`, `input_age` (ADR 0784), `presses` (ADR 0833); acts take a `Permit`:
  `post(Event)`, `perform(AxAction)`, `set(Setting)`, `launch(Launch)`, `app(pid, AppOp)`,
  `window(id, WindowAct)`, `opener(file, app)` and `open(Open)` (ADR 0477; macOS only). `open::check_document`
  refuses programs, folders, links and executable files, before the guard and again before the open.
- `os()`: macOS (AXUIElement, CGEvent, ScreenCaptureKit on 14+ else CGWindowListCreateImage,
  NSWorkspace); Windows (UI Automation, SendInput, GDI, physical pixels; ADR 0490); Linux (ADR 0491:
  AT-SPI, the desktop portal on Wayland with its restore token kept, XTest and GetImage on X11; no
  session answers in words); `unsupported` for every call elsewhere. `fake::FakeComputer` records `Call`s and answers scripted screens, trees, apps, fronts and hits; `fake::FakeClock` for rate-limit tests.
- `Control::new(computer, guard)`: the only way to act. `act(Action)` (and `mouse`, `key`, `text`)
  plans the events, asks the `Guard` (`Verdict::Refuse` is `permission_denied`), queues one action
  at a time, waits for the `RateLimit` and checks the `StopFlag` before every event (`cancelled`),
  releases keys and buttons an aborted action held, and answers `Done { summary, events, .. }`.
  `with_hands(Hands)`: an input event waits while the person's own input is newer than `still`, and
  an act holding a key or button stops (ADR 0784); `act_watching` hears `HandsState` Waiting / Back.
  `Action::describe` says an action in words before it runs, for the core's approval card.
- `ax`: `Element`, `Node`, `Tree`, `ElementRef` (pid + child-index path + expected role), `Budget` (depth, nodes; capped at 64 and 5000), `Query` (role, title, exact, limit), `walk`/`tree`/`find`
  over any `Source`, breadth first. `numbered(&tree, within)` numbers what can be pressed in reading order; `menu_item(&node, titles)` finds a menu bar item by the titles down to it.
- `input`: `Mouse`, `Event`, `plan_mouse`, `plan_chord`, `plan_text`, `chunks` (≤ 20 UTF-16 units on
  grapheme boundaries); `keys`: `Chord::parse("cmd+shift+t")`, `Key`, `Modifiers`, `mac_code`. `steps::Writer`
  writes a task as `Step`s by app, role and title, and `watch::Watcher` turns `Look`s into them (ADR 0833).

## Testing

`cargo test -p desk-computer`: `tests/fake.rs`, `tests/control.rs` (`Control` over the fake), `tests/open.rs`
(documents, never programs), `tests/api.rs` (budgets, finder, chunking, chords, capture sizes), `tests/front.rs`, `tests/point.rs`, `tests/hands.rs`, `tests/steps.rs`, `tests/watch.rs`, `tests/unsupported.rs`,
`tests/linux.rs` (no session), unit tests in `src/linux/` and `src/windows/`, `tests/voice.rs`. Ignored, by hand: `tests/macos.rs` on a Mac (`-- --ignored`; read-only, never posts input),
`tests/windows.rs` on Windows (`docs/qa/computer-use-windows.md`), and `tests/linux.rs` in a Wayland
and an X11 session (`docs/qa/computer-linux.md`).
