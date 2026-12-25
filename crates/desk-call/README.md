# desk-call

The telephone calls Eris makes for the person (ADR 0966), from their own number. Layer: Rust, in the
desk's process; the core only holds its `CallsHost` and answers `call.*` to the runtime alone. Each call
is one the person said yes to, which the runtime asks (`packages/runtime/src/calls`).

## Public API

- `Calls::new(desk, line, Options)`: the host, one call at a time. A thread looks at the line while a
  call is on, tells each state once, and hangs up when nobody answers for a minute, nobody presses Call,
  or the call ran a quarter of an hour; so it does when the desk goes. The boot attaches it with
  `Core::set_calls`.
- `Line`: what this computer can do for a call: what is missing, dial, how it stands, hang up, and where
  her voice goes. `os()` is this computer's, `NoLine` one that makes none, `fake::FakeLine` one in memory.
- `Phone::new(computer, mic, dial, Waits)`: the person's iPhone as a line, over the Mac's own call app: it
  presses Call by the number, reads the running clock, presses End, and chooses her `Mic` in the app's menu.
- `voice_process()`: asked first by a program that makes calls. Her microphone is a second process of it
  (`Helper`), which taps itself (`desk_sys::audio::own`), so nothing else of the desk is heard in a call.
- `number::read`, `number::look`: a number as people write it, read. Emergency, short and premium numbers
  and what is no number are refused here, whoever asks; a number of another country is told as one.
- `Desk`: what it asks of the desk: tell how a call goes on and when a line of hers ended, and a log entry
  that never holds the number or a word. `CoreDesk` is it over a `Core`.

Nothing of a call is recorded: the other side is heard as words by the desk's own capture
(`audio.capture.start` with `app`), and her voice is played and let go.

## Test

```bash
cargo test -p desk-call
```

`tests/calls.rs` runs calls over `FakeLine`, `tests/core.rs` over a real `Core`, `tests/phone.rs` a call app over
`desk-computer`'s fake, `tests/helper.rs` a shell as her process. No test calls anybody.
