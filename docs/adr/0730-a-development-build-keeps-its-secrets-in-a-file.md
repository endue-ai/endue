---
status: superseded by 0928
date: 2026-12-13
decision-makers: Team endue
---

# A development build keeps its secrets in a file

## Context and Problem Statement

The desk keeps the endue ID session, the connectors' key, database passwords and local MCP secrets in
the OS keychain (ADR 0239, 0311, 0407, 0564). On macOS every new development build asks for the
person's login password the first time it reads one. `just dev-signing` (#1174) signs development
builds with a certificate of the Mac's own, so the item's list of trusted apps already holds a
requirement that lasts across rebuilds; but the login Keychain also ties each item to a partition, and
a self-signed certificate carries no Team ID, so the partition is `cdhash:` of the build that made the
item. Each rebuild has a new hash and asks again, even after "Always Allow". Testing a change means
typing the password on every launch.

## Decision Drivers

* A development build never asks for the keychain password.
* Nothing to set up per Mac, and the same in every worktree.
* A release keeps its secrets in the OS keychain, unchanged.
* The real keychain path can still be tried from a development build.

## Considered Options

* A development build keeps its secrets in `keychain.json` in the data folder (0600).
* Sign development builds with an Apple Development certificate, whose Team ID gives a lasting
  `teamid:` partition.
* A development build keeps its secrets in memory only.

## Decision Outcome

Chosen option: "a development build keeps its secrets in `keychain.json`", because it needs no setup on
any Mac and leaves the release untouched. `desk_sys::keychain::file::FileKeychain` keeps one JSON object
of account to secret, written whole to a 0600 file and renamed into place. desk-boot picks it when the
build has `debug_assertions`; `DESK_KEYCHAIN=os` gives a development build the OS keychain back. A
release never reads the variable.

### Consequences

* Good, because a new development build starts without a password prompt, from any worktree.
* Good, because every caller of the keychain works as before: only the store under it changes.
* Bad, because a development build's tokens sit in a plain file kept to its owner, as they did before
  ADR 0239.
* Bad, because a session kept by an earlier development build in the OS keychain is not read: the
  person signs in once more.
* Bad, because an Apple Development certificate would also have kept the real keychain path under test;
  it stays available through `DESK_SIGNING_IDENTITY` and `DESK_KEYCHAIN=os`.

## More Information

ADR 0239 (the session in the OS keychain), `scripts/dev-sign-macos.sh` (#1174).
