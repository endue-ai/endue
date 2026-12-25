---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A line that points names what is under the pointer

## Context and Problem Statement

Hand gestures move the system pointer (ADR 0510) and a line the person says carries the app in
front (ADR 0615), but the two work apart. "이거 닫아" said while the hand points at a Finder window
behind Safari closes nothing, or the wrong thing: "this" means the app in front. "이거 저기로",
said while pointing at a window and then moving the hand, has no "there" at all. How does Eris
know what the person points at, and where they point to, without watching the pointer all the time?

## Decision Drivers

* "this" while pointing means what is pointed at, ahead of the app in front
* "there" means where the pointer ended, a point a window can be placed at
* A mouse resting somewhere while the person types must not count as pointing
* The rules for the app in front hold: the switch, the apps kept out, the password managers
* No change to `specs/brain`, and nothing new that acts

## Considered Options

* Mark when the person points, and name what was under the pointer with a line that points
* Name what is under the pointer with every line
* A tool Eris calls to ask where the pointer is

## Decision Outcome

Chosen option: "Mark when the person points", because it costs nothing between lines, names the
target only when the line asks for one, and answers "this" and "there" in the same words.

* The core marks the time and point of each `hands.pointer` act, and where the pointer is when the
  runtime starts a capture that transcribes (the start of a line the person speaks; a capture that
  waits for the name is not marked). The person's line reaches the marks through `Tools::heard`.
* A line points when it holds a pointing word ("this", "that", "these", "those", "here", "there"
  and their French and German kin, matched whole; "이거", "이것", "저거", "그거", "여기", "저기",
  "거기" and their Japanese and Chinese kin, found inside words, so "저기로" counts) and was spoken
  (a start within the last 60 seconds) or came within 10 seconds of a hand act. A typed line with
  the mouse resting somewhere does not point.
* "This" is what was under the pointer as the line began: the spoken start, else the last hand
  act. "There" is where the pointer is when the line comes, named only when it moved at least 40
  points. A line takes its spoken start; nothing is kept past it.
* What is under a point: the topmost normal window there (its app, title, window id and frame)
  and, where the computer can hit-test, the control (`Computer::element_at`; macOS asks
  `AXUIElementCopyElementAtPosition` of the system-wide element), by its role and title, never its
  value. Over the desk's own window it is the desk window drawn on top there, by its id in the
  desk's words, and the point on the desk; a window popped out of the canvas is matched by its
  frame. `desk.eris.context` off names nothing; an app kept out or a password manager is named
  only as kept out, so Eris says she cannot see it instead of acting on the app in front.
* The pointed part goes first in the desk's words, ahead of the app in front, and its header
  replaces the desk's rule: "this" means what was under the pointer, "there" where the pointer
  ended. The local brains' prompt (`claude_prompt.rs`) says the same. "이거 저기로" is done with the
  tools the brain already has: placing the window by its id at the point.

### Consequences

* Good, because "이거 닫아" while pointing at any window closes that one, and "이거 저기로" has a
  place to go, with the same words for every brain.
* Good, because nothing watches the pointer: two marks and the line, read when a line comes.
* Bad, because a spoken line's "this" is where the pointer was when listening began, not the
  moment the word was said; a person who starts speaking and then points gets the earlier spot.
  The word's own time needs the recogniser's timings (later).
* Bad, because a line after the wake word is not marked as spoken; it points only after a hand act.
* Bad, because "that", "here" and "there" are common words: a spoken line that holds one names
  what was under a resting mouse. The header says what the part is, so the brain can weigh it.
* Bad, because the desk's window rects do not follow the canvas zoom (ADR 0550) yet, so over a
  zoomed desktop the desk window named may be the wrong one.

## More Information

Amended by ADR 0877: a runtime capture that asks for her voice taken out marks the start of the
spoken line at its first words heard while no line of hers plays, not as it opens.

Issue #1282 (JV-12), part of epic #1289. Builds on ADR 0510 (hand gestures) and ADR 0615 (the app
in front). Windows and Linux name the window under the point but no control until their drivers
hit-test.
