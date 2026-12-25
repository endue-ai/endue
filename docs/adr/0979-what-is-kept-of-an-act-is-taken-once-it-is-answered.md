---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# What is kept of an act is taken once it is answered

Amends [ADR 0100](0100-one-registry-for-every-agent-and-runs-are-items.md) (a run's screenshot),
[ADR 0830](0830-she-works-behind-the-persons-window-without-taking-their-hands.md) (the picture of a window behind),
[ADR 0831](0831-each-errand-leaves-a-short-replay-kept-a-week-on-this-mac.md) (the replay's pictures) and
[ADR 0897](0897-an-act-goes-to-what-the-agent-saw.md) (how the window with the keys looked).

## Context and Problem Statement

The input of one of Eris's acts takes 8 to 12 ms. Around it the desk took up to seven pictures, one after another:
before it for the replay, to tell a change by, and to see that the place is still what she saw; after it to tell the
change, to know the window with the keys again, for the replay and for the run's screenshot. It then read up to 1,200
elements of the app for what a shared replay hides. On a Mac each picture lists the windows, asks the system what can
be captured, draws it and writes a PNG. She was answered when all of it was done, and each of the twenty steps that
go in one call (ADR 0976) paid for it again. Most of it is for the person, and later. How is it kept without an act
waiting for it?

## Decision Drivers

* An act is answered as soon as it is known what it did
* What is kept is true: no picture after an act shows the next one, and what is to be hidden is hidden
* Whoever reads the records finds them whole
* A system or an app that hangs holds nothing up for long

## Considered Options

* The act is answered first; the next one's input waits until its pictures are there
* The act is answered first, and nothing waits
* Fewer pictures: one for each errand, or a replay only when the person asks for one
* The screen recorded all along, each picture taken from the recording

## Decision Outcome

Chosen option: "the next one's input waits". If nothing waited, the picture after a step would show what the next one
did, and the words to hide would be sought where they no longer are. Fewer pictures take away what ADR 0831 gives
the person, and that decision refused a recording that runs while nothing happens.

* **Jobs.** The replay's picture after an act with what to hide, the run's screenshot, how the window with the keys
  looks and the picture of a window behind are each a job on a thread of its own, all at the same time
  (`computer/after.rs`).
* **The next act.** An agent's input goes out once the jobs of the acts before it ended, two seconds at most. What
  comes before an input goes on meanwhile: the next control is found, the app read and its card asked. The person's
  own acts, and an app's, wait for nothing.
* **Too late.** A job that an input went past keeps nothing it saw. The replay's step then has only the picture
  before it, all of it hidden when it is shared, for nobody can say where the words were.
* **Who reads, waits.** A replay is listed, opened, saved, filmed or forgotten once the jobs of the acts so far have
  ended, so nothing forgotten is written after all. Keys that go out after the person touched the computer wait
  too, as they are held to how the window looked.
* **Order.** A step is on its run at once and its screenshot is put on it when it is there. A replay's steps are
  written in the order of the acts.
* **Before an act** one picture is both the replay's and the one a change is told by, taken while the app's controls
  are read.
* **What to hide** is read of the windows in the picture. The app's menus, which hold nothing of the kind, no longer
  come out of the same 1,200 elements. When the window is gone after the act, all of the picture before it is hidden,
  as for one that came too late.
* **The app is read** every 40 ms until it has settled, not every 80 ms.

### Consequences

* Good, because an act that shows in the app's controls is answered with no picture after it, and has one before it.
* Good, because what is still taken is taken side by side, so the next of several steps waits less too.
* Bad, because a run's screenshot and a replay's last step are there a moment after the answer. A desk that is quit
  in that moment keeps neither; the run's step itself is there.
* Bad, because a system that hangs for more than two seconds leaves a step without its picture after.
* Neutral, because an act that changes nothing in the app's controls is still told by a picture, as it was.
* Measured on Linux alone (`docs/qa/computer-latency.md`): a press that changes the window is answered after 208 ms
  instead of 370, typing after 123 ms instead of 282, and typing right after a press after 150 ms instead of 279. A
  picture costs more on a Mac, where it has not been measured yet.

### Confirmation

`crates/desk-core/src/computer/after_tests.rs` (who waits, for how long, and the order), `replay/masks.rs` (which
windows are read), and `crates/desk-core/tests/computer/after.rs` on a system that holds its pictures back: an act is
answered without them, the next one waits for them, a system that hangs holds it up for two seconds and leaves no
wrong picture, what is forgotten stays forgotten, and keys do not go to another conversation.
