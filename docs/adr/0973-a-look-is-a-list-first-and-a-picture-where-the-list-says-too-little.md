---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A look is a list first, and a picture where the list says too little

Changes [ADR 0898](0898-how-eris-sees-the-screen.md) (every look had a picture and a record for each
element) and keeps its numbers and its places. Builds on
[ADR 0897](0897-an-act-goes-to-what-the-agent-saw.md) (an act goes to what she was told of).

## Context and Problem Statement

`endue.computer.look` answered with a picture of the display and a JSON record for each element. The
picture costs about 1,400 tokens, its capture and its upload, at every look, though most apps name
everything a person can press. The records were long: 136 bytes each in a window of 300 things, so an
answer cut at 16 KB lost most of the window, and what was lost was only on the picture. How much does
she need to be told to press the right thing, and when does she have to see it?

## Decision Drivers

* Each look is read by the model before the next act, so what it says decides how fast she is.
* What is told must be enough to act on, and she must know when it is not all.
* Text from an app or a page is data: a button's name must not pass for the rest of the list.
* Some windows tell nothing of what is in them: a drawing, a game, a map, a row of bare icons.

## Considered Options

* The list alone where it says enough, with a picture where it does not or she asks
* A picture every time, smaller
* The list alone always, and a second tool for a picture

## Decision Outcome

Chosen option: "The list alone where it says enough, with a picture where it does not or she asks",
because it saves the picture where nothing is lost and never leaves her guessing for a round.

* **A line for each thing** (`apps/computer/ui/list.js`): `104 CheckBox checked @312,540: Wi-Fi`. The
  number to act on it by, the role, its state in words, its place, and last what it is called, on one
  line: whatever a page names a button, it stands after the colon. A line takes 40 bytes where a
  record took 136, so a window of 300 things stays whole. Nameless wrappers are left out, and so are
  the words inside a control that is called by them. `offscreen` says that a thing is out of sight, and
  `40 inside` that what it holds was not read.
* **When a picture comes too** (`tooLittle`): nothing there can be pressed by a name, fewer than two in
  three controls have one, or a quarter of the window is one thing the list says nothing of (an image,
  a canvas, a page not read to its end). `screenshot: true` asks for one, `false` for none, and a
  display named by its id is always pictured.
* **The numbers.** Those drawn on a picture stay 1 to 99. What is in the list alone has three digits,
  100 to 999, and both go on from look to look, so an old number never leads to another control. The
  tools that take a number take both.
* **Deeper.** A look reads 20 levels down, not 8, for a page's controls lie deep; 300 things still.
* **Places** mean the same without a picture: 0 to 1000 across and down what one would show.

### Consequences

* Good, because a look of an app that names its controls costs a third of what it did, and takes no
  capture.
* Good, because every thing in the list can be acted on by its number, not only what the picture had
  room for.
* Bad, because an app that names its controls wrongly is not found out by a picture unless she asks.
* Bad, because what a control can do besides being pressed is no longer listed; `control` says it when
  it is not there.

## More Information

`find`, `wait` and `zoom` answer with records as before. Which control a step means, told from this
list, is ADR 0971.
