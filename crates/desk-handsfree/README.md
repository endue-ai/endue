# desk-handsfree

Hands-free use of this computer (ADR 0442, ADR 0444): a `Session` takes every heard line and acts.
Layer: the shell, beside desk-computer. It checks no endue grants: its `Control` carries the caller's
guard and stop flag.

## Public API

- `Session::new(lang, control, connectors, lessons, system, screen)`, then `hear(text, done) -> Heard`
  from any thread: `Quiet`, `Shown(line and mark)`, or `Eris { text, shown }` for a turn of hers.
  A command of the grammar acts at once; a verb goes down its app's ladder, the kind of path that
  worked here before first, every try scored; an act that matters is kept until a spoken yes or the
  number on screen (`with_code` fixes it in tests); "stop" raises the stop flag while another line
  still acts, and the person's next line clears it.
- `set_apps` (installed apps a line may name), `set_mode` (`Named` during a call), `teach(phrase,
  steps)` (kept as a lesson and read again at the next start).
- `climb(control, lessons, app, verb, ladder, said) -> (End, kind)`: one verb down its ladder as a
  session climbs it, scored the same way; the core's `computer.do` uses it (ADR 0475).
- Window commands (left and right half, full screen, minimise, close) act on the front window itself
  (`Action::Window`, ADR 0476); next and previous window keep their shortcuts.
- `Screen` (trait): `show(&Shown)`, `numbers(&[Tag])`, `list(&[String])`; `NoScreen` draws nothing.
- `System` is `desk_sys::system::System` (ADR 0465): a spoken sound, appearance, lock, screenshot,
  restart or log-out calls its functions; brightness, Do Not Disturb and `unsupported` go to Eris.

What it learns: a misheard app name once the person picks the app, a taught phrase, and how each
path did (`desk_memory::learned::Lessons`).

## Testing

`cargo test -p desk-handsfree`: `tests/session.rs` drives a session over `FakeComputer`: acts at once,
partial lines, dictation, numbers and the grid, the number for sending, ladders and their scores,
lines for Eris, a learned word, a taught phrase after a restart, stop, call mode, a refused act.
No test runs a system command: they act on `desk_sys::system::fake::FakeSystem`.
