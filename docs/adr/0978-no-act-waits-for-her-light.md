---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# No act waits for her light

Amends [ADR 0953](0953-her-light-and-threads-move-outside-the-desk-where-her-work-shows-rich.md) (a step waits
until the light is there and has pressed) and
[ADR 0970](0970-her-light-takes-hold-of-a-window-and-goes-along-with-it.md) (an act on a window waits for it too).
Amended by [ADR 1006](1006-her-light-goes-where-an-eye-can-follow-it.md): its way takes 0.22
to 0.42 s and leaves a tail. No act waits for it, as here.

## Context and Problem Statement

Eris's hand is quick: a click or a chord takes 8 to 12 ms once it is sent. Where her work shows rich, which is
the default, each step first waited for her light to glide there and press: 0.64 to 0.94 s, and 0.39 s for each
one in a row. Since ADR 0976 up to twenty steps go in one call, and since ADR 0977 a spoken press goes with no
model at all, so that wait had become the longest part of a short act. The people who use it want control as
quick as it can be. How does the light still show where she goes without holding her up?

## Decision Drivers

* An act takes as long as the app needs, and no longer for the sake of a picture
* The light is still seen on its way, and still tells a press from a look
* The light never comes long after what it did
* The person can still stop her

## Considered Options

* The light sets off as the act begins, goes quickly, and nothing waits for it
* The step waits for the light, which goes faster
* The light is drawn where the step goes at once, with no way there

## Decision Outcome

Chosen option: "nothing waits for it". Any wait is paid again at each step, and a light that is simply elsewhere
all at once is the still picture that ADR 0953 replaced.

* **It sets off first.** The light's place is said before anything else an act does. The act then looks at the
  app, the window and the control it presses, as it did, and is sent as soon as they stand. That takes about as
  long as the light's way, so the two still come together for most acts.
* **It goes quickly.** A way takes 0.12 to 0.22 s by its length, and nothing within 4 points. It sets off at once
  and arrives slowly, so most of the way is behind it in the first quarter of its time. Where it has nowhere to
  set off from it comes in 0.15 s. Its press takes 0.08 s, and the ring spreads as it did, in 0.45 s.
* **A row of steps** takes it from where it is to the next place, however far it had come; the press it never
  came to leaves no ring.
* **Who knows what.** How long the light takes is desk-overlay's alone. The core says which step it is, whether it
  presses, and whether a window on its way takes the light along (`Stride`); `Core::light_takes` is gone, and so
  are the second look after the wait and the wait's stop.
* **What stays.** What the light looks like, when it shows and when it does not (ADR 0925, 0953, 0970), and
  every look at what is pressed just before it is pressed. A card is still asked before an act that needs one,
  sending and deleting something still count down (ADR 0786), and "stop" ends an act at its next event.

### Consequences

* Good, because each step is up to 0.94 s shorter, and each in a row 0.39 s.
* Good, because the core keeps no time for a picture: less code, and one look before a step rather than two.
* Bad, because an app that answers within a tenth of a second may do so before the light is quite there.
* Bad, because the light no longer gives the person half a second to stop her before each step. What cannot be
  undone still asks or counts down first.

### Confirmation

`crates/desk-overlay/src/glide.rs` (how long each way takes, and all of it with its press within 0.3 s),
`crates/desk-overlay/tests/motion.rs` (it sets off at once, arrives, presses, leaves its ring; a row of steps cuts
it short with no jump; a window takes it along), `crates/desk-computer/tests/place.rs` and
`crates/desk-core/tests/computer/{light,light_windows}.rs` (which step it is, whether it presses, whether a window
takes it along). By hand on a Mac: ask her to do three things in a row in another app, and watch the light go from
one to the next as the app answers.
