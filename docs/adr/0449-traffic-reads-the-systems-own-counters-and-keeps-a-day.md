---
status: accepted
date: 2026-12-08
decision-makers: Team endue
---

# Traffic reads the system's own counters and keeps a day of them

Builds on ADR 0412 (process owners), ADR 0125 (the Trash is the only removal) and ADR 0356 (an append
keeps no version).

## Context and Problem Statement

A person who lets agents run wants to know where they connect to and how much goes there. System Map
draws what listens and who talks to whom, but nothing measures amounts, keeps a history, or joins a
connection to an agent's run. How does the desk see that without sitting in the way of the traffic?

## Decision Drivers

* Nothing is installed, nothing runs as root, and no connection goes through the desk
* Looking at traffic makes none: no name is looked up unless the person says so
* What cannot be seen is said, so an empty list is not taken for a quiet computer
* The history stays on the computer, small, and the person's to throw away

## Considered Options

* A network extension or packet capture
* A local proxy that programs are pointed at
* The byte counters the system keeps, read through its own programs

## Decision Outcome

Chosen option: "the system's own counters", because they need no privilege and cannot break a connection.

* **Readers.** macOS: `/usr/bin/nettop -L 1 -n -x`. Linux: `ss -H -n -t -u -i -p -e` at `/usr/bin/ss`
  or `/usr/sbin/ss`; its UDP sockets have no counters, so their bytes are unknown, not zero. Any other
  platform is `unsupported`. `@endue-ai/owners` says whose each process is.
* **A connection is its protocol and two ends.** What moved is how far its counters grew between two
  looks. A counter that fell is a new connection. What a connection carried before the first look of the
  page is not counted, since nobody saw when it went.
* **Three zones, by address alone.** This computer and your network are counted; only an address outside
  is a destination.
* **Names.** The table is always read by number, because a name hides the address its zone is judged
  on. With `endue.traffic.lookup-names` on, the same program runs once more with names (`nettop` without
  `-n`, `ss` with `-r`) while an address outside has none yet, twice at most for each. No sample waits for
  it, and no other program or call looks a name up.
* **The journal** is one append-only file for each UTC hour, `~/.endue/traffic/journal/<hour>.jsonl`: a
  JSON line for each minute, owner and destination (`{ v: 1, minute, owner, address, ports, bytesIn,
  bytesOut, connections }`) and one a minute for each of the other zones, with its count alone. A minute
  may have several lines, which add up; a line that is cut or of another `v` is skipped.
* **What goes, goes to the Trash**: the oldest hour files past 20 MiB or past `endue.traffic.keep` hours,
  and the whole folder on `endue.traffic.clear`. Clearing is the person's command, and an agent cannot
  change `keep` or `lookup-names`.
* **It looks only from its page**, every two seconds in sight. Closed or unloaded it sees nothing, and
  the window says from when to when. No background service is added.

### Consequences

* Good, because no program behaves differently while Traffic looks.
* Good, because #855 and #856 read one model, and an agent reads the same.
* Bad, because a connection that opens and closes between two looks is missed, what is said in one is
  never known, and other users' processes are not all seen.
* Bad, because `nettop` costs about a quarter of a second of one core for each look.
* Bad, because two Traffic windows in sight at once both write the journal, and its amounts then count
  twice.
* Bad, because a cleared journal is still in the Trash until the person empties it.

## More Information

[Issue #853](https://github.com/endue-ai/endue/issues/853), part of
[#852](https://github.com/endue-ai/endue/issues/852); `apps/traffic/README.md`.
