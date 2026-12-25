---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A runtime e2e run has eight workers on a computer with room, and records no trace on it

## Context and Problem Statement

The runtime e2e (`just test-e2e`) has four workers on every computer. The number is from the time of the
WebKit container with 3 GB (ADR 0018); ADR 0144 kept it when the engine became headless Chromium, and
#48 measured 17 Chromium processes and 2.6 GB with it. The full run is the longest check of a change to
a page: it took 13 minutes here. On a computer with sixteen cores four workers leave most of
them idle, but several agents share that computer, and a run that takes it whole slows the others down.

Playwright also recorded a trace of every test and threw it away when the test passed. How does a run
finish sooner without taking the computer from the rest?

## Decision Drivers

* A person or an agent hears of a broken page sooner
* No run takes the computer from the work beside it, and WindowServer stays out of it (ADR 0018)
* A failed test still explains itself
* One command, with nothing to set

## Considered Options

* Eight workers where there is room when the run starts, else four; a trace when asked for
* Eight workers always
* Four workers always, and only what a test costs made less

## Decision Outcome

Chosen option: "eight where there is room, else four", because eight finish in 15 seconds what four do in 24
(25 spec files, 138 tests), for a fifth more processor time and 4.6 GB of memory at most instead of 2.6 GB. A
computer that is idle has both to give; a busy one has not, and there four are kind to the rest.

* Room is: twelve cores or more, a load average of the last minute below half of them, and no other run
  of these tests on the computer (`workersFor`, `scripts/e2e/plan.mjs`). A second run gets four, so two
  have twelve between them at most. Windows tells no load, so it has four.
* A run never has more than eight, whatever `--workers` asks for. `just perf-opening` measures with one.
* CI has what its runner's cores give, as before.
* On a person's computer no test is recorded (`trace: "off"`). A failed one is run again with
  `just test-e2e <file> --trace on`. CI records and keeps the failed ones', for nobody can run a test
  again there.

### Consequences

* Good, because the full run, 1,055 tests, takes 2 minutes with eight workers and 3.5 with four, where it
  took 13. Most of that is the pages, which come as one script each now (`packages/runtime/e2e/bundles.ts`).
* Good, because a passing test no longer pays for a record nobody reads: 25 spec files took 372 seconds
  of processor time instead of 547.
* Bad, because a test that fails once in many runs leaves no trace of it here. The screenshot, the error
  and the page's snapshot stay.
* Bad, because the same run takes a different time on a busy computer. A run right after another counts as
  one on a busy computer too, for a minute.

## More Information

Amends ADR 0018 and ADR 0144 (four workers a run). `docs/qa/TESTING.md` says how to run it.
