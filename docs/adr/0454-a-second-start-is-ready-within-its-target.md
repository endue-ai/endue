---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

# A second start is ready within its target

Part of the desk at rest (#930, #933). Builds on ADR 0261 (the start-up spec) and ADR 0456 (a start opens what
was open).

## Context and Problem Statement

The start-up budget has carried a target of 1,200 ms to the ready line since it was written, for a second
start with six windows open. The baseline read 1,839.5 ms on a debug build, and a release bundle read
2,197 ms on 2026-12-08: that start mounted 30 apps at once, the windows of every app that was on. Where does
a second start's time go now, and what is left to cut?

## Decision Drivers

* The number a person gets: a release bundle, not the debug build
* Each phase named with what it waits for, before anything is moved
* Nothing moved without a test that fails before it

## Considered Options

* Measure first, and move work only if the target is still out of reach
* Move work beside the engine's start or after the ready line now, whatever the measurement says

## Decision Outcome

Chosen option: "measure first", because ADR 0456 had already taken most of the start away: a start now mounts
the windows that were open, six here, beside the bottom bar and five overlays, 12 pages where there were 30.

On a release bundle the start is ready in **1,023.3 ms** (the median of three runs' medians of three
relaunches, 1,019.1, 1,041.2 and 1,023.3; first interactive frame 1,044.7), and a debug build in 1,022.1.
Nothing is moved in this change; `startup` is recorded again with the build kind in its reason.

Each phase, the median of the nine relaunches, from the process's start:

| Phase | From (ms) | To (ms) | Takes (ms) | Waits for |
| --- | ---: | ---: | ---: | --- |
| shell start | 0 | 113 | 113 | the engine's own start (CEF), not the desk's |
| core init, app registry, connectors and views | 113 | 155 | 42 | the data folder and the apps' manifests |
| webview start, webview load | 155 | 312 | 157 | the engine making the desk's page, then loading it |
| desk mount | 312 | 430 | 119 | the desk's page and its scripts |
| app list | 430 | 468 | 38 | the core's answer |
| profile start | 469 | 799 | 324 | the 12 pages mounting at once, each 338 to 379 ms |
| session restore | 799 | 1,013 | 222 | the six files opening in their windows |
| first interactive frame | 1,015 | 1,045 | 26 | the compositor |

### What is left, if the target moves

* The five overlays (Views, Universal, Permissions, Launcher, Search) mount at every start and show nothing
  until used; they share the 324 ms with the six windows. Mounting them after the ready line is #932's
  question as well, since they hold memory at rest.
* The engine's start (113 ms) and its making of the desk's page (157 ms) are the engine's own.

### Consequences

* Good, because the budget's baseline now holds the start a person gets, and a change that puts back a
  mount per app fails it (limit 1,279 ms).
* Bad, because the baseline was measured off screen (`DESK_COMPOSITOR_HEADLESS=1`, drawing under a frame
  trace), so as not to take the screen of the machine's person; a run on screen may read somewhat more.

## More Information

[Issue #933](https://github.com/endue-ai/endue/issues/933); `e2e/perf/budgets.json` (`startup`),
`e2e/perf/startup.perf.ts`, ADR 0261, ADR 0456.
