---
status: accepted
date: 2026-12-08
decision-makers: Team endue
---

# Ports shows and answers, and ends nothing

Builds on ADR 0412 (process owners) and ADR 0048 (what runs on an app's main thread).

## Context and Problem Statement

Agents, terminals and containers leave servers behind. A person sees "port 3000 is in use" and has to
find out with `lsof` what holds it, which project it is of, and whether anything still needs it. An
agent has the same question and often answers it by ending whatever it finds.

## Decision Drivers

* Who holds a port is known at a glance, and said in words as well as shown
* An open window costs little, and one out of sight costs nothing
* An agent can ask about ports without a way to end what it finds
* No secret on a command line reaches the window, an agent or the log

## Considered Options

* A page in System Map or Network
* An app that shows ports and ends processes
* An app that shows ports and answers about them, with ending left to a later decision

## Decision Outcome

Chosen option: "an app that shows and answers", because ending a process needs a review of its own,
and because the Fleet board and Traffic link to one place that only reads.

* `endue.ports` runs the programs `endue.owners` names and invokes three read-only commands. Its
  agent commands are `list`, `who` and `free`, all read-only. `open` takes filters, so another app can
  open Ports at a project, a run or some ports.
* It looks while its window shows: every two seconds, never two looks at once. What git says of a
  folder stands for 30 seconds. A command asked while the window is out of sight takes one sample
  and starts no timer.
* A source that does not answer in three seconds leaves its owner kind out. It is asked again after
  30 seconds or when the person presses Ask again, and the window says once what is left out.
* The radar is one canvas over a pure layout: the same rows, size and time give the same marks. The
  list shows the same rows, and both say the same words of one. Once a sample's motion has settled no
  frame is asked for; under reduced motion a sample is one drawing.
* Reach is "This computer only" or "Your network". What is past the network is not ours to know, so
  nothing says a port is open to the internet.

### Consequences

* Good, because the window, the palette and an agent read the same rows and cannot disagree.
* Good, because an app that links to Ports needs no permission to run a program.
* Bad, because a person who wants to free a port still has to end its process elsewhere.
* Bad, because a port opened and closed between two samples is never seen.
* Bad, because the system names only the person's own processes: another user's listener is a port
  with no owner on Linux, and is not there at all on macOS.

## More Information

[Issue #849](https://github.com/endue-ai/endue/issues/849), part of
[#847](https://github.com/endue-ai/endue/issues/847); `apps/ports/README.md`.
