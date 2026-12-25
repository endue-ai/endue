---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# An act goes to what the agent saw, and its answer says what it changed

Extends [ADR 0123](0123-eris-uses-the-computer-under-computer-grants-and-approvals.md) and the wait for the
person's hands of [ADR 0784](0784-the-persons-hands-win-an-agents-input-waits-while-they-use-the-computer.md).

## Context and Problem Statement

Seconds pass between an agent's look and its act, and more while a card waits. An element was a path of
numbers in the accessibility tree, so when a row came in above, the same path was another button. A place on
a picture was pressed whatever stood there by then; text went to whatever had the keyboard, also when the
person had turned the same messenger window to another conversation. After an act the answer was "clicked",
whether or not anything happened, so an agent pressed again and sent a message twice. On a Mac a press through
accessibility that the app had taken but not answered in time came back as a failure, which reads as "try
again". How does an act reach only what was meant, and how does the agent learn what came of it?

## Decision Drivers

* Nothing is sent to another button, window, conversation or field than the one that was looked at.
* What moves by itself (a clock, a video, a blinking caret) and what the system cannot tell stops nothing.
* A press is never made twice by the desk; whether to try again is the agent's to decide, knowing what it saw.
* The check costs little: a look at the screen, not another model call.

## Considered Options

* The core keeps what each request was shown and compares it just before the input (chosen).
* The caller passes what it saw with each act, and nothing else is checked.
* Look again after each act with a full picture and let the model compare.

## Decision Outcome

Chosen: the core compares, and a caller may also name what it saw.

* **An element is who it was.** Its reference carries its role and title, its place where nothing else tells it
  apart, and a switch's state. Another control at that path is `not_found`.
* **What a request saw is kept** (`looks`): the pictures with the windows on them, the window each tree was read
  of, and what had the keyboard, at each look and at the end of its own acts. The next act is held to it
  (`as_seen`): a place has to be in the same window and look the same; an element's window has to be the one its
  tree was of; keys have to go to the same app, window and field, and, once the person used the computer in
  between, to a window that still looks as it did. Another is `not_found`, "look again", with no card.
* **It is looked at again** once the person answered the card, and after every wait for their hands.
* **The desk's own marks are looked past.** Its ring and its hand (ADR 0785) lie over every display and let a press
  through: what an act reaches is the window the system says a press would go to, not the one on top.
* **An act has an outcome.** What the app shows is read before and after, until it has settled or a second has
  gone by: `changed`, `same`, or `unsure`, with a line on what the act was for ("it is on", "the text is in the
  field", "nothing moved: it may be at its end"). Before `same`, a small picture of the window has to be alike too.
  An app that tells nothing of its controls is waited for by its picture alone and is `unsure` when that changed.
  A save or Escape that shows nothing says nothing, nor does a press on a field that has the keys already. A
  field's own text is never in the line. What comes and goes
  by itself is no change: a notification, the Dock, the desk's own windows, a caret that blinks.
* **Sent and not answered is `unsure`**, "it may still do it, so look first": not a failure, and nothing is
  pressed again.

### Consequences

* Good, because a press aimed at a row that moved, or typed text meant for another conversation, is not sent.
* Good, because "sent twice" needs an agent that ignores `unsure`, where before it needed only a slow app.
* Bad, because an act that changes nothing takes a second to say so; one that changes something takes as long
  as the app does (`docs/qa/computer-latency.md`).
* Bad, because a page that turned at the place an agent aims at is refused although its button is still there: the
  agent has to look once more.
* Bad, because a change outside the app's own windows and controls (a file written, a sound) is `same`.

### Confirmation

`crates/desk-core/tests/computer/as_seen.rs`, `named.rs`, `through.rs` and `outcome.rs`, the unit tests of `aim.rs`,
`looks.rs`, `shown.rs` and `outcome.rs`, `apps/computer/tests/seen.test.ts`, and on a real screen the practice window
(`just practice`, ADR 0900), under a see-through window like the desk's: a window that came between is not pressed,
and a press says what it changed. How macOS and Windows answer which window a press goes to has not been tried
there.

## Pros and Cons of the Options

### The caller passes what it saw

* Good, because the core keeps nothing.
* Bad, because each caller has to do it right, and a model asked to repeat what it saw makes it up.

### A full picture after each act

* Good, because nothing is missed.
* Bad, because it costs a picture and a model's turn for each press, and the press has gone out by then.

## More Information

#1094. The re-check before and after the card follows opensky's guard (MIT, `app/controls/guard.js`,
`outcome.js`).
