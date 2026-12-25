---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Eris uses the iPhone's apps through iPhone Mirroring, by the words on their screens

Builds on [ADR 0898](0898-how-eris-sees-the-screen.md) (the computer reads words itself),
[ADR 0897](0897-an-act-goes-to-what-the-agent-saw.md) (an act goes to what the agent saw) and
[ADR 0650](0650-eris-keeps-promises-by-time-or-event.md) (timers and reminders). Amends
[ADR 0784](0784-the-persons-hands-win-an-agents-input-waits-while-they-use-the-computer.md) and
[ADR 0830](0830-she-works-behind-the-persons-window-without-taking-their-hands.md) in what counts as the
person's hands.

## Context and Problem Statement

Some things are only in an app on the phone: a delivery, a taxi, a bank. macOS shows the iPhone in a window
of iPhone Mirroring, which takes the pointer and the keyboard. That window is one moving picture: it tells no
button, no field and no title. A model that looks, chooses a point, presses and looks again takes 5 to 10
seconds a press and misses small buttons; and what the phone's apps are for is often money. How does Eris put
last week's order in the cart in the time a person would take, and leave the paying to the person whatever the
model believes?

## Decision Drivers

* A press every second or two, not every ten
* The core, not the model's instructions, keeps payment, passcodes and Face ID the person's
* What a card says is what is on the phone's screen
* Nothing of the phone leaves the computer to find a button

## Considered Options

* The words on the phone's screen, read on this computer, are its controls; many steps in one call
* The model looks at a picture and names a point for each press
* A helper app or a debugger connection on the phone (WebDriverAgent)

## Decision Outcome

Chosen option: "words are its controls". It needs nothing on the phone and no cable, and the words are what
the person would press too.

* **One tool, many steps.** `endue.computer.phone` opens the mirror and an app by the name under its icon (or by
  the phone's search), then takes up to 20 steps in one call: words to tap, text to type, a scroll, Home or
  Return, a place for what has no words. Each step waits until its words stand still in two readings, 120 ms
  apart, and scrolls on for them up to three screens. It answers the lines the screen shows at the end. The
  search forgives spaces, marks and one misread letter in four.
* **The way is kept.** When a task ends well, the words pressed are kept with what was asked, in the setting
  `endue.computer.phone-ways` (40 at most), never what was typed. Opening the same app tells her of them, so the
  next time all steps go in one call. Settings, What Eris keeps, shows and erases them.
* **The core names the control.** For an act in the mirror's window the core reads the words round the place
  itself, and they are the control's name: on the card, in the risk table, and in the look right before the press.
* **What stays the person's.** An agent's press on words that pay, order or send money, or beside them in the
  same row, is refused before any card; so is one on what asks for a passcode, a password or a face, a digit
  under such words, and typing while the screen asks for one. No setting and no allowance changes that. A phone
  whose screen cannot be read takes no press. The tool hands such a step back (`person`), and gives the front back
  to the app the person had there.
* **What the person paid for is looked after.** `desk.eris.phone-order`, which only the computer app may call,
  looks at the mirror's words once a second after her stop, ten minutes at most, until they say that an order was
  placed. Eris says so; a timer counts down to its arrival, read off the phone, and she tells of it five minutes
  before. It ends when the window closes and when the person stops her. The words are looked at and not kept.
* **The island waits with the person.** Until the order is placed her island says that she waits for them, a
  minute at most, sets no number of her line apart as one to say back, and asks for no next line. What got done
  then shows in its place, with the count under it.
* **The desk hears the computer app's calls.** `Commands.watchApps` tells the desk of the commands the core asks
  an app to run, as `watchRuns` does its own, and what each answered. A press in another app's window is so that
  app's row with her thread to its window, as [ADR 0790](0790-her-threads-reach-windows-outside-the-desk-calm-over-other-apps.md)
  meant; until now only the desk's own commands were heard, and the phone's steps are her task's.
* **The keys that asked are no work.** Input that came up to 0.4 s after the person's line was sent does not make
  her press wait for their hands or ask to borrow them.

### Consequences

* Good, because the four presses of the example take about as long as a person's, with one model call before and
  one after.
* Good, because the refusal is in the core, tested in the desk's six languages, and holds for any agent.
* Bad, because a button with only a picture on it has no words: she names a place for it, and the core knows only
  the words near it. A pay button without a word near it would not be known.
* Bad, because the mirror shows one phone, needs it near and locked, and newer versions of macOS bring its window
  to the front, so she cannot work there behind the person's window.
* Bad, because the words that say "ordered" and "arrives" are lists, in six languages; an app that says it
  otherwise is not noticed, and nothing is promised then.

### Confirmation

`crates/desk-core/src/computer/phone_tests.rs` and `crates/desk-core/tests/computer/phone.rs` (names, refusals,
one card), `crates/desk-computer/tests/busy.rs` (the keys that asked), `apps/computer/tests/phone.test.ts` (steps,
ways, the hand-over, the pace), `packages/runtime/src/iphone/*.test.ts` (ordered, arrives, the count and the
reminder). By hand on a Mac with an iPhone: ask for an earlier order to be put in the cart, see her stop at the
payment, pay, and see the count; time each press against 1.7 s.
