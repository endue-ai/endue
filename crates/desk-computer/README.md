# desk-computer

Computer use (ADR 0120): see and operate every app on this computer, and report and request the OS
permissions it takes. Layer: the shell, beside desk-sys. No endue grants are checked here: the core
authorizes callers and supplies the guard. Errors are desk-sys's `Error { code, message }`.

## Public API

- `Computer` (trait): `permissions` (Accessibility, Screen Recording, the bundle TCC asks about), `request`, `open_settings`, `displays`,
  `windows(WindowScope)`, `screenshot(&Capture)` (PNG, size, scale, bounds; `Capture::fit`),
  `focused`, `front(pid)` (title, selection, page, document; ADR 0615), `element_at(point)` (ADR 0617),
  `tree(&ElementRef, Budget)`, `find(.., &Query, ..)`, `apps`, `front_app` (one the person sees; ADR 1010), `installed`, `icon(bundle_id, pixels)` (a PNG), `read_text(&shot)` (macOS; ADR 0898), `input_age` and
  `pressing` (ADR 0784), `typed_age`, `window_button(id, act)` (where a title bar has its button; ADR 0970), `show_pointer` (the arrow hidden behind a light; macOS, ADR 0925), `presses` (ADR 0851), `settle` (how long an app gets to show an act; ADR 0897); acts take a `Permit`:
  `post(Event)`, `post_inside(Inside, Event)` where `posts_inside` (to one window, the pointer stays; macOS, ADR 1015), `perform(AxAction)`, `set(Setting)`, `launch(Launch)`, `app(pid, AppOp)`,
  `window(id, WindowAct)`, `opener(file, app)` and `open(Open)` (ADR 0477), `browser(app)` and `visit(Visit)` for a web page (ADR 0986); macOS only. `open::check_document`
  refuses programs, folders, links and executable files, and `visit::check_page` what is no page's address, before the guard and again before the open.
- `os()`: macOS (AXUIElement, CGEvent, ScreenCaptureKit on 14+ else CGWindowListCreateImage,
  NSWorkspace); Windows (UI Automation, SendInput, GDI, physical pixels; ADR 0490); Linux (ADR 0491:
  AT-SPI, the desktop portal on Wayland with its restore token kept, XTest and GetImage on X11; no
  session answers in words); `unsupported` for every call elsewhere. `fake::FakeComputer` records `Call`s and answers scripted screens, trees, apps, fronts and hits; `fake::FakeClock` for rate-limit tests.
- `Control::new(computer, guard)`: the only way to act. `act(Action)` (and `mouse`, `key`, `text`)
  plans the events, asks the `Guard` (`Verdict::Refuse` is `permission_denied`), queues one action
  at a time, waits for the `RateLimit` and checks the `StopFlag` before every event (`cancelled`),
  releases keys and buttons an aborted action held, and answers `Done { summary, events, .. }`.
  `with_hands(Hands)`: an input event waits while the person's own input is newer than `still`, and
  an act holding a key or button stops (ADR 0784); `act_watching` hears `HandsState` Waiting / Back;
  `busy(within)` says whether the person worked within a span (ADR 0830); `give_back` returns their pointer; `begins_at`, `goes_on` and `place` keep where the act has its hand (ADR 0925, ADR 0970).
  `leaving_the_pointer()`: mouse acts go into their window, one behind comes forward for a press, and what takes the pointer or the front (`takes_pointer`, `takes_front`) is told; a drag needs `with_pointer()` (ADR 1015). `Action::describe` says an action in words before it runs. `Action::Gesture` holds keys or the button, or passes points (ADR 0899).
- `ax`: `Element`, `Node`, `Tree`, `ElementRef` (pid + child-index path + expected role), `Budget` (depth, nodes; capped at 64 and 5000; `bare` leaves out what each offers, ADR 0980), `Query` (role, title, exact, limit), `walk`/`tree`/`find`
  over any `Source`, breadth first. `numbered(&tree, within)` numbers what can be pressed in reading order; `menu_item(&node, titles)` finds a menu bar item by the titles down to it.
  `picture::Picture`: a screenshot painted over, numbered, cut to a close-up or compared.
- `input`: `Mouse`, `Event`, `plan_mouse`, `plan_chord`, `plan_text`, `chunks` (≤ 20 UTF-16 units on
  grapheme boundaries); `keys`: `Chord::parse("cmd+shift+t")`, `Key`, `Modifiers`, `mac_code`. `steps::Writer`
  writes a task as `Step`s by app, role and title, and `watch::Watcher` turns `Look`s into them (ADR 0851).

## Testing

`cargo test -p desk-computer` runs `Control` over the fake, the pure parts and what a computer without a session answers. `tests/practice.rs`
(ADR 0900) sends real clicks, drags, wheel turns and keys to a window of its own: on Linux on its own display (`Xvfb`), on a Mac only by
`just practice`. By hand, with `-- --ignored`: `tests/macos.rs` (read-only), `tests/windows.rs` (`docs/qa/computer-use-windows.md`), `tests/linux.rs` (`docs/qa/computer-linux.md`).
