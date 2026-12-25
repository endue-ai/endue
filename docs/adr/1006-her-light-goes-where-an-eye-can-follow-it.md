---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# Her light goes where an eye can follow it

Amends [ADR 0978](0978-no-act-waits-for-her-light.md) (how long its way takes) and
[ADR 0925](0925-her-hand-is-a-small-round-light-in-the-arrows-place.md) (how large it is, and that it goes when the
person's hands come).

## Context and Problem Statement

A person who had Eris work in a browser by voice for half an hour said they had hardly seen her light move. Three
things kept it from them:

* Its way took 0.12 to 0.22 s and most of it was behind it in the first quarter, some 40 ms: two or three frames.
  An eye takes about 0.2 s to set off after something that moves, so what it saw was a light gone here and one
  there.
* Between two acts it went at the first look, 50 ms, once the person had touched their mouse or keys within the
  last second. Someone who reads along moves their pointer nearly all the time, and most acts take a tenth of a
  second: they saw it for that long.
* It is 14 points across. On a 4K screen shown without scaling that is 14 pixels among 3840.

How is it seen, without holding her up again and without getting in the person's way?

## Decision Drivers

* No act waits for the light (ADR 0978)
* The arrow is the person's: it is back when they touch anything (ADR 0925)
* It stays the small, soft, warm light with no outline it was chosen as (ADR 0970)
* At rest nothing is drawn again

## Considered Options

* A slower way with a tail, a moment it stays whatever the person's hands do, and a size that goes with the screen
* A larger light everywhere
* Each act waits for the light again

## Decision Outcome

Chosen option: "a slower way with a tail, a moment it stays, and a size that goes with the screen". A larger light
is seen no better while it leaps, and any wait is paid again at each step.

* **Its way.** 0.22 to 0.42 s by its length, softly off and softly there: one of 800 points moves 48 points a frame
  at its quickest. The act is still sent as soon as the app, the window and the control stand, so for a quick app the
  light arrives a moment after what it did. It is a sign of where she went, and the ring it leaves there is seen.
* **Its tail.** Where it was in the last 0.15 s shows as a streak, narrower and fainter to its end, of small lights
  that lie into one another. It is drawn on a way of its own only: a drag, or a window that takes the light
  along, leaves none. It is in 0.15 s after the light is there.
* **It stays to be seen.** After an act it stays for 1.5 s (`SEEN`) whatever the person's hands do, and only from then
  on goes when they touch anything. The next act takes it on from where it is, so in a row of acts it does not
  blink. Their arrow is back at the first look as before: for that moment both are there. The stop, and an act
  that waits for their hands, still take it away at once.
* **Its size.** 14 points on a display up to 1080 points high, and more with a higher one, half again as much at
  most (`size.rs`): 21 on a 4K screen shown as it is. The tail and the ring of a press grow with it.

### Consequences

* Good, because each of her acts is seen, by its way and by a light that stands where it was.
* Good, because no act takes longer.
* Bad, because the light can be on its way for a quarter of a second after an app has answered.
* Bad, because for a second and a half her light may stand near what the person points at. It takes no clicks.

### Confirmation

`crates/desk-overlay/src/glide.rs` (how long each way takes, and that it never leaps), `src/size.rs`,
`crates/desk-overlay/tests/motion.rs` (the tail: one streak back along its way, in soon after it, none for what takes
the light along; nothing drawn once all is still), `tests/follow/hands.rs` (between acts with the person's hands on
the mouse all along; the arrow back at once; the stop), `tests/layout.rs` (its size on a 4K screen, another
agent's name clear of it). By hand on a Mac, with a hand on the mouse: ask her for three things in a row in another
app and follow the light from one to the next.
