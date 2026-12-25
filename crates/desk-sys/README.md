# desk-sys

Primitives behind cargo features (Linux `audio` needs `libasound2-dev`), no permission checks. Calls return `Error { code, message }` (bridge `ErrorCode`); OS permission `io::Error`s are `io_error`.
## Features and public API
- `fs`: `read`, `list` (sorted `Entry`s) and `stat` (`Stat { kind, size, modified, readonly }`), links
  never followed; `write(path, bytes, create_dirs)` and `copy(from, to) -> bytes` (temp + rename, keep
  permissions, links copied as links); `mkdir(path, parents)` (the folders made); `rename(from, to)`;
  `copy` and `rename` never overwrite; `trash(path)` (trash crate, NSFileManager on macOS, no delete);
  `watch_debounced(path, WatchOptions, on_changes)`, `watch_changes` and `watch` (dropping stops it).
- `proc`: `spawn(&SpawnOptions { program, args, cwd, env, without, pty, confine, group, merged }, on_event) -> Process`, no shell (`confine`: under the OS sandbox, ADR 0590; `unsupported` where none; `without`: variables it does not get; `group`: signals reach all it starts, and what it leaves ends with it; `merged`: errors in one pipe with the output): a name on
  the desk's PATH, then `env`'s (absolute folders; `~/` is under home, for the child too); `Event::Output`s,
  `Event::Exit` last; `write`, `resize`, `kill(Signal)`; reaped, drop kills; a PTY with no locale: UTF-8 `LANG`. `table()`: every process's `ProcessInfo { pid, parent, executable, name, cwd }` from /proc or libproc, no program started (`runs(program)`).
- `net`: `fetch(&Request) -> Response` (any status), `ws::connect(..) -> Socket`, `sse::open(..) ->
  Stream` (`on_event`, `Closed` last, drop closes); rustls, OS roots; each URL and redirect must match
  `allowed_hosts` or it is `permission_denied`. `proxy::Resolver`: env, else system PAC (boa) or proxy.
- `calendar`: `CalendarSource` (`authorization`, `request_access`, `calendars`, `events`, `reminders`,
  `writable`, `attendees`, `save(&[Change])` whole or not at all), RFC 3339; `os()` EventKit on macOS,
  else `unsupported`; `fake::FakeCalendar`. `permission_denied` without the OS until `FullAccess`.
- `notification`: `Notifier` (`authorization`, `request_authorization`, `post`, `on_click` with `Click
  { id }`): `permission_denied` without the OS until `Authorized`; posting never prompts. `os(app_id,
  app_name)`: UserNotifications on macOS (`unsupported` outside an app bundle), toasts on Windows, zbus
  on Linux (`freedesktop::Freedesktop::new(connection, app_name)` too); `fake::FakeNotifier`.
- `shell` (ADR 0047): `link` takes http, https and mailto URLs only; `SystemOpener` (`Opener`) runs
  `open_plan` or `reveal_plan` per `Os`, one argument and no shell: `open`, `xdg-open`, `ShellExecuteW`.
- `login`: `apply(items, wanted, &desk(program)) -> Change` writes only on a difference; `check(..)` is
  `Status { registered, wanted, matches }`. `os(ID)`: a LaunchAgent (macOS), the Run key, XDG autostart;
  `fake::FakeLoginItems`. `launched_at_login` reads `BACKGROUND`; `program()`: the exe or `$APPIMAGE`.
- `clipboard`: `Clipboard` (`state`, `read_text`, `read_files`, `read_image`, `write_text(.., Marks)`), `watch`; `os()`; `fake::FakeClipboard`.
- `audio`: `AudioInput` (`authorization`, `request_access`, `devices`, `capture(&CaptureOptions,
  on_event) -> Capture`): mono `i16` `Frame { samples, level, at_ms }`s of 20 ms at 8 to 48 kHz, `End`
  last, `stop` or drop; `permission_denied` until `Authorized`. `os()`: cpal; `fake::FakeInput`; `wake` (ADR 0503); `speaker::Speaker` plays her voice (`output()`, `fake_out`), `echo::Canceller` and `gate::Gate` take it out of a capture (ADR 0610). `app::AppSound` (`app-sound`, ADR 0850) hears one app's sound through the same pipeline: `app::os()` a Core Audio tap on macOS 14.2+; `app::FakeAppSound`. `own` makes a process of the desk a microphone for a call (ADR 0966).
- `speech` (ADR 0406): `Recogniser` (`supports`, `authorization`, `start`, `start_with(words)`, `start_punctuated` -> `Recognition { feed, finish }`; words as hints, ADR 0696);
  `os()`: Speech on macOS, on-device only, else `local::Local` (whisper.cpp's helper, ADR 0492); `fake`.
- `system` (ADR 0465, 0471, 0492, 0660, 0795): `System` (sound, appearance, power, `act`, radios, brightness, focus, `keep_awake`, `open_pane`, `outputs`/`set_output`, `input_sources`/`set_input_source`, `media`, `machine`/`load`); `memory()` alone, at once; `os()`: macOS's, Linux's or Windows's; `fake`. With it `volumes` (ADR 0662): `Volumes`, `FakeVolumes`.
- `keychain` (ADR 0239, 0928): `Keychain` (`get`, `set`, `delete` per account); `os(SERVICE)`; `file::FileKeychain`; `lasting()`; `fake::FakeKeychain`. `contacts` (ADR 0482):
  `ContactsSource` (`authorization`, `request_access`, `contacts(Fields)`, read only); `os()` Contacts on macOS; `fake`. `hands` (ADR 0510): `Tracker`, 21 points a hand; Vision on macOS. `shortcuts` (ADR 0640): `Shortcuts` (`list`, `run(id, input)`) through `/usr/bin/shortcuts`, by identifier; `os()` on macOS only, `not_here()`; `fake`. `scripting` (ADR 0765): `Scripting` (`consent(app, ask)`, `run(script, params, stop)`), the desk's own JXA through `/usr/bin/osascript`; `os()` on macOS only; `fake`. `documents` (#1499): `text(path, from, chars)` and `whole(path)`, a pdf's pages (PDFKit, else `pdftotext`), a docx's headings, lists, tables, an xlsx's rows under column letters; 50 MB at most. `attention` (ADR 0630):
  `Sensor::read -> Readings` (idle, key idle, microphone elsewhere, camera, screen captured, presenting; `None` = cannot tell); `os()`; `fake::FakeSensor`.

## Testing
`cargo test -p desk-sys --all-features` (`docs/qa/TESTING.md`): fakes, local servers, temp dirs, the test binary as child, recorded speech; ignored: EventKit, Contacts, OS mic, clipboard, proxies, Mac/Windows trash.
