---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# In a large window the likeliest controls are asked about once more

Amends [ADR 0971](0971-which-control-a-step-means-is-asked-of-the-decision-model.md) (a window's controls go in up to
eight questions asked at once), [ADR 0976](0976-several-steps-in-an-app-go-in-one-call-each-found-by-its-words.md) (once for each
state of the window) and [ADR 1000](1000-the-decision-model-is-on-held-to-two-runs-of-its-version.md) (its limits).

## Context and Problem Statement

A page in a browser has 90 to 300 controls. The decision model takes sixty in a question, so such a window is asked
about in two to six questions side by side. On a desk watched for an hour none of eleven such picks was sure
enough to be pressed, and each step waited for Eris's brain. Each part knows nothing of the others: what is meant and
what is only like it both stand out, each in its own part, and the pick counts for less by as much. The limits came
from windows of 9 to 38 controls. How does a step find its control in a large window without her brain?

## Decision Drivers

* A wrong press is worse than a slow one: one step in a hundred at most
* Her brain takes over four seconds, an answer of the model a quarter of one
* The relay's contract stays as it is

## Considered Options

* One more question among the likeliest controls and what stands nearest to them
* One more question among the likeliest alone
* A lower limit for large windows, other words in the question, or smaller parts
* As it was

## Decision Outcome

Chosen option: "One more question among the likeliest controls and what stands nearest to them", because it presses
ten more steps in a hundred, and no more wrong ones. Twelve made-up windows of 105 to 225 controls, 313 steps in Korean
and English that no control is called just so, 242 of which mean one, asked twice of `typesafe/jev-1.16`:

| | right, of the 242 | wrong, of the 313 |
| --- | --- | --- |
| as it was, at 0.86 and 0.83 | 167 to 172 | 3 |
| one answer, at the lowest limit there may be | 174 to 177 | 3 |
| once more among the likeliest alone | 142 to 145 | 2 to 3 |
| **once more among the likeliest and what is near** | **190 to 195** | **3** |

Its first choice is right for 227 or 228 of the 242: it finds the control, and is not sure of it. Alone the likeliest
say too little of where they stand, and the model says none of them more often. Other words told
it that it sees one part of a window, and parts of thirty: neither did better than the first row's way.

* **The second question** (`which_control_again`). Of each part the relay tells the three likeliest. Those with one in a
  hundred or more, three in the middle and nine at most, held the control that was meant 479 times of 484. They and the
  controls nearest to them in the order of the screen fill one question of sixty, each under the key it had.
* **When.** Where a window takes several questions and the first answer is not as sure as its limit: 175 of the 313
  steps. A window that one question holds would be the same question again, and is asked about once.
* **The wait** is one, 1.5 seconds for both.
* **The limits** (`control-thresholds.json`) are three: `whole` for a window in one question, as before; `parts` for the
  first answer about a large one, which may press half of the wrong ones there may be; `again` for the second, with
  what the first pressed counted in. Each is the stricter of two runs. English alone would do with 0.80 for `again`,
  but limits chosen on one half of the windows pressed 3 in a hundred wrong in the other half's English steps, and one in
  a hundred where both languages have one limit. So both are held to 0.97 and then 0.89. No other version of the model was
  tried on these windows: of one only an answer it is wholly sure of counts.
* **The log** tells how sure the answer was, and `before` it the first.

### Consequences

* Good, because in a large window eight steps of ten that mean a control need no answer of her brain, not seven.
* Good, because the set, the scorer and the limits now know large windows.
* Bad, because a step that stays unsure waits for two answers first, a quarter of a second more.
* Bad, because the windows are made up. How real ones do shows only in the log.

### Confirmation

`crates/desk-intent/tests/controls_again.rs` (what is asked about, and when nothing is), `tests/controls.rs` (the limits,
the set), `crates/desk-core/tests/computer/choose_again.rs` (two answers and their limits, the one wait, the log).
`score_controls`, fed the recorded answers, asked for exactly the questions that had been measured.
