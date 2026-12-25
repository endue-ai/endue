---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# One command checks a change with what reads it, all at once

## Context and Problem Statement

Before a push a change is checked with `just check`, `just test` and, for the desk's own program,
`just check-shell`. They run one command after another: on a Mac with sixteen cores 11 minutes and 17 seconds
after a change to the core, with three of the cores at work on average. Nothing says which of them a change
needs, so an author runs them all for a word in a document, or picks by hand and leaves out one that
mattered. The workflows are started by hand (`docs/qa/TESTING.md`, "Checks by change"), so what an author
leaves out may be seen by nobody before the merge.

How does an author learn sooner whether a change is sound, without a check that mattered being left out?

## Decision Drivers

* The answer comes soon enough that nobody is tempted to skip it
* A check is left out only where nothing it reads changed
* No second list of commands to keep beside the justfile's

## Considered Options

* `just verify`: the justfile's own commands, side by side, without those that read nothing the change touched
* The same, running everything for every change
* Leave the choice to the author, with a table to look it up in

## Decision Outcome

Chosen option: "`just verify`", because the same checks then take 4 minutes and 48 seconds. Most of that is
from running side by side. Little is from leaving out: of the last 60 changes on `main` 57 needed the Rust
tests, all 60 vitest and 51 every runtime e2e.

* What a change is: the branch against `origin/main`, and what is not committed yet.
* The commands are read from the justfile (`scripts/verify/tracks.mjs`), so a line added to `just check` runs
  here too. The short ones always run.
* What reads what is in `scripts/verify/plan.mjs`, by folder, and in doubt a check runs. A test looks at every
  path that the Rust, TypeScript and runtime e2e tests name, and fails when a change to one of them would leave
  that check out (`scripts/verify.test.mjs`).
* Cargo builds one thing at a time in a folder, so its commands wait for each other's builds, not for each
  other's tests.
* Clippy checks every crate of ours again when its flags are others than the last time. So the lints with the
  same flags follow each other, and the crates that may not print to stderr say so in their source
  (ADR 0431), not in a run of their own: four runs of clippy where the recipes had six.
* Beside cargo there is room for vitest with half of the computer, and the runtime e2e follow it. With all
  three at once the load average reached 80 and nine tests failed, most of them out of time. The runtime e2e
  takes its workers (ADR 0938) by how busy the computer was before this command's own work.
* What needs a built desk or a quiet computer is not started but named at the end: the app e2e and the motion
  gate (ADR 0208).
* `just check`, `just test` and `just check-shell` stay, for CI and for whoever wants one of them.

### Consequences

* Good, because an author who runs it has the answer of all three recipes, and is told what is still to do.
* Good, because without their extra run of clippy `just check` takes 24 seconds less, and `just check-shell` 51.
* Bad, because everything at once takes the whole computer for that time, and a test that is close to its limit
  may fail beside the others. Such a test is mended, not run alone.
* Bad, because a test that waits for macOS's news of a changed file fails now and then beside the rest, for the
  news come late or never while the system's service is behind. `.config/nextest.toml` tries those tests, and no
  others, twice more. A watch that is broken fails three times; one that fails now and then by our own fault is
  named FLAKY at the end and passes.
* Bad, because a test that finds a file by another way than its path in a string is not seen by the test of the
  rules. The rules name folders, not files, for that reason.

## More Information

Measured on an M4 Max with sixteen cores, with the work of other sessions beside it, after a change to
`crates/desk-core/src/lib.rs`; every command passed.

| Command | One after another | Side by side |
| --- | --- | --- |
| The short ones, with the scripts' tests | 38 s | 16 s |
| `just test-rust` | 214 s | 247 s |
| Clippy, six runs and four | 248 s | 221 s |
| The shell's tests | 27 s | 30 s |
| vitest | 149 s | 241 s |
| All of it | 677 s | 288 s |

Lints for the other systems (`just check-targets`), where a change needs them, come last and take 150 s more.
A branch that needs everything, this one, took 1165 s while other work kept the load average between 16 and 78:
the runtime e2e began after vitest, 474 s in, and took 320 s with four workers. The shell's tests took 576 s
there instead of 30, about 500 of them before the first line of their twelve new programs, which macOS checks
before it starts them.
