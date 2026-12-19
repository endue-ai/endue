---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Eris keeps a task shown once, or a way of hers that worked, as a skill

Builds on [ADR 0622](0622-the-person-teaches-eris-a-phrase-for-a-run-of-steps.md) (a phrase for a run
of steps), [ADR 0123](0123-eris-uses-the-computer-under-computer-grants-and-approvals.md) (the act
pipeline with its approvals) and [ADR 0628](0628-eris-offers-a-habit-as-a-routine.md) (an offer made
once). Amends [ADR 0784](0784-the-persons-hands-win-an-agents-input-waits-while-they-use-the-computer.md)
only in what it reads of the person's input: still no input tap.

## Context and Problem Statement

A person who exports the same report every week does the same presses each time; Eris could do them
in seconds if she knew them (#1736). Two ways to learn them: keep a way of her own that ended well,
and watch the person do it once between "watch this" and "done". Both must say steps a later run can
find again after windows move, never points; must not write down a password; must keep the values
that change each time open; and a run must take the computer pipeline with its approval tiers. How
is a task written, how is the person watched, and does watching need a new OS permission?

## Decision Drivers

* Steps by app, role and title, as the accessibility tree names them, never by points
* Nothing the person types is read as keys, and a secure field's value is never written down
* No new OS permission if the desk's Accessibility grant is enough (ADR 0784 chose no input tap)
* A mark on screen for the whole watch, with a way to end it from any app
* A run is Eris's acts through the pipeline: allowlist, approval card, runs board, hands, stop
* A step whose element is gone is found again and the skill fixed, not failed forever

## Considered Options

* Watching: a CGEventTap (listen only) for mouse and keys, which macOS grants under Input
  Monitoring; AXObserver notifications per app (focus and value changed, app activated) with
  presses found some other way; or steady Accessibility reads with the OS's count of presses
* Storage: a new store of skills, or protocols (ADR 0622) with a step on the computer
* Repair: a decision model given the window's elements, or a turn of hers whose trail says the step

## Decision Outcome

Chosen options: "steady Accessibility reads with the OS's count of presses", "protocols with a step
on the computer" and "a turn of hers", because they need no new permission, read no key, run
through what the desk already has, and fix a step with the same trail that keeps her own ways.

* **A step** (`ComputerStep`, `desk_computer::steps`): `open` an app, `press` an element, `set` a
  field to a value, or `keys` (chords). An element is its role and its title, else its description;
  a field's contents never name it. A press into a field and the text after it are one `set`; a
  field's later value replaces its earlier one; chords in a row are one `keys`. What no step can say
  (a point with nothing named under it, a drag, a scroll, a window moved, a document opened, a
  secure field) is counted as `left`.
* **Her way** (`computer.steps.trail`): each act of an agent that ended well is written on its
  turn's trail, in memory for the newest eight turns; the element under a click and the field typing
  goes into are read just before the act. When a turn of hers ends `completed` with no failed call
  and a trail with nothing left and at least two steps besides opens, she says "Shall I remember how
  I did this?" through her offers (ADR 0625); a no is not asked again this session, and a way
  already kept, or a repair turn, is never offered.
* **Watching** (`computer.watch.start` / `.stop`, `computer.watched`): every 120 ms the core looks
  at the app in front, its focused element (a secure field's value dropped as it is read) and
  `Computer::presses`, the window server's count of left-button presses
  (`CGEventSourceCounterForEventType`, as ADR 0784's `CGEventSourceSecondsSinceLastEventType`); at a
  new press it reads the element under the pointer (`AXUIElementCopyElementAtPosition`) and the app
  whose window is there. The desk's own windows are never steps. The banner (`computer.activity`
  `watching`) says she watches over every app for the whole watch, with Done, and holds no stop key,
  so the person's Escape stays theirs. "done", the banner's Done, "never mind" and the stop end it;
  thirty minutes end it without a word. macOS only: elsewhere `presses` is `unsupported`.
* **Why no Input Monitoring**: no event tap is made and no key event is seen. The presses are a
  count, which says nothing of where or of any key, and the person's typing is read only as the
  field's value through Accessibility, which the desk already holds; the trade is the one below.
* **Blanks**: a value that looks like a date, a week, an amount or a number, or that goes into a
  field named for one, becomes a blank (`skill-blanks.ts`). The card after "done" (or a yes to her
  offer) lists the steps in words, ticks "Changes each time" where she guessed, lets the person
  change and name each blank, asks a name and, if they want, a time and days. Kept, it is a protocol
  in `desk.eris.protocols` of steps `{ kind: "act" }` with its `blanks`, up to 50 steps; a time makes
  a routine (ADR 0500) that calls `desk.eris.skills.run`. A date and a week fill themselves from
  today in the shape shown (2026-W51 becomes this week's); any other blank is asked in words.
* **Running**: said by name, or by the tool, each step goes to `computer.steps.run`, which finds
  the app by bundle id and the element by role and exact title (the window in front, then the whole
  app with its menus, waiting up to three seconds) and acts as `agent:eris` through the pipeline; one
  run is one task, so "Allow for this task" covers its later steps. Only its start and end are said.
* **Repair**: a step answered `gone` is handed to her as a line of her own ("in Numbers, the step
  … finds no Export any more"); her turn finds what does the same and does it, and the step her trail
  shows replaces the kept one. If her turn finds nothing the run stops and she asks to be shown again.

### Consequences

* Good, because a task shown once runs in seconds by name or at its time, under the same approvals
  as her other acts, and fixes itself when a button is renamed.
* Good, because no new permission is asked and no key is ever read: a password typed in a secure
  field leaves no trace, and the card says that something was left out.
* Bad, because a look every 120 ms can miss a field's last keys when the focus jumps at once (the
  field is read again when the focus leaves it, which covers most), and a click is placed where the
  pointer is at the next look, not where it went down.
* Bad, because keyboard shortcuts, drags and gestures the person makes are not seen: only presses,
  focus and values are. A task that needs them is shown with the mouse, or kept from her own way.
* Bad, because from one demonstration a value's changing is a guess; the card is where it is fixed.
* Neutral, because her per-act step log with pictures (#1734) can later give the trail its frames;
  the trail keeps the steps only.

### Confirmation

`crates/desk-computer/tests/steps.rs` (step writing, secure fields, the 50-step cap) and
`tests/watch.rs` (looks into steps, the desk's own windows, presses into fields, secure fields).
`crates/desk-core/tests/computer/steps.rs`: Eris's acts in a turn are its trail; the person watched
on the fake between start and stop is steps and a secure value never appears; kept steps run as her
acts with her card, and a gone element answers `gone`; agents are refused. `packages/runtime/src/
eris/skill-blanks.test.ts`, `skill-steps.test.ts`, `skill-words.test.ts` and `skills.test.ts`
(watch, card, keep, run with a week filled, repair, her offer). `apps/computer/tests/banner*.test.ts`
(the banner while she watches, Done). By hand on a Mac: say "watch this", export a report in
Numbers, say "done", keep it, rename the button, run it, and see no Input Monitoring prompt.

## More Information

`docs/ko/desk-structure.md` has no section on teaching Eris; none changes. Issue #1736.
