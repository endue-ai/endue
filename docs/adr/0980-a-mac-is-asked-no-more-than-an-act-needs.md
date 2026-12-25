---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A Mac is asked no more than an act needs

Amends [ADR 0120](0120-computer-use-lives-in-desk-computer.md) (how the screen and an app are read) and
[ADR 0979](0979-what-is-kept-of-an-act-is-taken-once-it-is-answered.md) (how often an app is read while it settles).

## Context and Problem Statement

Around one press of Eris's the desk lists the windows about seven times, reads the app's controls three times or more
and takes a picture. On Linux all of it is a few milliseconds. On a Mac it had never been measured: there it comes to
some 400 ms, reckoned from its parts (`docs/qa/computer-latency.md`), around an input that takes 10. Little of it was
what the desk wanted to know:

* whether the app may record the screen was asked before every list of windows, for their titles, and before every
  picture: 8 to 19 ms each time, where the list itself takes 0.6;
* every control of an app took three messages to it: its attributes, its children and what it offers;
* before each picture the system listed all that can be pictured, which takes as long as the picture.

How does the desk learn what an act needs without paying for the rest?

## Decision Drivers

* An act is answered as soon as it is known what it did
* An act is held to what is there now, not to what was there a moment ago (ADR 0897)
* Nothing runs while nobody asks for anything

## Considered Options

* Each question costs less: what does not change meanwhile is kept, what nobody reads is not asked
* The core keeps what it saw of the windows and the app, and the looks around an act share it
* The screen is streamed all along, and a picture is the stream's last frame

## Decision Outcome

Chosen option: "each question costs less". With a list of windows at a millisecond there is little left to share, and
a shared look is what ADR 0897 is there to prevent: an act held to something that is no longer so. A stream answers at
once, but it runs, and the system shows that it does, while nothing happens, which ADR 0831 refused.

* **May the screen be recorded.** The system's yes is good for 30 seconds. A no is never kept, so one that turns into
  a yes is not missed. `permissions()`, which the settings and the check show, asks each time.
* **One message a control.** An element's children come with its attributes. What it offers is a message of its own,
  sent only where somebody reads it: a budget that is `bare` leaves it out, and a search asks the elements it found.
  A look tells it as before; the readings around an act are bare.
* **One window** is asked for by its number, not sought in the list of all.
* **What can be pictured** is kept as it was listed last, with up to eight filters made of it. They serve while what
  they are of has the size it had. A picture that fails with a kept one is tried again with a new list.
* **While an app settles** it is read every 40 ms from the start of one reading to the start of the next, and left
  alone for 5 ms at least. The pause came on top of the reading before, which on a Mac is as long.
* **A picture is taken apart** into its pixels only when something is compared with it. Most acts show in the
  controls.

### Consequences

* Good, because what the desk does around a press on a Mac comes to some 160 ms, reckoned the same way: a list of
  windows takes 1.3 ms instead of 15, a picture of a window 72 instead of 165, 300 controls of an app 29 instead of
  38. `just practice` there will say it of the whole.
* Good, because a page, a call's window and what a replay hides are read with one message a control too.
* Neutral, because Windows and Linux tell what a control offers with the rest: there `bare` spares nothing.
* Bad, because a permission taken away is noticed up to 30 seconds late in the desk's own words. Nothing is seen
  meanwhile that the person refused: the system gives no titles and refuses the picture itself.
* Bad, because a frame takes ScreenCaptureKit 32 to 48 ms at times and 64 to 84 at others, on the same Mac, for the
  same window and filter. Nothing the desk does was found to set which.

### Confirmation

`crates/desk-computer/tests/offers.rs` (who is asked what it offers), `src/permissions/last_yes.rs` (how long a yes is
good), `crates/desk-core/tests/computer/outcome.rs` (an act's readings are bare, a look's are not) and
`crates/desk-core/src/computer/{outcome,shown}_tests.rs` (the pause, a picture taken apart late). By hand on a Mac,
reading alone: `crates/desk-computer/tests/macos.rs` (an element is found again by its path, a window looks the same
by a kept filter, how long each reading takes) and `src/macos/timing.rs` (what each is made of).
