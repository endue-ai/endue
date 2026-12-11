---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# The computer itself is one system in desk-sys, reached by group, run by fixed tools

## Context and Problem Statement

Hands-free use (ADR 0444) ran its own table of macOS commands for a spoken "louder", "dark mode",
"lock" or "restart", and nothing else on the desk could change sound, appearance or power: no
desk-sys module, no bridge method. Eris's desktop epic (#1094, ED-03, #1097) needs one place every
caller reaches, ADR 0461 says each change is a named operation run a fixed way, and the agent
commands of #1098 sit on top of it. How is it shaped, guarded and run?

## Decision Drivers

* One implementation for a spoken line, an app and an agent
* A grant names what it lets change, and covers nothing beside it
* What ends the person's work never happens on an agent's word alone (ADR 0078)
* No text from a caller, a heard line or a model becomes script (ADR 0461)
* No private interface, and no `unsafe` that only a Mac can test

## Considered Options

* One method per setting (`system.volume.set`, `system.lock`, …) and one permission each
* Three methods (`system.state`, `system.set`, `system.act`), `system:read` and `system:control`
  naming groups
* CoreAudio, IOKit and Apple events in process through FFI
* Each read, change and act as one fixed program by full path with fixed arguments, no shell

## Decision Outcome

Chosen: three methods with grouped scopes, run by fixed programs.

* **desk-sys `system`.** A `System` trait (sound, appearance, power, `act`), `os()` and a
  `FakeSystem`. Hands-free calls the same trait; its command table is gone and its spoken tiers
  stay desk-spoken's. desk-boot gives the core `os()` (`Core::with_system`).
* **Groups.** volume and mute: `sound`; appearance: `appearance`; sleep-display and screenshot:
  `display`; lock and log-out: `session`; sleep, restart and shut-down: `power`. The core checks the
  groups a call touches against its scope, and a grant covers only the groups it names.
* **Approval.** An agent's restart, shut-down and log-out wait for a `perm.approval` (`action`
  `system.act`, `target` the act), once at a time: no task and no always answer. Sleep and lock are
  undone by the person waking the computer and signing in, so they pass the permission check alone.
* **The tools (macOS).** `osascript` with fixed scripts for the volume and mute (`get volume
  settings`, `set volume output volume N`, N a number at most 100) and, through System Events, the
  appearance, restart, shut down and log out, and the lock (the system's Lock Screen shortcut,
  Control-Command-Q, so the session locks and not only the display: today's "lock" only slept the
  display). `defaults read -g AppleInterfaceStyle` reads the appearance; `pmset -g batt` the power,
  `pmset displaysleepnow` and `pmset sleepnow` the sleeps; `screencapture -x` the screenshot, to the
  clipboard or to an absolute path that is not there yet: a screenshot never overwrites a file.
* **Elsewhere** every call is `unsupported` until ED-26 (#1126).

### Consequences

* Good, because a new setting is a field and a group, not a method, and the fake tests every caller.
* Good, because no FFI: the same code is type-checked and its commands and parsers tested on Linux.
* Bad, because System Events needs the Automation grant, and the lock shortcut Accessibility; the
  app's entitlements and usage description must name Apple Events (ADR 0461, Signing).
* Bad, because a spawned tool is slower than an API call, and the volume of an output without one
  (some displays' speakers) reads as `unsupported`. CoreAudio and IOKit can replace a tool later
  without changing the bridge.
