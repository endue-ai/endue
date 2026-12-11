# desk-confine

Confinement for the programs agents and MCP servers start (ADR 0505): a confined process reads and
writes only the folders it was granted and a temporary folder of its own, and connects only to the
hosts it was granted, through a local proxy. The OS enforces it: on macOS the system sandbox
(Seatbelt, `/usr/bin/sandbox-exec`). Its children are confined with it. Linux and Windows confine
nothing yet (`availability()` answers no isolation).

Layer: Rust core (see `docs/architecture.md`).

## Public API

- `Policy { read, write, hosts, deny, runtime }`: absolute path patterns, a live host check (None:
  no network), paths never reached, and the program's install folders.
- `Confinement::start(&policy, home, on_refusal)`: a temporary folder, the proxy and, on macOS, the
  log monitor. `command(program, args)` gives the sandboxed command line, `env()` the variables to
  add. Dropping it stops the proxy and removes the folder.
- `availability()`, `Availability::describe()`: the mechanism, or "no isolation" in words.
- `profile::seatbelt(&Rules)`, `proxy::Proxy`, `refusals::parse`: the parts, tested on every system.
- `Refusal`: a read, a write or a connection refused, with its path or host.
- `install_folder(program, home)`: the folder a program and its runtime are read from.

## Testing

```bash
cargo test -p desk-confine
```

`tests/macos.rs` starts `tests/fixture/probe.rs` confined and checks reads, writes, connections and
a child, on macOS only. The profile, proxy, log parser and availability tests run everywhere.
