---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Which control a step means is asked of the decision model

Builds on [ADR 0472](0472-a-short-line-runs-without-the-brain-through-one-catalogue.md) (the decision
model picks a command for a line, once its answers are scored) and
[ADR 0806](0806-a-decision-call-outlives-the-desks-wait-and-keeps-its-connection.md) (its call keeps its
connection).
Amended by [ADR 1007](1007-in-a-large-window-the-likeliest-controls-are-asked-about-once-more.md): where the
questions about a large window leave it unsure, one more is asked among the likeliest.

## Context and Problem Statement

When Eris works an app, her brain is asked before every act which control to press. An answer of it takes
4.4 seconds in the middle, and most of them only match a few words ("보내기", "the search box") with one
name of a list. endue AI's decision model picks one of up to 64 choices in about 60 ms, a third of a
second with the way there and back, and says how sure it is. It is asked today only about a person's
line, never about a window. How does it pick a control, and when is its pick good enough to press?

## Decision Drivers

* A wrong press is worse than a slow one.
* A window has more controls than a question takes, often under other words than the step's, or in
  another language.
* The relay's contract (`specs/platform/v0/decisions.openapi.yaml`) stays as it is: 500 characters of
  text, eight questions, 64 criteria of 200 characters each.
* What a person's window holds is in the question, so it goes only where the brain sends it already.

## Considered Options

* The decision model picks from the window's controls, and only a pick as sure as a scored threshold
  is pressed
* Rules alone: the same words, or the closest ones
* The brain picks, as now

## Decision Outcome

Chosen option: "The decision model picks from the window's controls, and only a pick as sure as a scored
threshold is pressed", because it is ten times faster than the brain and, unlike rules, reads "새 메일
쓰기" as "Button: 새로운 메시지".

* **The question** (`desk-intent/src/controls.rs`, `which_control`). `text` is the step, `context` the
  app and its window, and each control is one criterion, `Button: 답장`, under a key in the order of the
  screen. 60 go in one question beside `none`; a larger window goes in up to eight questions asked at
  once, 480 controls in all.
* **The answer** (`picked_control`). The surest pick, and it counts for less by as much as another
  question is sure of a pick of its own. `none` is no pick.
* **The threshold.** `controls.json` holds 14 made-up windows with 116 steps in Korean and English, 21
  of which mean nothing in their window and have to be left to the brain. desk-platform's
  `score_controls` asks the relay about all of them and prints the lowest threshold at which at most
  one step in a hundred is pressed wrongly, none in a set of this size. It is kept in
  `control-thresholds.json` with the model it was scored on. A language without one is never asked
  about, and another version of the model has to be surer.
* **Whose words.** A control's name can be a person's (a mail's sender, a chat). So a window is asked
  about only while endue AI's own brain answers, which is told the same list, and never with what a
  field holds.

### Consequences

* Good, because a step whose control has another name than the step's costs a third of a second, not a
  whole answer of the brain.
* Good, because the threshold comes from recorded answers, so a new version of the model is measured
  before it is trusted.
* Bad, because the windows of the set are made up: how it does in real ones shows only in the log.
* Bad, because until the set is scored in a language nothing changes there.

## More Information

How a step runs with this, and who asks, is the next decision; here is the question, its scoring and
the set.
