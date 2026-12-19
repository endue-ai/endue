---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Include spoken equivalents when ranking eligible commands

## Context and Problem Statement

A short spoken request can use a verb or script absent from a command title. The first
model turn can then spend an extra call discovering the command.

## Decision Drivers

* Keep selection deterministic, local and within the existing tool limit.
* Preserve command eligibility and approvals.

## Considered Options

* Increase the tool limit or make a second model request for routing.
* Add spoken equivalents to the terms scored by the existing ranker.

## Decision Outcome

Use spoken equivalents for calendar edits, window controls, terminal work and system
controls. The existing score, previous successful work and foreground context still
determine the order. No command gains permission to run.

### Consequences

The scripted measurement from ADR 0495 used the same 47 apps and all 46 errands with
command checks in both runs. It counts every required command named on the first turn.

| Revision | Named | Share |
| --- | ---: | ---: |
| Main at e34599a13 | 36/46 | 78.3% |
| With spoken equivalents | 44/46 | 95.7% |

Eight cases gained coverage. None lost it. The two remaining cases, system lock and volume,
made zero scripted brain calls. Both stay in the denominator. The set informed the choice of
terms, so this measures coverage on known examples. Unseen requests may rank differently.

## More Information

Run `cargo test -p desk-core --test errands_named -- --ignored --nocapture`.
See [Eris's errands](../qa/eris-errands.md) and #1732.
