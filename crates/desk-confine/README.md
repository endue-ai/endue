# desk-confine

Confinement for the programs agents and MCP servers start (ADR 0505), the Terminal runs agents ask
for, local agents' work runs and native apps (ADR 0590): a confined process reads and
writes only the folders it was granted and a temporary folder of its own, and connects only to the
hosts it was granted, through a local proxy. The OS enforces it: on macOS the system sandbox
(Seatbelt, `/usr/bin/sandbox-exec`). Its children are confined with it. Linux and Windows confine
nothing yet (`availability()` answers no isolation).

Layer: Rust core (see `docs/architecture.md`).

## Public API

- `Policy { read, write, hosts, deny, runtime, services, graphics, keychain, own }`: absolute path
  patterns, a live host check (None: no network), paths never reached, the program's install
  folders, more services, the GPU, the keychain (shut unless set) and its own folders past `deny`.
- `Confine { policy, home, on_refusal }`: what `desk_sys::proc::SpawnOptions::confine` takes;
  `start(program)` adds the program's install folder and `.app` (`app_bundle`). `Decision`: confined,
  unconfined or the person's own, for whom.
- `Confinement::start(&policy, home, on_refusal)`: a temporary folder, the proxy and, on macOS, the
  log monitor, which ends with the desk too. `command(program, args)` gives the sandboxed command
  line, `env()` the variables to add. Dropping it stops the proxy and removes the folder;
  `persist()` keeps the folder for a program that outlives the desk, `linger()` drops it a moment
  later. `Proxy::start_on(port, ..)` again.
- `availability()`, `Availability::describe()`: the mechanism, or "no isolation" in words.
- `profile::seatbelt(&Rules)`, `proxy::Proxy`, `refusals::parse`: the parts, tested on every system.
- `Refusal`: a read, a write or a connection refused, with its path or host.
- `install_folder(program, home)`: the folder a program and its runtime are read from.
- `descriptors::standard_only(&mut command)`: the program starts with none of the desk's
  descriptors but the standard three (CEF's are not close-on-exec: its DevTools port among them).

## Testing

```bash
cargo test -p desk-confine
```

`tests/macos.rs` starts `tests/fixture/probe.rs` confined and checks reads, writes, connections and
a child, on macOS only. The profile, proxy, log parser and availability tests run everywhere.
