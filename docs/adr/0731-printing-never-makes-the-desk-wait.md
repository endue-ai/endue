---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# Printing never makes the desk wait

Amends [ADR 0431](0431-what-the-shell-and-the-boot-report-goes-to-the-log.md) (what the shell and the boot report).

## Context and Problem Statement

On 2026-12-13 a development desk froze whole while a window showed "Loading…": no window answered,
no click did anything. A sample of the running process showed the main thread idle, and CEF's IO
thread and all fourteen bridge workers waiting to print a line to stderr. `just dev` starts the app
through Launch Services with stdout and stderr on two FIFOs (`scripts/dev-macos.sh`), and two `cat`
processes read them. Those readers had gone with the session that started them; the app holds the
FIFOs open for reading and writing, so a write never fails, it waits. After 16 KB (a development
build prints each bridge call and each `app://` answer) every print waited forever. The IO thread
answers `app://` requests (`app_scheme.rs`), so no page could load, and the bridge workers hold the
calls the pages wait for. ADR 0431 says saying a line never waits for the disk or the core; it still
waited for the terminal. How does printing stay unable to hang the desk, whoever reads the output?

## Decision Drivers

* No thread that serves the desk waits for whoever reads its output, in any build
* Every print is covered, ours (`report::terminal`, `eprintln!` in `desk-core`) and Chromium's, and
  the processes CEF starts
* Output that is read still arrives whole and in order
* No change to the terminal's own descriptor, which the shell that started the desk shares

## Considered Options

* A relay of the process's own on fd 1 and 2
* Make `report::terminal` queue its lines for a thread
* Set `O_NONBLOCK` on stdout and stderr
* Fix `scripts/dev-macos.sh` only

## Decision Outcome

Chosen option: "a relay of the process's own on fd 1 and 2" (`desk_sys::stdio`, feature `stdio`).
Before CEF starts, the desk puts a pipe of its own on fd 1 and 2 with `dup2`. One thread always
drains that pipe into memory, at most 1 MiB per stream, and counts what does not fit; another writes
from memory to where the output went before, and is the only thread that may wait for it. When the
old place reads again, a line says how many bytes were left out. The processes CEF starts inherit
the new pipes. A regular file or `/dev/null` is let be. `Reports::flush` waits for the relay too, so
a desk that ends gives its last lines the same 500 ms (`report::END`).

A queue in `report::terminal` alone leaves `eprintln!` in `desk-core` and Chromium's own logging
waiting. `O_NONBLOCK` changes the open file the starting terminal shares, and makes `eprintln!`
panic when the pipe is full. The script alone leaves any other launcher that stops reading, and a
terminal paused with Ctrl-S, able to hang the desk.

### Consequences

* Good, because a desk whose output nobody reads keeps working; output beyond 1 MiB is dropped and
  said to be.
* Good, because one place covers every print in the desk and its CEF processes.
* Bad, because two more threads per stream, and up to 2 MiB held while the reader is gone.
* Neutral, because on Windows nothing is relayed: the desk there starts without a console pipe.

### Confirmation

`crates/desk-sys/tests/stdio.rs`: a child process whose stdout and stderr are pipes nobody reads
prints 4 MiB to each and ends (with the relay), and still waits after 3 s without it; output that is
read arrives.
