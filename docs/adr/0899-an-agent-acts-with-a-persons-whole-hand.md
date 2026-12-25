---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# An agent acts with a person's whole hand, gives the pointer back, and stops when it gets nowhere

Extends [ADR 0123](0123-eris-uses-the-computer-under-computer-grants-and-approvals.md),
[ADR 0784](0784-the-persons-hands-win-an-agents-input-waits-while-they-use-the-computer.md) and
[ADR 0830](0830-she-works-behind-the-persons-window-without-taking-their-hands.md).

Amended by [ADR 1010](1010-an-app-that-shows-nothing-is-not-the-one-in-front.md): where an app that
shows nothing has the keys, the one in front is brought forward before a key goes out.
Amended by [ADR 1015](1015-a-mouse-act-goes-into-its-window-and-leaves-the-pointer-to-the-person.md): on a Mac only a
drag and what is no app's window take the pointer there and back.

## Context and Problem Statement

An agent could click, double-click, type, press keys, scroll and drag in a straight line. It could not
Command-click a second file, hold a button, draw round a corner, open a control's menu or step a slider. A
shortcut pressed the key where a US keyboard has the letter, so on a German or French layout another one went
out. Apps that take no typed characters stayed empty. An app had to run before it could be named. After a click
the pointer stayed where the agent left it. And when a press did nothing, or a display was unplugged, the turn
went on with the next step, and the next, until its fifty calls were spent. What does an agent need to do what a
person does, without being more in their way?

## Decision Drivers

* What a person does with a mouse and a keyboard in one motion is one act, asked for once.
* The person's hand comes first: their drag, their pointer, their clipboard.
* A turn that gets nowhere ends early and says so.

## Considered Options

* Gestures planned as beats in the driver, with the stops in the core (chosen).
* Raw events (button down, move, button up) as tools.
* Stops written into the model's instructions.

## Decision Outcome

Chosen: gestures as one act each, because a stop, an approval and a check can then hold the whole of it, and
nothing is left pressed.

* **A click and a drag** take `modifiers`, `hold` and, for a drag, up to 50 points on the way. A stop or a failure
  lets go of every button and key. A control's own actions (`press`, `show-menu`, `increment`, `decrement`, `pick`)
  are one tool. Where an app offers no press, a press is what a person means by it: a field gets the keys, a row is
  chosen, a control that has only a menu opens it, and a row that offers nothing is clicked where it is.
* **Text by paste** (`type { paste: true }`) for an app that drops typed characters: what the clipboard held is
  kept, the text is marked as not to be kept by clipboard managers, and what was there is put back, also when the
  paste failed, unless something newer was copied. A clipboard that cannot be put back whole is not touched. When
  it could not be put back after all, the agent is told the text went in, so it is not pasted again.
* **Shortcuts** press the key that types the letter on the layout in use, asked of the system.
* **Opening by name** (`open`) finds an installed app by the name the person says, in their language or its own.
* **An app brought forward is looked for in front.** From macOS 14 an app that asks from behind is told yes and
  nothing comes, and Eris asks from behind from her second app on. So the desk asks one way after another until the
  app is there: plainly, by the app's own `AXFrontmost` (with Accessibility; its other windows come along, so a
  window asked for alone is raised once more), then through Launch Services. When none brings it in two seconds she
  is told so. An app that opened behind is asked for once more, unless the person went to another one meanwhile. On
  X11 the window manager is asked, and what came of it is looked at.
* **The pointer is given back** after an agent's click, drag or scroll, when the person was at the computer within
  two minutes and has not moved it since. While they hold a mouse button down, an agent's input waits. App verbs
  (`computer.do`) and spoken commands wait and borrow the same way.
* **Getting nowhere stops it.** The same act that changed nothing twice is refused the third time; after five acts
  in a row that changed nothing the next waits for a look; both are forgotten after ten minutes. When a display was
  added, taken away or moved since the look, a press at a place is refused once. In one answer of the model, the acts
  on the screen after one that failed, changed nothing or is unsure are not run, and the model is told so.

### Consequences

* Good, because selecting, holding, drawing and stepping work, each under one card.
* Good, because a turn in vain ends after two presses instead of fifty calls.
* Good, because the person finds their pointer and clipboard where they were.
* Bad, because a button that is meant to be pressed three times without showing anything has to be pressed another
  way, or the person asked.
* Bad, because a paste is seen for a moment by a program that watches the clipboard and ignores the mark.
* Bad, because where a menu follows the pointer, giving the pointer back can close it. With nobody at the computer
  it stays.
* Bad, because Launch Services brings an app forward as its Dock icon does: one without a window may open one.

### Confirmation

`crates/desk-computer/tests/practice.rs` (clicks, holds, drags past points, layouts, text in five scripts, an app
behind that gets the keys) and `crates/desk-core/tests/practice.rs` (paste, the pointer, displays that moved) on a
real screen; the order of the ways an app is asked for in `crates/desk-computer/src/forward.rs`;
`crates/desk-core/tests/computer/gesture.rs`, `outcome.rs`, `launch.rs` and `hands.rs` on the fake;
`crates/desk-core/tests/eris_chain.rs` for acts after one in vain. The layout read, the clipboard's return, the
installed apps and an app brought forward from behind have not been run on a Mac yet.

## Pros and Cons of the Options

### Raw events as tools

* Good, because anything can be made of them.
* Bad, because a turn that ends between down and up leaves the button pressed, and each needs a card.

### Stops in the model's instructions

* Good, because no code.
* Bad, because it is the model that is stuck.

## More Information

#1094. Giving the pointer and the clipboard back follows opensky (MIT, `app/pointer.js`, `app/paste.js`). Which way
of asking brings an app forward from behind was measured by others, on macOS 26:
[Hammerspoon 2](https://github.com/cmsj/Hammerspoon2/issues/228) and
[Halo](https://github.com/Rheinmir/halo/issues/13); Apple says that [asking does not guarantee
it](https://developer.apple.com/documentation/appkit/passing-control-from-one-app-to-another-with-cooperative-activation).
Carbon's `SetFrontProcessWithOptions` still works there too, and is deprecated since macOS 10.9.
