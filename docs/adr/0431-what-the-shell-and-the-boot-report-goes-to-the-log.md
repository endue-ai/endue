---
status: accepted
date: 2026-12-01
decision-makers: Team endue
---

Part of the Rust hardening (#911, #917). Amends ADR 0031 with the desk's own channels and a limit on
them. Keeps ADR 0080 and 0147.

# What the shell and the boot report goes to the log

## Context and Problem Statement

The core keeps a log (ADR 0031), and `desk log` reads it. The shell and desk-boot printed to stderr
instead: 103 `eprintln!` and 24, outside tests, before this work. Of a desk that is started from the
Dock or at login, those lines were nowhere a person looks. Only the desk that an update restarts has
its output in a file, `updates/restart.log` (ADR 0147), and the next update's restart replaces it.

Three things are in the way of writing them to the log:

* Some lines are said before there is a core, and some starts end without one.
* The core writes `desk.log` while it holds its log's lock. The thread that draws must not wait for
  a disk, and whoever says a line may hold a lock that the core needs.
* Some lines can come with every frame.

## Decision Drivers

* After something went wrong, the log says so, whoever reads it
* Saying a line never waits for the disk or the core, and never panics
* A failure that repeats does not fill the log, which holds about 8 MiB
* What apps' pages say, load and call is not in the log, where an app that may read it would see it
* No change to the spec and no new dependency

## Considered Options

* A front in desk-boot with a thread that writes to the core's log
* The same front without the thread: it calls the core where the line is said
* A logging library behind a facade, with a writer for `desk.log`

## Decision Outcome

Chosen option: "a front in desk-boot with a thread that writes". The shell already depends on
desk-boot, which makes the core. Without the thread, the thread that draws would wait for the disk,
and a line said under a lock that the core needs could stop both. A library would be a new
dependency, with a second writer or a second format beside the core's.

**A line** has a channel, a level, a sentence and fields:
`Channel::WebHost.warn("…").about("surface", id).say()`. `desk log` shows the sentence without the
fields, so it is whole without them. The entry is `LogEntry` as it is.

| Channel | What it is for |
| --- | --- |
| `boot` | The desk's composition: what `boot` starts, and what starts a desk again |
| `shell` | The shell: its windows, its menus, its services |
| `compositor` | The main window's GPU, its scene and the thread that draws it |
| `web-host` | The pages that are rendered off screen |

An app's id has a dot and these names have none, so no app can write to one of them. `info` is for
what happened when nothing is wrong, `warn` for what does not work while the desk goes on without
it, and `error` for a failure of something that the desk or a window of it needs.

**A thread of its own, `desk-reports`, writes the lines**, through `Core::log_from`. Saying a line
takes one lock, which nothing holds while it writes or prints. At most 1,000 lines wait. When there
are more, the oldest go, and a `boot` warning says how many. The thread keeps no core alive. Once
the core is gone, lines go to stderr.

**The log's times stay in order.** The core stamps an entry as it writes it, as before. A line that
was said before there was a core, or that waited for more than a second, has the time it was said in
its field `saidAt`.

**Before there is a core**, lines wait. `boot` hands them over once it has made one. A start that
ends before that leaves them in `logs/start.log`, in the log's own format and with the same masking:
the newest lines, up to 1,000,000 bytes. The file holds one start's lines, and the next such start
that says something replaces it. A start that gets its core does not touch it.

**A line that repeats is limited.** In any minute, one place in the code writes at most three lines
for one subject, such as a surface, and at most thirty in all. The next line it writes says how many
it left out, in its sentence and in its field `leftOut`. `about` names the subject. Without it, all
lines of a place count as one subject. The last line before the process ends (`fatal`) is never left
out. The host's own limit of three failed imports for each surface's whole life is gone.

**At the end of the process**, it waits up to 500 ms until its lines are written: when `main`
returns, before a desk lets go of what its successor needs, and before a panic in a callback ends
the process (ADR 0429).

**What still goes to stderr.** A development build prints each line too, as `endue: <sentence>`. In
a release build only these are printed:

* a fatal line
* a line that no log can take: the process starts no desk (a CEF helper or renderer), its core is
  gone, or the thread that writes did not start
* the line of a start that hands its files to the desk already running. That start is no desk, and
  `scripts/cef-package/upgrade-smoke.sh` looks for the line.
* what is wrong with the settings. The core logs each one itself (ADR 0080).
* what Chromium reports for screen readers, when `DESK_A11Y_DUMP` is set

A development build also prints what pages say, load and call: their console, the files that apps'
pages ask for, the loads that are refused and each bridge call of an app. None of that is in the
log. `terminal` prints all of that. It is the only function in the two crates that names `stderr()`.
The surface probe and the bundler are commands that a developer runs in a terminal, without a core.
They keep `eprintln!`, each under an `#![expect]` with its reason.

**The checks.** Each root of the two crates denies `clippy::print_stderr` outside its tests, so
`just check` and `just check-shell` find it with the other lints. As a flag of the command it needed a
run of its own, and with other flags clippy checks every crate again (ADR 0946). The lint sees only the
macros, so `scripts/shipped-lints.test.mjs` also looks for `stderr()` in both sources, and that each
root denies it.

### Consequences

* Good, because `desk log`, the CLI and an agent see what the shell and the boot report, beside what
  the core does.
* Good, because a thread that draws does not wait for the disk to say something.
* Bad, because lines that still wait when the process is killed, or when it ends without that wait,
  are lost. They are lost too when the disk takes longer than that. Before, a line was on stderr
  when `eprintln!` returned.
* Bad, because there is one more thread, and up to 1,000 lines in memory, each of up to 8,000
  characters and its fields.
* Bad, because a failure that stops never says how many lines were left out. The count waits for
  that place's next line.
* Bad, because masking goes by a field's name, as ADR 0031 says. A secret in a sentence is not
  masked.
* Bad, because a start that ends with `exit` or `abort`, or in a crash, leaves no `start.log`.
* Bad, because a release desk prints less. `updates/restart.log` has less after an update, and so
  has what `upgrade-smoke.sh` and `e2e/smoke/update-two-hops.sh` keep of a desk's output. What it
  reports is in its `logs/desk.log`.
* Bad, because the echo of a development build may wait for whatever reads stderr, as it did before.
* Neutral, because the spec sets no longest message. The front cuts one at 8,000 characters, which
  is what `log.write` takes from a caller. The spec describes a channel as a caller, `core` or
  `perm`, and that text does not change here.
* Neutral, because desk-core still prints 12 lines, and desk-crash and desk-mcp one each. A front in
  desk-boot is not there for them: desk-boot depends on the first two, and only the CLI depends on
  desk-mcp.

### Confirmation

* `crates/desk-boot/tests/reports.rs` and `reports/bounds.rs`: a line said before there is a core is
  in its log once there is, with when it was said. A start without a core leaves its newest lines in
  `start.log`. One that says nothing, and one that is no desk's, leave the file as it is. A failure
  said fifty times a second writes three lines in any minute, with the counts. A hundred subjects at
  once write thirty, and another place is not held back. A secret field is masked in both files.
  What is on stderr is checked for each kind of process, each in a process of its own.
* **Saying a line does not wait for the disk.** In one of these tests, `desk.log` is a pipe that
  nothing reads, so the thread that writes to it waits. 1,501 lines are said meanwhile. About 1,000
  of them are then in the log, the others are counted, and the newest has `saidAt`.
* `crates/desk-core/tests/reports.rs`: the desk's own channels are in `desk.log` and in what
  `log.tail` answers, beside the core's and an app's. An entry made without a core is as the log
  would have it.
* Three tests of the shell provoke a line and read it back with `log.tail`: an instance without an
  adapter, a layer whose images come late, and a paint without a texture, 120 times for each of two
  surfaces.
* `scripts/shipped-lints.test.mjs` checks the two commands and the `stderr()` in both sources. Both
  lints are clean on macOS.
* **The rules matter to a test.** The code of the front, the core's two new functions and the
  shell's three lines were changed in 37 ways, one at a time, and the tests of each were run. Two
  more changes, to comments only, were the controls, and both passed. In the first run the tests
  noticed 27. Tests were added, and for the line about a frame the test now has two surfaces. The
  ten that were missed were run again, and the tests noticed nine. The one that is left is whether a
  file of exactly 1,000,000 bytes is one line shorter.

### What is not known

* None of this has run on a desk. No test covers what the process itself does with its front: the
  start in `main`, and the waits for the last lines. They were read.
* No test has a thread that the OS does not start.
* What saying a line costs the caller was not measured.
* Once the core is gone, or where the thread did not start, the lines that went for want of room are
  not counted in what is printed. This was found by reading.
* A search of this repository found three readers of a desk's stderr: `upgrade-smoke.sh` and two e2e
  specs, which run a development build. Those look for a line about safe mode, which the echo
  prints, and for one about the settings. What reads it elsewhere is not known.
* The code for Windows and Linux was read and not run. The one line that only they print uses the
  same front, and the imports that only macOS uses are marked so.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code. `crates/desk-boot/tests/reports.rs` and
`crates/desk-core/tests/reports.rs` check that the shell's and the boot's reports reach `desk.log`.

## Pros and Cons of the Options

### The same front without the thread

* Good, because a line is in the file when `say` returns, and nothing can be lost.
* Bad, because the thread that draws waits for the disk, and for whoever holds the log's lock.
* Bad, because a line said under a lock that the core also takes can stop both for good.

### A logging library behind a facade

* Good, because the facade is well known, and other crates could use it.
* Bad, because it is a new dependency, which this work adds none of.
* Bad, because `desk.log` would have a second writer, or the library's lines would need a second
  path into the core's log.
