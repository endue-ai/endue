---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# The Rust tests run as suites, each test a process of its own

## Context and Problem Statement

Cargo makes a program of every file in a crate's `tests/`, and `cargo test` runs the programs one after
another. The workspace had come to 682 such files. A change to `desk-core` meant 731 programs to link and
to start: on a Mac (M4 Max, macOS 26.5, other builds beside it) `cargo test` then took 15 to 21 minutes,
2 to 4 of them to build, while the tests themselves need four, one after another. Where does the rest go,
and how does a run get shorter without a test less?

* macOS checks a program the first time it starts, one program at a time for the whole computer: 0.4 s and
  15 ms for each megabyte, 1.2 s for one of ours. 731 new programs wait 14 minutes for that, however many
  are started at once. The second start takes 8 ms.
* Those programs were 46 % of the compile time of a build from nothing.
* A dependency's debug info was left to Cargo, which decides it by what else is built: `cargo test -p
  desk-core` after a full build compiled wasmtime, Boa and `desk-core` again.
* `desk-core` took 288 s of processor time as a library, and is compiled a second time with the tests
  inside it.

## Decision Drivers

* The same tests, each in a test file of its own as now
* `cargo test --test <file>` still runs one file, and the guides that name it stay true
* A run on a computer without another tool still passes
* No setting of the person's computer is touched

## Considered Options

* cargo-nextest alone, which starts the tests of all programs at once
* Fewer programs: a crate's test files as the modules of a suite
* Leaving the terminal out of the check, in the system settings of each computer

## Decision Outcome

Chosen option: "a crate's test files as the modules of a suite", run by cargo-nextest, because nextest alone
leaves the 14 minutes as they are, and a computer's security setting is for the person at it to change.

* `crates/<crate>/tests/suites/suite.rs` lists the crate's test files as modules. `desk-core`, with half of
  all the files, has six. `scripts/test-suites.mjs` writes the lists, `just test-rust` runs it first, and
  `scripts/test-suites.test.mjs` fails while a file is in none.
* A suite is declared with `test = false`. Cargo then builds it only when it is named, so `cargo test`,
  `cargo clippy --all-targets` and the check that a new test fails on the base commit go on with the files
  as programs.
* `just test-rust` runs the suites and the crates' own tests with cargo-nextest, each test a process of its
  own, as many at once as the computer has cores. Without nextest it is `cargo test --all-targets`.
* The dependencies' debug info is said in `Cargo.toml`: `line-tables-only`, as is our crates'. A backtrace
  still names every file and line; a debugger that is to show variables needs `CARGO_PROFILE_DEV_DEBUG=2`.
* `desk-core` is not optimized for tests, which takes a fifth of the processor time (288 s before, 219 s with
  less debug info, 51 s without optimization). No other crate: some of their tests compute a lot, and
  one of the compositor's that takes 8 s was not done after 5 minutes.
* What `desk-core` read calls with, serde's reader of `BridgeRequest`, keeps a place on the stack for each of
  hundreds of kinds, 3.3 MB without optimization, more than a thread has. It is compiled once now, in
  `desk-bridge` (`read_request`).

| On the same computer, the same day | Before | After |
| --- | --- | --- |
| Test build from nothing | 14 min 33 s, 4,362 s of processor time | 6 min 26 s, 2,160 s |
| Programs, and the size of `target/debug` | 738, 62 GB | 100, 14 GB |
| The first run after it | 14 min 32 s (nextest alone) | 2 min 53 s |
| A second run | 6 min 8 s; 1 min 21 s with nextest alone | 1 min 8 s |
| Build and run after a change | 15 to 21 min (three runs) | 2 min 22 s (`desk-sys` changed) |

### Consequences

* Good, because a change to `desk-core` links and starts 100 programs, not 731.
* Bad, because a change to one test file compiles its suite. `cargo test --all-features --test <file>`
  compiles the file alone.
* Bad, because a test file has to hold in two shapes: as a module of its suite and as a program. What named
  the program's root (`crate::`), or a test to start again by its whole name, had to change, and a new file
  must not do so (`docs/qa/TESTING.md`, Rules).
* Bad, because a test of `desk-core` that computes a lot takes longer. What it computes with goes into a crate
  below, as the echo tests' room did (`desk_sys::audio::fake_room`).
* Bad, because a run now writes in a minute what it wrote in six: 27,000 files and more. macOS falls behind
  with its news of changed files then, by up to 20 seconds, and a test that waits a second for such news
  fails. So the tests that watch files start first (`priority` in `.config/nextest.toml`), and a new one
  joins them. One that fails is tried twice more, for some news never comes, and is named FLAKY at the end
  when it passes then.
* Two pull requests that add a test file at the same place of a list conflict there. The script writes the
  list again.

## More Information

Code: `scripts/{test-rust,test-suites}.mjs`, `.config/nextest.toml`, the profiles in `Cargo.toml`.
CI has no cargo-nextest yet and keeps `cargo test`; adding it is for the maintainers of the workflows.
