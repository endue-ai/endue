# desk-shell

The endue app, `endue-desk`, on winit and CEF (ADR 0143, the Tauri shell's successor, #97): CEF
browsers, the desk's URL schemes and CEF's message pump, driven from winit's event loop when CEF asks
(`OnScheduleMessagePumpWork`). The desk starts through `desk-boot`; pages reach it through
`window.__deskNative`, the caller taken from the browser's window and the frame's URL (#43, #45).
Its services (#45): tray, menus, shortcuts, file dialog, one desk per data folder, opened files, the
computer-use banner. Its main window is the compositor's (ADR 0149–0158), every surface off screen,
windows placed by `desk-wm`; it starts the compositor, then the system surfaces (ADR 0160).

## Public API

- `app::ShellApp`, `features`: the CEF application object of every process (switches, schemes, features off).
- `pump::{Pump, Wake}`, `window::Shell`, `pane::Pane`: when CEF's work is due (its poll rides the desk's
  wake-ups at rest; a stand-in clock covers CEF's busy-wait, ADR 0159) and jobs for the event loop's
  thread; the winit application; each window with its browser.
- `host`, `commands`: the bridge (`Desk`, `receive`, `Pages`) and the commands, named as Tauri's were; `instance::claim`: an OS
  lock on `desk-instance.lock`, a second start handing its arguments over (`desk-instance.json`).
- `tray`, `menu`, `hotkeys`, `dialog`, in `desk.language` (`language`, `words`, `messages/`, ADR 0276); `palette`, `eris_window` (her shortcut), `halt_key` (stop everything, ADR 0620), `eris_hud` (her island over other apps, hung from the top of the main display with its lower corners rounded, ADR 0604 and ADR 0846, which a press opens the desk from, ADR 0832, and which is typed on in place, ADR 0872), `composed_key` (the key that ends a Korean syllable types too), `chord_key` (⌘ㅊ is ⌘C: a chord is its Latin letter whatever input source is on), `menu_keys` (the page hears ⌘C, ⌘V, ⌘W and the rest before the menu bar takes them, ADR 0194), `settings_guide` (the desk's icon to drag into the system's settings, ADR 0827), `computer`, `float`, `displays`, `app_windows` (windows popped out, #235, as their manifests ask, ADR 0226; the desk's window commands move them through `app_window`, ADR 0294): the other windows; `open_files`, `run_event`, `drops`: opened and dropped files.
- `scheme`, `app_scheme`, `guard`, `paths`, `process_start`, `renderer`, `crashes`: schemes, loads, files, start, crashes.
- `native_host`: native apps, each a process (#59, ADR 0154); `web_host`: a windowless browser per surface on the
  frame clock (`frames`, `clock`), input (`input`, `key_codes`, `routes`, `drag`), its tree (`view::a11y`), messages by
  host (`relay`; `top`: no app frame in the desk's page), web views (`web_views`, ADR 0216); `compositor_window`: `desk-wm`'s desk (`report`, `hosted`),
  `wm`, `draw`, the system layer (`page`, `system`), AccessKit (`a11y`, ADR 0155), the spread, the canvas map and
  snapshots for `ui.surface.snapshot` (`spread`, `minimap`, `snapshots`, ADR 0161); `harness`, `probe`.
- `sandbox`: each macOS helper enters Chromium's sandbox first (ADR 0148; elsewhere after #61); `release`, `update`:
  the build's version, key, origin, commit; `desk_update::install`, "Restart to update", the restart (#47).

Packages (`packager/`, #46; `icons/`) carry the built-in apps (the development app, laid out by `bundle/`, links `apps/`), `DESK_APP_DIRS` others. No Linux tray yet.

## Run and test

```bash
just dev            # builds the runtime and the shell; on macOS runs target/bundle/endue.app
just check-shell    # clippy -D warnings and the crate's tests (downloads CEF on first build)
```

`tests/{osr_import,lifecycle,a11y}.rs` run `--surface-probe` on `just build-shell`'s bundle; `e2e/specs/{ime,dnd,a11y,
system-surfaces}` drive the compositor; dev builds open DevTools when `DESK_REMOTE_DEBUGGING_PORT` is set.
