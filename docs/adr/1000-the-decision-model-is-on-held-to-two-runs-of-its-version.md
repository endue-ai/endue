---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# The decision model is on, held to two runs of its version

Builds on [ADR 0472](0472-a-short-line-runs-without-the-brain-through-one-catalogue.md) (a line's act),
[ADR 0971](0971-which-control-a-step-means-is-asked-of-the-decision-model.md) (a step's control) and
[ADR 0798](0798-a-decision-reaches-the-desk-within-six-tenths-of-a-second.md), which left the thresholds `null`
until endue AI's relay could be scored.
Amended by [ADR 1007](1007-in-a-large-window-the-likeliest-controls-are-asked-about-once-more.md): windows of
more than sixty controls have limits of their own.

## Context and Problem Statement

With no thresholds the desk never asks the decision model: every line its own rules do not take waits some
4.4 seconds for Eris's brain. endue AI now asks `typesafe/jev-1.16`. How sure must an answer be, when
the same model asked the same lines twice does not answer quite the same, and what holds if endue AI goes back
to the version before?

## Decision Drivers

* A wrong act is worse than a slow one
* A limit found on one run is partly luck
* endue AI chooses the version, on its own schedule

## Considered Options

* The limits of one run, and 0.05 more for any other version, as the scorers print them
* The stricter limit of two runs, and for any other version what the version before needs
* Leave the decision model off

## Decision Outcome

Chosen option: "The stricter limit of two runs, and for any other version what the version before needs", because
both halves were measured: a second run moved a limit by up to 0.10, and with 0.05 more the version before would
have done two or three wrong acts of 112 and pressed one wrong control in each language.

The 226 lines of `score_decisions` and the 125 steps of `score_controls` were asked of both versions, twice each, in
the relay's own body and answer shape. Of what a listed choice can do, right at the version's own limit:

| | 1.13 | 1.16 | wrong at 1.16 |
| --- | --- | --- | --- |
| a line's act, Korean | 88 % from 0.76 | 93 to 96 % from 0.65 | 1 of 114 |
| a line's act, English | 85 % from 0.73 | 99 % from 0.48 | 1 of 112 |
| a step's control, Korean | 31 % from 0.97 | 82 to 87 % from 0.86 | 0 of 59 |
| a step's control, English | 62 % from 0.92 | 87 % from 0.83 | 0 of 67 |

What is not done at the limit goes to the brain, as before. The two limits that are fixed in code were tried on 1.16
too (`score_ends`) and stay at 0.9: of 80 lines cut off mid-thought none or one was taken for finished, a lone "어",
which the word list of ADR 0611 makes wait where the voice does not sound finished; of 36 turns that left something
undone one was taken for done.

### Consequences

* Good, because most short lines and steps in Korean and English no longer wait for the brain.
* Good, because going back to the version before is safe with no release of the desk.
* Bad, because the limits come from the lines they are judged on. Picked on half of the lines and tried on the
  other half, 1.16 was wrong in about 1 of 100.
* Bad, because the lines and windows are made up: how it does on real ones shows only in the log.
* Bad, because the answers were asked of the model straight from where endue AI runs: how many reach a desk within
  its 600 ms (ADR 0798) is not in them. A late one costs that wait, and the brain takes the line.
* Neutral: other languages stay `null` and go to the brain.
* Neutral: in these two the model judges the end of a turn before her check does (ADR 0801), so only in the others is
  she told that her check may end it ([ADR 0993](0993-her-check-brings-her-answer-and-ends-the-request.md)).
