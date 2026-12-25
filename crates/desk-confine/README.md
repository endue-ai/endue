# desk-confine

Confinement for the programs agents and MCP servers start (ADR 0505), the Terminal runs agents ask
for, local agents' work runs and native apps (ADR 0590): a confined process reads and
writes only the folders it was granted and a temporary folder of its own, and connects only to the
hosts it was granted, through a local proxy. The OS enforces it: on macOS the system sandbox
(Seatbelt, `/usr/bin/sandbox-exec`). Its children are confined with it. Linux and Windows confine
nothing yet (`availability()` answers no isolation).

## Public API

- `Policy { read, write, hosts, deny, runtime, services, graphics, keychain, own, keep, work }`:
  path patterns, a live host check (None: no network), paths never reached, install folders, more
  services, the GPU, the keychain, own folders past `deny`, paths never changed (no folder above
  them or `deny` moves) and, for work in a folder (ADR 0892), `Work`: secrets shut by name, git's
  hooks kept, local ports, sockets and a temporary folder of the caller's.
- `Confine { policy, home, on_refusal, ears }`: what `desk_sys::proc::SpawnOptions::confine` takes;
  `start(program)` adds the program's install folder and `.app` (`app_bundle`). `Decision`: confined,
  unconfined or the person's own, for whom. `Ears::open()`: one log reader for many programs.
- `Confinement::start(&policy, home, on_refusal)`: a temporary folder, the proxy and, on macOS, the
  log monitor, which ends with the desk too. `command(program, args)` gives the sandboxed command
  line, `env()` the variables to add. Dropping it stops the proxy and removes the folder;
  `persist()` keeps the folder for a program that outlives the desk, `linger()` drops it a moment
  later. `Proxy::start_on(port, ..)` again.
- `availability()`, `Availability::describe()`: the mechanism, or "no isolation" in words.
- `profile::seatbelt(&Rules)`, `proxy::Proxy`, `refusals::parse`: the parts, tested on every system.
  `Refusal`: what was refused, with its path or host. `leads`: no name leads to this computer itself.
- `install_folder(program, home)`: the folder a program and its runtime are read from, and
  `installed_in(dir, home)` that of a folder on the `PATH`: never a whole disk or a home folder.
- `descriptors::standard_only(&mut command)`: the program gets none of the desk's descriptors but the
  standard three (CEF's are not close-on-exec: its DevTools port among them).

## Testing

```bash
cargo test -p desk-confine
```

`tests/macos.rs` and `macos_work.rs` start `tests/fixture/probe.rs` and shell lines confined, on macOS
only; the others run everywhere.
