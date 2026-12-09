---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

# A second version of a dependency is listed with what holds it back

Part of the Rust build's floor (#918, #921).

## Context and Problem Statement

`deny.toml` says which licences and sources a dependency may have, and which of its known faults are let
through. Nothing ran it: its workflow is off, and no recipe had it. A crate in a second version was a
warning, and there were 49. Each such crate is built twice, ships twice, and has to be mended twice. How
does the number stop growing?

## Decision Drivers

* Whoever brings a second version sees it before it lands
* The check runs with every `just check`, so it needs no network
* What is there today stops nobody's work

## Considered Options

* A warning, as it was
* An error, but for a list of crates
* An error, but for a list of crates' versions, each with its reason

## Decision Outcome

Chosen option: "an error, but for a list of crates' versions, each with its reason", because a list of
crates would let a third version of each in unseen.

* `just check` runs `cargo deny check bans licenses sources`. The advisories need the network:
  `just deny-advisories` runs them, before a release and on demand.
* `skip` in `deny.toml` lists each version but the newest, and names the dependency that asks for it.
  An entry that is no longer needed fails the check too, so a second version that is gone stays gone.
* A dependency of the workspace is raised where that joins two versions and the desk behaves the same.
  Of today's, one was: postgres-protocol 0.6.13, whose only change is its base64. global-hotkey 0.9 would
  join keyboard-types, but it also takes other keys as shortcuts.
* What counts is every dependency on every system, but for the dev-dependencies, which do not ship.

### What retires each patch

`[patch.crates-io]` replaces three crates with packages in `crates/compat/`.

| Patch | Why it is here | What retires it |
| --- | --- | --- |
| `cef-bzip2` | download-cef, which fetches CEF for a build, unpacks it with bzip2. Under that is libbz2-rs-sys, whose licence `deny.toml` does not allow | A download-cef that unpacks with a decoder under a licence it allows, and the `cef` that has it. 3.0.1 does not yet |
| `fontdb` | cosmic-text 0.19 asks for fontdb 0.23, which reads fonts with ttf-parser. fontdb 0.24 reads them itself | A published cosmic-text with its commit `5908995`, which asks for fontdb 0.24 |
| `russh-util` | russh 0.65 asks for russh-util 0.52, which brings chrono for WebAssembly's clock. The copy has upstream's commit `ec0d9a9`, with web-time in its place | russh 0.66, which asks for russh-util 0.66, with web-time. The desk pins russh 0.65.4, so moving is a task of its own |

### Consequences

* Good, because the list shows which dependencies hold the most back: winit 0.30 first, then wasmtime.
* Bad, because an entry names an exact version: an update that moves a listed crate edits its line too.
* Bad, because `just check` needs a tool that does not come with Rust. It prints the command that adds it,
  and `just doctor` names it.
* The workspaces of their own, `fuzz/` and `spikes/`, are not checked.

## More Information

[Issue #921](https://github.com/endue-ai/endue/issues/921), part of
[#918](https://github.com/endue-ai/endue/issues/918); `deny.toml`, `scripts/deny.mjs`,
`crates/compat/*/README.md`.
