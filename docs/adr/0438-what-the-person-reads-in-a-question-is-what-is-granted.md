---
status: accepted
date: 2026-11-21
decision-makers: Team endue
---

# What the person reads in a question is what is granted, in front, and never answered by a stray press

## Context and Problem Statement

The permission prompt and the approval card are where the person decides (ADR 0078, ADR 0190). A
scope was shown as the caller wrote it but matched after normalising, so a path that reads as one
folder could grant another; a reason could carry line breaks and direction characters; any app's
overlay shown later stood above the prompt and took its keys; and a click or an Enter already on its
way landed on whatever button a new question put under it. What does the person see, and when does
a press count?

## Decision Drivers

* The text on the prompt is the scope the engine grants
* The question is in front of everything while it waits
* A press counts when it was meant for the question
* Answering stays one press or one key once the question has been seen

## Considered Options

* Normalise what the prompt shows, and leave the rest as it was
* Refuse what does not read plainly, put the asker on top, and hold the allowing answers a moment

## Decision Outcome

Chosen option: "refuse what does not read plainly, put the asker on top, and hold the allowing
answers a moment", because each closes a way the person could be shown one thing and answer another,
and a moment's wait costs nothing to someone reading the question.

* `perm.request` refuses a path pattern not written in its normal form (`${home}` spelled for `~`
  passes) and a host or program name holding a control character or one nobody sees
  (`crates/desk-text`); the reason shows as one plain line of at most 280 characters (`prompt_text`).
* The overlays of the built-in app that asks the person (perm:manage) stand above every other
  overlay, and another overlay shown while one of them is up takes no focus.
* A new prompt or card takes no key in its first moment. Main's arming delay (ADR 0335,
  `apps/permissions/ui/arming.js`) landed first and does this: keys answer nothing for `ARM_MS`
  and a key pressed then stays swallowed until it is released, while a pointer press answers at
  once. It replaced this branch's own 600 ms hold on the allowing buttons.

### Consequences

* Good, because a caller cannot word a scope or a reason to read as less than it is
* Good, because an app's overlay cannot stand over or take the keys from a waiting question
* Bad, because a person who knows the answer waits 600 ms before Allow takes it

## More Information

`crates/desk-core/src/prompt_text.rs`, `core_perm.rs`, `packages/runtime/src/surfaces.ts`,
`packages/runtime/src/apps.ts`, `apps/permissions/ui/view.js`,
`apps/permissions/tests/arming.test.ts`.
