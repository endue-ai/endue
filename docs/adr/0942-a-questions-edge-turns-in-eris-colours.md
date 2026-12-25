---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# A question's edge turns in Eris's colours

Follows [ADR 0917](0917-a-permission-prompt-has-two-answers-and-allow-lasts.md) and
[ADR 0941](0941-an-agents-approval-has-one-allow-and-it-lasts-as-long-as-the-core-lets-it.md). Makes
an exception to the design system's rule that only the star moves on its own
([design-system.md](../design-system.md)).

## Context and Problem Statement

A permission prompt and an agent's approval card wait in front of the whole desk until the person
answers. Their edge was the dialog's grey hairline, the same as the palette's or a crash card's, so a
question that blocks work looked like any other panel. The person asked for the edge to go round in
Eris's colours.

## Decision Drivers

* A waiting question is seen at once, over any window.
* Her colours come from the theme's `eris*` tokens, so every theme and scheme keeps its own gold.
* Reduced motion and forced colours are honoured.
* Only these two cards move: the star keeps its meaning everywhere else.

## Considered Options

* A ring of her gold and frost that turns round the prompt and the approval card.
* A still ring in her gold.
* Keep the grey hairline.

## Decision Outcome

Chosen option: a ring that turns. A 2 px conic gradient of `--desk-eris-gold-deep`, `-gold-light`,
`-frost` and `--desk-eris` sits on the card's edge (`::before`, masked to the ring) and turns once in
ten slow motion steps (`--desk-motion-slow` × 10). Reduced motion zeroes the motion tokens, and a
`prefers-reduced-motion` rule stops it too, so the ring stands still; forced colours hide it and keep
the system's own edge. The grants list and every other panel keep the dialog's hairline.

### Consequences

* Good: a question over the desk reads as hers to answer, in the theme's own colours.
* Bad: the permissions frame repaints while a card waits; it shows only while a question is open.
* Bad: the screen check's "only the star moves on its own" has one more exception to remember.
