---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Her hand is a small round light in the arrow's place

Amends [ADR 0785](0785-her-hand-on-the-pointer-while-an-agent-operates-the-computer.md) (her hand on the
pointer), and makes one exception to the public interfaces that
[ADR 0461](0461-eris-changes-the-mac-by-naming-an-operation.md) and
[ADR 0660](0660-eris-picks-the-sound-output-the-input-source-and-what-plays.md) keep to.
Amended by [ADR 1006](1006-her-light-goes-where-an-eye-can-follow-it.md): after an act it
stays for 1.5 s whatever the person's hands do, and it is larger on a large screen.
Amended by [ADR 1015](1015-a-mouse-act-goes-into-its-window-and-leaves-the-pointer-to-the-person.md): the arrow hides
only while an act has the pointer.

## Context and Problem Statement

While an agent operated the Mac, a ring followed the system's pointer with the agent's name beside it. Two
things were wrong with that. The system draws its arrow above every window, so the person saw an arrow with a
ring round it, not a hand of hers. And the pointer is not where she acts: it is given back to the person 30 ms
after a click (ADR 0899), and a control pressed by name never moves it, so the ring rested on the person's own
pointer. The person should see where she acts, as one small light with no arrow beside it. How, without keeping
their arrow from them when they want it?

## Decision Drivers

* One mark on the screen, and it is where she acts
* The arrow is the person's: it is back when they touch anything, and whenever something goes wrong
* No new permission, and no app is told where she acts
* Seen on a white page and on a black one, and testable with no screen and no pointer

## Considered Options

* A small light where the act goes, the system's arrow hidden while the light stands for it
* The light on the pointer, with the arrow over it
* The pointer sent to a corner of the screen while she acts

## Decision Outcome

Chosen option: "a small light where the act goes, the arrow hidden". A light on the pointer is in the wrong place
and always has the arrow over it. A pointer sent to a corner hovers over whatever is there, and has to come back
for every click.

* **Where it stands.** The core works it out just before each step is sent: where a click, a drag or a turn of the
  wheel goes, the middle of a control pressed by name, the end of the first line of a field written in. A drag
  takes the light along. An act with no place (an app opened), or on a control nobody can see, leaves it where it
  was. The shell reads the place in the process (`Core::computer_hand`); `computer.activity`, which apps hear, does
  not carry it.
* **What it looks like.** A disc 14 points across in the theme's `eris` gold, paler in the middle, with a glow and
  a soft dark shadow that keeps it seen on white. It is full while an act runs and fainter for the ten seconds it
  rests. Eris's has no name beside it: the gold light is her sign and the banner names her. Another agent's keeps
  its name.
* **When the arrow hides.** Only while the light is drawn on the screen, nothing veils the marks (ADR 0632), and the
  person's hands have been off for a second. The arrow is back at the next look, 50 ms apart, after they touch
  anything; when an act waits for them (ADR 0784); at the stop; and when the light goes. It never hides for an act
  in a window behind theirs (ADR 0830), nor where the system cannot say when they last touched anything.
* **How it hides.** `CGDisplayHideCursor` is public, but "in most cases" only the app in front may use it. For an app
  behind, the window server takes it while that app's connection has the property `SetsCursorInBackground`, and the
  function that sets it is in no public header. The desk looks it up by name while it runs and sets the property
  only while the arrow is hidden. It asks for no permission. Where the function is missing, and on Windows and
  Linux, the arrow stays beside the light and nothing else changes.
* **A light that stays must be drawn.** The overlay is drawn only when a mark changes, and a window just shown may
  give no image to draw on. So a drawing that got none is tried again, and a display's window goes with its last
  mark, so that it does not come back for a frame with an old light.

### Consequences

* Good, because the person sees one small light, on the thing she presses, also for what she presses by name.
* Good, because the light no longer follows the pointer: it is drawn again when a step begins, moves it or ends.
* Bad, because a macOS update can take the property away. Then the arrow shows beside the light again.
* Bad, because the arrow may still show over the Dock, or in a game that sets its own.
* Neutral, because the hide should end with the desk's connection to the window server, a crash included: the
  calls beneath it are made for one connection. Apple's pages do not say so.

### Confirmation

`crates/desk-core/tests/computer/light.rs` and `crates/desk-computer/tests/place.rs` (where it stands),
`crates/desk-overlay/tests/{follow,layout,draw}.rs` (when it shows and the arrow hides, its look on white, grey and
black), `desktop/desk/shell/src/eris_overlay/hand_tests.rs` (the arrow back every way it can end). None of them
hides a real arrow. By hand on a Mac, with another app in front:
`cargo test -p desk-computer --test macos -- --ignored arrow --test-threads=1` hides it for two seconds, and once
more from a process that is then killed.

## More Information

[Apple's page on `CGDisplayHideCursor`](https://developer.apple.com/documentation/coregraphics/cgdisplayhidecursor(_:));
[a thread on hiding the pointer over the Dock](https://developer.apple.com/forums/thread/756199);
[Cursor Hider](https://github.com/Corvus925/cursor-hider), an open-source app that hides it the same way.
