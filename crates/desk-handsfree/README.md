# desk-handsfree

Hands-free use of this computer (ADR 0442, ADR 0444): a `Session` takes every heard line and acts.
Layer: the shell, beside desk-computer. It checks no endue grants: its `Control` carries the caller's
guard and stop flag.

## Public API

- `Session::new(lang, control, connectors, lessons, system, screen)`, then `hear(text, done) -> Heard`
  from any thread: `Quiet`, `Shown(line and mark)`, `Eris { text, shown }` for a turn of hers, or
  `Ask(line)`, a question back to say aloud (ADR 0696); `set_words(names, phrases)`, `corrected(text)`.
  A command of the grammar acts at once; a verb goes down its app's ladder, the kind of path that
  worked here before first, every try scored; an act that matters is kept until a spoken yes or the
  number on screen (`with_code` fixes it in tests); "stop" raises the stop flag while another line
  still acts, and the person's next line clears it.
- `set_apps` (installed apps a line may name), `set_mode` (`Named` during a call), `teach(phrase,
  steps)` (kept as a lesson and read again at the next start).
- `climb(control, lessons, app, verb, ladder, said) -> (End, kind)`: one verb down its ladder as a
  session climbs it, scored the same way; the core's `computer.do` uses it (ADR 0475).
- A line that points (`session/pointing.rs`, ADR 0900) clicks, double-clicks, right-clicks or drags on
  numbers, on names, on cells of the grid (over every display at once) or where the pointer is. What
  it reaches is named first: what sends, pays or destroys asks, however it was pointed at. A press that
  finds nothing called so is a line for Eris (ADR 0977).
- Window commands (left and right half, full screen, minimise, close) act on the front window itself
  (`Action::Window`, ADR 0476); next and previous window keep their shortcuts.
- `Screen` (trait): `show(&Shown)`, `numbers(&[Tag])`, `list(&[String])`; `NoScreen` draws nothing.
- `System` is `desk_sys::system::System` (ADR 0465): a spoken sound, appearance, lock, screenshot,
  restart or log-out calls its functions; brightness, Do Not Disturb and `unsupported` go to Eris.

What it learns: a misheard word once the person picks what they meant, or says "그건 X라고 해", a
taught phrase, and how each path did (`desk_memory::learned::Lessons`).

## Testing

`cargo test -p desk-handsfree`: `tests/session.rs` drives a session over `FakeComputer`: acts at once,
partial lines, dictation, numbers and the grid, the number for sending, ladders and their scores,
lines for Eris, a learned word, a taught phrase after a restart, stop, call mode, a refused act;
`tests/pointing.rs`: the mouse by voice; `tests/unsure.rs`: questions back, "그건 X라고 해".
No test runs a system command: they act on `desk_sys::system::fake::FakeSystem`.
