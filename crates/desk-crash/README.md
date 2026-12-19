# desk-crash

Local crash reports (#322). A panic hook and the webview's uncaught errors write
`<data>/crashes/<timestamp>.json`: an id, the version, the OS, the message, a backtrace, the apps that
were on and what the computer is, with every path under the person's home as `~` and long text cut.
Nothing leaves the computer until the person allows it on the crash card; then the app sends each
report to endue (ADR 0826, `specs/crash/v0`). Makes no call itself, so the app and `desk doctor`
share it. Layer: Rust, beside the core.

## Public API

- `Context::new(version, commit, home)`, `set_apps(ids)`, `set_device(device)`, `set_live(fn)`: what a
  report says about the desk and the computer; the hook reads them without waiting.
- `install_hook(data, context)`: every panic writes a `panic` report, then the previous hook runs.
- `Report::panic(...)`, `Report::webview(message, stack, context)`: redacted (`redact`, `cut`) and cut
  at `MESSAGE_MAX` characters and `BACKTRACE_MAX` lines. `Report::exit(started, pid, ready, context)`:
  the run before this one ended without quitting (a kill, a signal), written by the next start.
- `Crashes::in_data(data)`: `write` (a new file, `-1`, `-2` on a clash; the newest `KEEP` kept),
  `count`, `newest`, `take_unseen` (the newest not shown yet, once; `crashes/.seen` remembers),
  `panicked_since(at)` (a run that panicked has its own report, so no `exit` one is written).
- Sending: `upload`/`allow(on)` (`crashes/.upload`: from the report the card showed), `install` (a
  random id, `crashes/.install`), `outbox`, `body(install, name)`, `send_all(post)` (stops at the first
  `Outcome::Later`; `crashes/.sent` names what is done), `ENDPOINT`.

## Testing

```bash
cargo test -p desk-crash
```

`tests/report.rs` covers the fields, the redaction, the cuts, pruning and the unseen report;
`tests/hook.rs` a panic on a thread; `tests/exit.rs` the `exit` report and `panicked_since`;
`tests/release_backtrace.rs` that a release build's report names the function that panicked (ADR 0451);
`tests/upload.rs` sending (asked first, once each, later, refused, stopped) and the device;
`tests/spec.rs` the `specs/crash/v0` vectors and every report written and sent against the schema.
