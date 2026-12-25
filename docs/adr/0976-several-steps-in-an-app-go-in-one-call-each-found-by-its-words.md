---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Several steps in an app go in one call, each found by its words

Builds on [ADR 0971](0971-which-control-a-step-means-is-asked-of-the-decision-model.md) (the question to the
decision model, which nobody asked yet), [ADR 0973](0973-a-look-is-a-list-first-and-a-picture-where-the-list-says-too-little.md)
(a look is a list) and [ADR 0897](0897-an-act-goes-to-what-the-agent-saw.md) (an act goes to what she was told
of). Changes [ADR 0409](0409-a-turn-shows-its-components-and-can-be-stopped.md) (a command a stopped turn sent runs on) and
[ADR 0975](0975-eris-reads-one-set-of-rules-and-only-what-holds-for-the-line.md) (which tools every turn names).
Amended by [ADR 1007](1007-in-a-large-window-the-likeliest-controls-are-asked-about-once-more.md): in a large
window the model may be asked twice.

## Context and Problem Statement

Writing a message in an app takes Eris five or six acts, and she asked her brain before each: of 38 answers
that used the computer, 36 held one act (a Mac's log, 12-24). An answer takes 4.4 seconds in the middle, the
hand itself some 10 milliseconds. Most of these answers only find on the new screen what the plan already
said: the search field, the first result, Send. How does she do the steps she can foresee without asking
between them, while each still goes to what was meant or nowhere, and the person is asked as before?

## Decision Drivers

* Between two steps only the app and the desk take time, not the brain
* A wrong press is worse than a slow one
* What asks the person, and what they see of an act, stays as it is
* The person can stop her between any two steps

## Considered Options

* One command takes the steps in words, and the desk finds each on the screen when its turn comes
* Several acts by number in one answer, all from one look ([ADR 0899](0899-an-agent-acts-with-a-persons-whole-hand.md))
* A way kept for each app, replayed

## Decision Outcome

Chosen option: "One command takes the steps in words", because the numbers of one look end where a step opens
something new, and a kept way knows only what was done before.

* **The command.** `endue.computer.steps` (`apps/computer/ui/steps.js`) takes up to twenty steps in one app:
  `{ press }`, `{ write, in }`, `{ keys }`, `{ menu }`, `{ open }`. Each is done by the app's other tools, so the
  card for a step that sends, pays or deletes, her light, the check just before the input and the record are
  theirs. The first step that cannot be done ends the call. The answer says what was done and why it ended, and
  shows the window as a look does, so what comes next needs no look.
* **By a name, with no model** (`called.js`). The window is read again before each step. What its app, or the
  words in it or beside it, call just so is taken. Several of one name are told apart by the words round
  them, and where they are not, nothing is pressed: the answer says how they differ.
* **By the decision model, where nothing is called so.** `computer.choose` is new on the bridge, for the
  computer app alone. It asks ADR 0971's question for Eris while endue AI's brain answers, waits 1.5 seconds at
  most and answers a control only above the scored threshold. It is asked once for each state of the window. In
  a language without a threshold it answers `off`, and the step ends with the list for the brain.
* **By a number of the last look** (`stands.js`). A number means the thing it was given to. Deleting a row puts
  another in its place, so the thing is found again by its name and by the words round it.
* **It waits for what a step needs** (`finder.js`), up to 2.5 seconds after the window last changed and six in
  all, so a page may load between two steps. After a step that changed nothing the model is not asked about
  the same window.
* **Writing** sets a field's value where the app takes that. It types where the app does not, in the middle of a
  longer text, and when the next step presses keys there.
* **Behind the person's window** an app is read from its window nearest the front, for a look as well. Read
  whole, its menu bar took most of the 300 things.
* **The stop.** A command that makes several acts cannot be taken back, so brain.stop let it go on. Now every
  act on the computer for a stopped turn is refused: before its card, before its input, and when the
  person's hands or her light were waited for (`Core::goes_on`).
* **Every turn names it.** A line says what is to be done in an app and never which buttons: of nine such lines
  in six languages, eight named no command that presses one, and she had to find it first. It is pinned.

### Consequences

* Good, because the steps she can foresee cost one answer of the brain, not one each.
* Good, because a step in the words of the screen costs no model at all.
* Bad, because she does not see what a step came to until the call ends. A step that opened something else is
  noticed when the next one finds nothing there.
* Bad, because a control that its app names wrongly is pressed by that name.
* Bad, because every crowded turn carries the command, some 1,900 characters.

### Confirmation

`apps/computer/tests`: `steps`, `finder`, `called`, `stands` and `window-root` (made-up mail, notes and chat
apps whose windows change under the steps; names in six languages). `desk-core`: `tests/computer/choose.rs`
(who may ask, what is sent, the threshold), `tests/computer/stopped.rs` (a stopped turn's acts) and
`tests/errands_named.rs` (the lines about other apps).

## More Information

How much faster a request is on a real computer is measured with the next build. A spoken line that is only a
press ("보내기 눌러") still goes to the brain first; that it need not is the next decision.
