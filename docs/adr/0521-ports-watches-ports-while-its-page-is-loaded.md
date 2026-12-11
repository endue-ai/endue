---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Ports watches ports while its page is loaded, and agents wait through a command

Builds on ADR 0448 (Ports samples only in sight), ADR 0520 (the stop after a review), ADR 0113 (a
notice opens its app) and ADR 0070 (the desk unloads pages out of sight).

## Context and Problem Statement

Nothing on the desk tells the person when a port they care about is taken, opens to the network, or
when a server an agent or a closed tab started is left running for hours. Agents that start a server
sleep and try again until it answers. Ports samples only while its window shows, so it sees none of
this when it matters.

## Decision Drivers

* A change is told once, without the window in front, and never as a stream of notices
* With nothing to watch, nothing runs: no program and no timer
* What was left behind is cleared in one review, never by itself
* An agent waits for a port without polling, and the wait ends by itself

## Considered Options

* Watch in the core (a new watcher process the core keeps)
* Watch in Ports' page while it is loaded, also out of sight
* Watch only while the window shows

## Decision Outcome

Chosen option: "in Ports' page while it is loaded", because it needs no core change and the page
already samples; what it cannot do (watch with the page unloaded) is said beside the watches.

* Watches are data: `endue.ports.watches`, a list of `{ id, kind: port | network | left | project, on,
  port?, project?, minutes?, megabytes? }`. Its default, the first run's list, is the three that need
  no subject, all off: open to the network, left for more than 30 minutes, left holding more than 500
  MB. A port's and a project's watch are added from a row and can be removed; every switch writes the
  whole list back.
* Out of sight, Ports samples every `endue.ports.watch-interval` seconds (15, 5 to 300) while a watch
  is on, and nothing otherwise. In sight it keeps its own pace. Once the desk unloads or closes the page
  nothing is watched; the store keeps when a watch last looked, so the next load says since when not.
* A port's, the network's and a project's watch tell changes: their first sample after they are on or
  after a load is only looked at. Left behind is a condition: a process PT-01 marks `left` is told when
  it passes the age (from the library's `since`) or the memory, once for all left watches, and again
  only after it stopped passing. What was told is kept in memory for the session.
* One `ui.notify` per sample at most, from the catalogs, never with a command line; several changes are
  one notice that counts them and names their ports. The desk's `desk.notify.open` narrows the window to
  those ports (or to Left behind); the newest 20 notices are kept for it.
* The sweep (`endue.ports.sweep`, beside the Left behind filter) lists every left process as the newest
  sample has it, with why, how long and how much memory, and the total; none is checked. Its Stop is
  ADR 0520's stop of the checked ones, in one review, each with the same-process check: the sweep keeps
  the start times it showed.
* `endue.ports.wait` (`port`, `state: taken | free`, `timeoutSeconds` 1 to 120, 30) is read-only. Each
  second it runs the library's one-port reader for the ports that have a wait, and nothing more; a
  sample is taken only to name a listener in an answer. It answers the state, or `timeout` with what
  holds the port. A wait ends with its answer or its timeout, as the bridge tells a provider nothing
  when its caller goes away. `endue.ports.left` lists the left processes with their rule, since, what
  they were and why, filtered by project, owner or run (the owner or run they have or had).

### Consequences

* Good, because nothing new runs in the core, and with every watch off nothing runs at all.
* Good, because an agent's wait costs one small read a second, for as long as it waits.
* Bad, because closing Ports' window ends its watches; the list says so, and since when nothing looked.
* Bad, because "told once" is per session: after a load a left process still past its threshold is told
  again, and the other watches start from what they see.

## More Information

[Issue #851](https://github.com/endue-ai/endue/issues/851), part of
[#847](https://github.com/endue-ai/endue/issues/847); `apps/ports/README.md`.
