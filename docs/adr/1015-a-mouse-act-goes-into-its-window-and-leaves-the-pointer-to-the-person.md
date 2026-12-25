---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A mouse act goes into its window and leaves the pointer to the person

Amends [ADR 0784](0784-the-persons-hands-win-an-agents-input-waits-while-they-use-the-computer.md) (what waits for
the person's hands), [ADR 0830](0830-she-works-behind-the-persons-window-without-taking-their-hands.md) (no events
posted to an app, and what a card borrows), [ADR 0899](0899-an-agent-acts-with-a-persons-whole-hand.md) (the pointer
goes there and back), [ADR 0925](0925-her-hand-is-a-small-round-light-in-the-arrows-place.md) (when the arrow
hides), [ADR 0974](0974-eris-does-small-things-without-asking.md) (a small act never borrows the pointer on a card),
[ADR 0985](0985-a-small-act-asked-for-in-everyday-words-runs-with-no-model.md) (a scroll brings its app forward) and
[ADR 0886](0886-a-held-voice-cuts-her-and-a-lone-stop-ends-her-work.md) (which lines stop her).

## Context and Problem Statement

Eris presses most controls by name, which needs no pointer. What names no control is pressed at a place, and a scroll
always is one. For these the desk took the system's pointer to the place, pressed, and gave it back. A Mac has one
pointer. A person who reads a page while she scrolls it had their arrow pulled to the middle of the window and back at
every turn, and what they were pointing at was no longer under it. Waiting for a second of rest (ADR 0784) does not
help someone who is reading: a hand that lies still is not a hand that is away. And the place given back is where the
arrow was, not where they were about to go.

Nor did saying so help: told "don't take my mouse" while she worked, she kept it as something to remember and went on.

ADR 0830 had left events to one app out, because most apps that are not in front take none. How can she click, scroll
and point with the person's pointer left where it is?

## Decision Drivers

* The person's pointer does not move for an act that can do without it, whether their hand is on it or not
* An act does what a hand's would: the same press in the same window, or none
* What needs the pointer asks for it, however small the act is
* An act is not slower than it was, and one in the window in front waits for nobody's hand
* A macOS that lacks a call the desk uses goes on as before

## Considered Options

* Hand the events of a mouse act to the app whose window it is, with the window and the place in it
* The same, and tell the app through the window server that it is the active one, so that its window can stay behind
* Accessibility alone: no act at a place
* The pointer as before, with a longer wait for the person's hands

## Decision Outcome

Chosen option: "hand the events to the app whose window it is". On a trial window for each of AppKit, WebKit and
Chromium (macOS 26.5, seven targets, three presses each) every press arrived, within 80 to 280 ms, once the event said
the number of its window *and* where in the window it is, and a move went before it. Without the place none arrived:
that is what ADR 0830 had met.

* **What goes in.** A click with any button, count and held keys, a turn of the wheel and a move go to the window
  that a hand would reach there. The keys held through a click are said by the event, and none is pressed. The system
  counts none of it as input, so an act does not look like the person's hand to the next one.
* **In front, at once.** A press in the window in front waits only while the person types: their next key could land
  in the field it opens. A turn of the wheel waits for nobody.
* **A press in a window behind brings it forward**, as a hand's does, by the public `AXRaise` and the app's
  activation. An app that is not in front takes a press for "come forward" or not at all. Since the person's keys
  would go there from then on, it waits until their hands rest; other agents than Eris ask on a card, as before.
* **A window behind is scrolled where it stands.** `endue.computer.scroll` with `app` looks for a place in the page of
  its front window that no other window covers: the middle, over and under it, then beside it. Only an app that shows
  none of its page comes forward. The place names its window (`seen`, new on `computer.input.scroll`), and the core
  scrolls nothing when another one is there by then.
* **What still takes the pointer:** a drag, because the thing dragged follows the system's pointer and would be let go
  where the person has it; the Dock and the menu bar, which are no app's windows; the picture of the person's phone,
  which passes on what a hand does. Such an act asks on the card of ADR 0830 whenever the person was there in the last
  two minutes, a small one too, and gives the pointer back. With nobody there it runs.
* **A press in vain.** A press that went in and changed nothing goes by the pointer when it is asked for once more, with
  the card: a menu or a panel of another process may take only that.
* **A move alone goes in while the person is there**, and never asks. Most Mac apps show what is under the pointer for
  the pointer only (the trial's AppKit window got the move and lit nothing), so with nobody there for two minutes the
  move takes it, and it stays there for the next look. She is told to press the control where nothing appeared.
* **"Don't take my mouse" stops her.** A line that only says so, typed or spoken in the desk's six languages, ends
  what she does on the computer at once. Her other work, and the agents she gave work to, go on: none of them has the
  person's hands. To her question for the pointer it is a no. "Don't" alone, while she works, is the stop that "enough"
  is (ADR 0886). A stop of any kind takes back a pointer that was lent.
* **The arrow stays.** It hides for her light only while an act has the pointer. For every other act the light goes out
  from the arrow to the place, and the arrow stays with the person.
* **One private call.** An app reads the place in its window from a part of the event that only
  `CGEventSetWindowLocation` sets, which CoreGraphics has and no header names; the number of the window is a field
  without a name too. This is the second exception to public interfaces after ADR 0925, for the same reason: no public
  one does it. The call is looked for when it is first needed. Where it is missing every act takes the pointer, as
  before this page.

Telling the app that it is active was left out. It works with the window left behind, and it needs a second private
interface, adds a press at no place with Command held, and leaves the app thinking that it has the keys.

Hands-free use by voice, calls, and the camera's hand keep the pointer: there the person moves it themselves.

### Consequences

* Good, because the person reads, points and works on while she clicks and scrolls.
* Good, because a scroll no longer takes the front from the app the person writes in.
* Good, because a click in the window in front no longer waits for a hand that moves the mouse.
* Bad, because a drag asks where it did not. She is told to look for another way first.
* Bad, because a macOS that changes what an app reads from an event breaks this without an error. The act then changes
  nothing, which is told to her as ever, and `just practice` shows it.
* Neutral, because Windows and Linux go on as they were: they have one pointer for all, and the card is as before there.

### Confirmation

Over a fake computer: `crates/desk-computer/tests/inside.rs` and `busy.rs` hold the rules,
`crates/desk-core/tests/computer/own_pointer.rs` and `stopped.rs` the cards, the way back and the stop,
`apps/computer/tests/forward.test.ts` the scroll, and `packages/runtime/src/eris/hands-off.test.ts` the line that
stops her. On a Mac, by hand: `cargo test -p desk-computer --test practice -- --ignored inside_` presses and scrolls
in windows of its own with the real driver and fails when the pointer moved or the system counted input.
