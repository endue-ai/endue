---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# She works behind the person's window without taking their hands

Builds on [ADR 0784](0784-the-persons-hands-win-an-agents-input-waits-while-they-use-the-computer.md)
(the person's hands win), [ADR 0790](0790-her-threads-reach-windows-outside-the-desk-calm-over-other-apps.md)
(her rim on another app's window) and [ADR 0670](0670-eris-says-how-far-along-she-is-at-milestones.md) (how far
along she is). Issue 1733.
Amended by [ADR 1015](1015-a-mouse-act-goes-into-its-window-and-leaves-the-pointer-to-the-person.md): on a Mac
events do reach one window, so a click and a scroll borrow nothing; what only the pointer does asks first.

## Context and Problem Statement

The person wants to keep writing while Eris fills a spreadsheet in another window. Today her clicks
and typing go out on the pointer and keyboard the person uses: ADR 0784 makes them wait while the
person types, then sends them into whatever app is in front, which is the person's. Her presses by
element already run through Accessibility without touching the pointer, but she cannot put text into
a field that way, cannot see a window that another one covers, and nothing tells the person that she
works back there, how far she is, or when she is done. How can she work in a window behind the
person's while they keep the pointer and the keys, and how does the person see it without being cut
into?

## Decision Drivers

* The pointer and the keys stay the person's while they work; her work behind them uses neither
* Where an app exposes nothing to Accessibility, she asks once instead of fighting for the pointer
* The person sees that she works behind, how far she is, and the window itself when it is covered
* Her "done" never talks over what the person is writing
* No new OS permission; testable on fakes and a clock

## Considered Options

* Accessibility only behind the person: set a field's text (`AXValue`) and press by element, a card
  to borrow their hands for anything else, and the HUD for what she does there
* A second, virtual pointer and keyboard per app (posting events to a process)
* Bring her window forward between the person's keystrokes, at each pause

## Decision Outcome

Chosen option: "Accessibility only behind the person", because macOS sets a field's value and
presses a button in a window that is not in front without moving the pointer or the focus, every
part of it reuses what the desk has (the act pipeline, the hands rule's input age, the HUD, the
attention signals), and it asks for nothing new. Events posted to a process do not reach most apps
that are not in front, and taking the front between keystrokes is the fight ADR 0784 ended.

* `computer.ax.set {element, value}` puts a field's whole text in place of what it holds, through the
  same guard, approval, runs board and stop as every act; like a press it never waits for the hands.
  `endue.computer.fill` is her tool for it: it reads the field first and answers the text before and
  after, and its undo (`endue.computer.unfill`, run by the desk's undo stack) puts the text back.
* `look` at an app that is not in front pictures that app's own window (ScreenCaptureKit captures a
  covered window) and tells her to work there by element.
* While the person works (`Control::busy`: their own input within 5 s, the desk's own events left out
  as ADR 0784 leaves them), an agent's click, drag, scroll, move, typing or keys waits for a card that
  borrows their mouse and keyboard, asked at every act whatever the task allows; its preview starts
  `borrow your mouse and keyboard: ` and the card says it in the person's language. A yes lends their
  hands to that agent until 20 s pass without one of its posted acts. A click that brought an app
  forward over the person's answers which app to give the front back to.
* `computer.activity` carries `behind: true` for an act whose app is not the one in front. After an
  agent's act behind, the runtime alone hears `computer.behind`: the app, its front window's number,
  and whether less than half of that window shows; while it is covered, a PNG of that window alone
  (at most 720×450 pixels) comes along at most once a second.
* Her HUD, while she thinks, says "Working behind in {app} · your mouse and keyboard stay yours" under
  her progress, with the picture while the window is covered, for 15 s after her last act there. It
  hides while the screen is shared, as the HUD does.
* A spoken turn whose work went behind holds its answer while the attention signal `typing` holds,
  and says it at the person's pause, a minute later at most.

### Consequences

* Good, because the person types on while she fills the window behind, and sees her there.
* Good, because a field she filled is one "undo" away, as the desk's other changes are.
* Good, because nothing new is asked of the OS, and nothing reads what the person types.
* Bad, because apps that expose little to Accessibility (canvases, games, some Electron apps) can only
  be worked with borrowed hands, one card each time the person works.
* Bad, because `AXValue` replaces a field's whole text and some apps take it without their own
  formatting or validation until the field loses focus; she reads the field back in the answer.
* Bad, because the borrow card is told apart by its preview's words, which the core and the card
  share, not by a field of its own.
* Bad, because the picture comes only after her acts, so a window she reads without acting does not
  update on the HUD.

### Confirmation

`crates/desk-computer/tests/busy.rs` tells the person's own input apart on a fake clock.
`crates/desk-core/tests/computer/behind.rs` sets a value behind with no posted event, asks to borrow
while the person works and lends after a yes, says `behind`, and pictures a covered window for the
runtime alone. `apps/computer/tests/fill.test.ts` covers fill, its undo, look behind and the give-back
hint; `apps/permissions/tests/approval-borrow.test.ts` the cards; `packages/runtime/src/eris/hud-behind.test.ts`
and `behind-done.test.ts` the HUD and the pause; `apps/eris/tests/hud.test.ts` the page. By hand on a
Mac: type in one app while she fills a Numbers sheet behind it.
