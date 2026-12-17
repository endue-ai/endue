---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# Eris knows her build and the computer it runs on

Amends [ADR 0096](0096-erises-turns-carry-her-memory-and-she-asks-before-remembering.md) (what a
turn's context holds) and [ADR 0616](0616-erises-character-rides-in-the-turns-context.md) (facts
that set her up).

## Context and Problem Statement

A turn's context told Eris the time, what is open on the desk and the commands run last. Asked
"which version is this?", "how is the battery?", "how much memory is in use?" or "how long has the
Mac been on?", she had nothing to answer from: the battery and the disk were behind
`endue.system.state`, a tool she had to find first, and the app's version, its updates, the OS, the
model, the chip, the memory and the time since start were nowhere. A development build did not even
know its own commit: it reports the workspace's 0.0.0. How does she know these as she knows the time,
without a tool, at a cost a turn can bear, and without telling a brain anything that names the person?

## Decision Drivers

* She answers the common questions from what the turn already carries, in any brain on this computer
* A turn waits on nothing slow: no tool that takes seconds, no new prompt
* Fresh and detailed numbers are one read away
* Nothing that names the person or this one computer: no computer name, serial number, hardware id,
  address or account
* A development build knows the commit it was built from

## Considered Options

* Two facts in every turn's context, `desk.about.app` and `desk.about.computer`, and a read-only
  command `desk.about.read` with the same facts as numbers
* Fields of their own in the brain contract's `WorkingContext`
* Only a command, which she calls when asked

## Decision Outcome

Chosen option: "two facts and a command", because the context's facts already reach every brain on
this computer under headings (ADR 0616) without a change to `specs/brain`, and a command alone leaves
her searching for a tool on questions she should just answer.

* desk-sys's `System` gains `machine()` (OS and version, build, architecture, model name and
  identifier, chip, cores with performance and efficiency cores, memory installed) and `load()` (time
  since start, the last minute's load average, memory in use, pressure). macOS reads `sysctl`, the
  mach host's page counts as Activity Monitor adds them, `kern.memorystatus_vm_pressure_level`, and
  `system_profiler SPHardwareDataType -json` once for the model's name, of which only `machine_name`
  is read. Linux reads `/etc/os-release`, `/proc` and the firmware's DMI names; Windows its registry,
  `GlobalMemoryStatusEx` and `GetTickCount64`. Other systems answer `unsupported`.
* The core reads `machine()` once, on a thread of its own as the connectors start; a turn before it
  is read goes without it. How the computer is doing (load, power, disk, displays) is read on a turn
  and serves the turns of the next 10 s.
* `desk.about.app` says the version and commit, or "a development build from commit …", the update
  channel and state when the build updates itself, and how long the desk has run.
  `desk.about.computer` says what the computer is, then the battery, the disk's free space, the memory
  in use and its pressure, the load, the time since start and the displays, and that
  `desk.about.read` reads more. A computer that tells nothing gives no line. The local brains read
  both under "The app you live in and the computer it runs on", after her character.
* `desk.about.read` (provider `desk.about`, read only, offered to agents) answers the same facts as
  numbers, read afresh, with the Wi-Fi network and each display; Eris runs it without a scope prompt.
* `just build-shell` builds with `DESK_BUILD_COMMIT` set to the checkout's commit (and
  `just package-shell` too, when the environment names none), so a development build knows its
  commit; the release workflows set their own. An empty one counts as none.

### Consequences

* Good, because "which version", "is it charging", "how much memory" and "how long has it been on"
  are answered from the turn itself, in any language she speaks.
* Good, because nothing new is kept, and nothing that names the person or this computer is read.
* Bad, because every turn carries about a thousand more characters, and reads the power and the disk
  at most every 10 s (on macOS `pmset` once).
* Bad, because a development build's `desk-boot` and shell rebuild when the checkout's commit
  changes, as their other code usually does anyway.
* Neutral, because Eris on endue AI (FT-01) is sent the person's line alone and does not see these
  facts until that brain takes the desk's context.

## More Information

Code: `crates/desk-sys/src/system/machine*.rs`, `crates/desk-core/src/eris_about*.rs`,
`crates/desk-brain-local/src/context.rs`. Tests: `crates/desk-core/tests/eris_about.rs`,
`crates/desk-brain-local/tests/context_about.rs`.
