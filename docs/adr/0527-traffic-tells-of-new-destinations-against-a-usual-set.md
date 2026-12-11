---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Traffic tells of new destinations against a usual set

Builds on ADR 0449 (Traffic looks and blocks nothing), ADR 0525 (networks and countries come from a
database the person brings), ADR 0526 (the window and its New), ADR 0113 (`ui.notify` and
`desk.notify.open`), ADR 0412 (owners, and a run's process id) and ADR 0520 (Ports' reviewed stop).

## Context and Problem Statement

The desk logs the commands an agent runs, not where the processes they start connect. A person wants to
be told, once, when a program or an agent's run starts sending data somewhere it has not been seen to
send before, and to see for a run the whole list of where it connected. The journal keeps 168 hours at
most; a usual set should run for weeks. What is "usual", whose is it, which rules tell, and how does a
notice stay quiet enough to be read and safe from the agent it is about?

## Decision Drivers

* Off until the person turns it on; nothing watched while the page is gone
* An agent cannot silence the notice about its own run
* A notice says what happened in a sentence, never a command line, and no address unless asked
* The same judgement in the window, in the notice and in `endue.traffic.destinations`

## Considered Options

* Judge against the journal's hours only
* A summary per owner, fed by every look and kept in the app's store
* A desk-wide service outside the app

## Decision Outcome

Chosen option: "a summary per owner", because it outlasts the journal's hours at a few kilobytes an
owner, needs no new desk API, and lives and stops with the page like the rest of Traffic.

* **Owners.** A usual set is a program's (an app's, an agent program's or a container image's name), or,
  for a run or a terminal tab, its project: the folder it works in, as `desk.agents.runs` and
  `endue.terminal.sessions` answer it. Two runs in one folder share a set, the same agent in two folders
  does not. Git is not asked: the folder is the project. `system` and `unknown` have a set each.
* **The summary** (store key `usual`): per owner, when it was first seen, and per network number and
  per country the first and last time it was reached. Kept for `endue.traffic.baseline` days (14, 1 to
  90), at most 400 owners and 400 values each, written at most once a minute. An owner first seen less
  than a day ago is **still learning**: its rows say so and it raises nothing but the two rules below
  that need no baseline.
* **Rules are data** in `endue.traffic.rules`, each on or off, under one switch, `endue.traffic.notices`
  (off). The first time the person turns notices on, every rule is on. New network and New country judge
  a look against the set as it was before it. A run reaching out is New network or country for a run
  with `access: agent` while it runs; it names the agent and the first line of its prompt (60
  characters), and replaces the other two for that run. Large upload sums `bytesOut` to one destination
  over the last M journal minutes (5) and tells when it passes N megabytes (50), again only after it
  fell under. A listed address or range (IPv4 or IPv6) tells whatever the baseline. Without a network
  file New network judges by country; without a place file the window says what is missing.
* **One notice** per owner and rule an hour; one look's several destinations are one notice that counts
  them. Warning for a run reaching out and a listed address, info for the rest. The address is added
  only with `endue.traffic.notice-addresses` on. The desk's click opens the window at that destination,
  live and unfiltered. The last notice per owner and rule and each destination's verdict are kept
  (store key `judged`), so a reload repeats nothing.
* **Marked as usual** (store key `marked`) covers a network, or an address the database places in none,
  for one owner. A mark is not fed into the summary, so removing it lets the next reach tell again.
* **Stops** are on the destination's detail, not on the notice: Stop this process runs Ports' reviewed
  `endue.ports.stop` with the pid and its start time, Stop this run the runtime's `desk.agents.stop`,
  each shown only while `cmd.list` offers it. Traffic stops nothing itself.
* **Settings an agent cannot change.** `notices`, `rules`, `baseline` and `notice-addresses` join the
  keys `desk.settings.set` refuses.
* **A run's destinations.** `endue.traffic.destinations` with `run` gives each destination a `verdict`
  (`usual` or `new`, the first the rules gave it, `usual` once marked) and `learning: true` while the
  project's set is. `desk.agents.runs` now also answers each run's `access`, `cwd` and `prompt`.

### Consequences

* Good, because it is all in the app: the desk gains no service, and `specs/` does not change.
* Good, because a marked or still-learning owner is explained in the window, not silently skipped.
* Bad, because with the window closed nothing is watched, and a day of learning means a new program
  tells nothing on its first day.
* Bad, because the folder stands for the project: two checkouts of one repository are two projects.
* Bad, because `desk.agents.runs` now answers each run's prompt to the apps allowed to call it.

## More Information

[Issue #856](https://github.com/endue-ai/endue/issues/856), part of
[#852](https://github.com/endue-ai/endue/issues/852); `apps/traffic/README.md`.
