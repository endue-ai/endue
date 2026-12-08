---
status: accepted
date: 2026-12-08
decision-makers: Team endue
---

# A release's optimization is chosen from measurements

Part of the Rust build's floor (#918, #919). Keeps ADR 0430, whose guard catches panics.

## Context and Problem Statement

`Cargo.toml` says how a development build is optimized, with the measurement behind it. Of a release it
said nothing, so what people install was built with Cargo's defaults by omission. Only the packages'
symbols were decided on: `scripts/package-build-env.sh` stripped them all (#629), so a crash report of an
installed desk named no function. Which profile should a release be built with?

## Decision Drivers

* A crash report of a release names the function that panicked
* A panic unwinds, so the shell can catch it
* Start-up and motion, which the person feels, then the size of what they download
* The time of a build, which each release and each package made by hand takes

## Considered Options

* Cargo's defaults: no link-time optimization past a crate, 16 codegen units
* Thin link-time optimization
* Full ("fat") link-time optimization with one codegen unit

Each with the functions' names kept, as Cargo does by itself, and with all symbols stripped.

## Decision Outcome

Chosen option: "Cargo's defaults", with the functions' names kept, because no other candidate made the desk
faster. `Cargo.toml` now says so in `[profile.release]`, and the packages no longer strip their symbols.

* Among those that keep the names, the frames and the drag step differ no more than one's own three runs
  do, and the start-up by 3 %.
* Full link-time optimization makes the two programs 56 MB smaller on disk, 7 % of an installed desk's
  815 MB. A clean build takes 13 minutes in place of 4, and each gate that builds with `--release` waits too.
* Thin link-time optimization makes them no smaller, and takes 6 minutes.

### What was measured

Mac16,9 (Apple M4 Max), 16 cores, 64 GB, macOS 26.5.1, 2026-12-08.

| Candidate | `endue-desk` (MB) | `endue` (MB) | Clean build (s) | Compose, p95 (ms) | Its CPU, p95 (ms) | Compositor's start (ms) | Drag step, p95 (ms) | Start-up: ready, first frame (ms) | Load average: build, bench, start-up |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| defaults | 110.0 | 51.5 | 255 | 0.585 | 0.114 | 33.4 | 0.287 | 2226, 2247 | 25.7, 5.9, 5.7 |
| defaults-stripped | 79.5 | 35.0 | 257 | 0.636 | 0.114 | 33.8 | 0.297 | - | 7.6, 5.8 |
| thin | 109.8 | 50.6 | 351 | 0.721 | 0.118 | 36.9 | 0.264 | 2186, 2194 | 10.5, 5.8, 5.9 |
| thin-stripped | 80.2 | 35.0 | 350 | 0.506 | 0.104 | 35.3 | 0.261 | - | 5.9, 5.9 |
| fat | 72.7 | 32.6 | 776 | 0.687 | 0.112 | 34.5 | 0.279 | 2257, 2263 | 5.2, 5.0, 4.6 |
| fat-stripped | 61.4 | 26.8 | 778 | 0.665 | 0.152 | 34.0 | 0.356 | - | 11.7, 4.4 |

`node scripts/release-profile.mjs` takes these numbers on the reference machine, one candidate after
another:

* **Clean build**: the shell and then the CLI, as `just package-shell` builds them, in an empty target
  folder. The sizes are of the two programs in it, before they are packaged and signed.
* **Compose, its CPU, the compositor's start**: the compose bench, 15 windows at 2560x1440. The median of
  three runs.
* **Drag step**: one step of a title-bar drag on a desk of 13 windows, the shell's test
  `a_drag_step_of_a_thirteen_window_desk_fits_in_half_a_frame`. The median of three runs.
* **Start-up**: `just perf-app`'s start-up spec, a second start with six files, on a release bundle. It is
  run for the candidates that are still in. The bundle's `desk-shell` and `desk-boot` have debug
  assertions, as in `just perf-motion`: without them the desk lets no spec drive it.
* **Load average**, over one minute, as each measurement starts. The bench and the start-up come after a
  build, and wait up to five minutes for it to fall to 6.

### What a crash report says

`crates/desk-crash/examples/release_panic.rs` was built with each candidate, on macOS with Rust 1.99, and
its report read.

| Candidate | The function that panicked, in the backtrace |
| --- | --- |
| defaults, thin, fat | `release_panic::the_function_that_panics` |
| defaults-stripped, thin-stripped, fat-stripped | `__mh_execute_header`, as on every other line |

A stripped candidate is out. Its report has no addresses either, so its functions cannot be found out
afterwards: what is left is the panic's message and the line of code it came from. With Cargo's defaults
the names take 47 MB of the two programs on disk, and 6 MB once they are compressed (gzip).

### Consequences

* Good, because a profile can be chosen again in the same way, when the compiler or the code has changed.
* Good, because a profile that takes the names from a report fails a test.
* Bad, because the numbers are one machine's, on one day. No other platform was measured.
* Bad, because on Windows a program's names are in a `.pdb` file, which the package does not hold: a
  report names no function there, whatever the profile.
* The profile is also of what else is built with `--release`: the window manager the runtime's tests run
  as WebAssembly, the CLI of the app e2e, and the compose bench of `just perf-compositor`.

## More Information

[Issue #919](https://github.com/endue-ai/endue/issues/919), part of
[#918](https://github.com/endue-ai/endue/issues/918); `scripts/release-profile.mjs`,
`crates/desk-crash/tests/release_backtrace.rs`.
