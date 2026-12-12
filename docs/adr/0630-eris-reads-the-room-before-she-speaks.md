---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris reads the room before she speaks first

## Context and Problem Statement

Eris speaks first when a run fails, a helper waits or a routine holds a call (ADR 0502), and more
lines of her own are coming (#1273). Today only the desk's do-not-disturb holds her. She would talk
over a video call, read a line into a shared screen, show her HUD while the person presents, and
cut in while they type or speak. A mute switch does not help: the person has to remember it, and
she then misses the moment to say what waited. How does she know when to keep quiet, and what does
she do with what she would have said?

## Decision Drivers

* Tact without the person telling her: a call, a shared screen, a presentation, a burst of typing
  and the person's own voice each hold her on their own
* Nothing is lost: what she held is said once the moment has passed, in one line when there is more
* What she cannot read is said to be unknown, never guessed as calm
* No permission prompt that she does not already have; nothing leaves the computer
* One reading for every part of the desk that speaks first, which the person can tune per signal

## Considered Options

* A do-not-disturb schedule only (the person sets quiet hours)
* Each speaking part guesses on its own from what it can see
* One attention state in the core, read by the runtime's gate before any line she says first

## Decision Outcome

Chosen option: "one attention state in the core", because the signals come from the OS and the
microphone, which only the native side reads, and every line she says first must obey the same
reading.

* `desk-sys` gains an `attention` sensor (feature `attention`): input idle and key idle, the
  microphone and the camera in use by another program, the screen being captured and a
  presentation in front, each `None` where the OS does not say. macOS reads CoreGraphics' event
  timers, Core Audio's process objects (14 and later), CoreMediaIO and the screen-watcher check;
  Windows `GetLastInputInfo`, the notification state and the privacy consent store; Linux the X11
  screen saver extension and open `/dev/video*`.
* The core (`core_attention.rs`) reads it every second with the apps and windows in front (every
  2 s) and the voice level of frames she already hears, and keeps a state of seven signals:
  meeting, sharing, presenting, speaking, typing, focus and idle. Signals are steadied (a call
  must last 2 s to count and 5 s to end; typing is a burst of keys and ends at a 2.5 s pause;
  speaking ends 1.5 s after the last voiced tick). `voice` is false while any signal but idle is
  on; `hud` is false while the screen is shared, unless the person lets the HUD show then.
* The bridge gains `attention.get` and the event `attention.changed`, both for the desk alone: an
  app or agent never learns that the person is in a call.
* The runtime (`packages/runtime/src/attention/`) keeps the state as `ctx.attention` and offers a
  `Gate`: a line is said while her voice is free, shown silently if urgent, or held; when her
  voice is free again the held lines are said, and after a call, sharing, presenting or focus more
  than one becomes one line ("While you were in the meeting, 3 things came up: ..."). Lines whose subject no
  longer stands are dropped. Her HUD hides while the screen is shared.
* Settings › Eris voice gets a group "When she speaks": what she reads now, a switch per signal
  (`desk.eris.attention.<signal>`) and what to show while sharing (`desk.eris.attention.while-sharing`).

### Consequences

* Good, because she keeps quiet in a call, a presentation and while the person types or speaks,
  without a switch, and says what waited afterwards.
* Good, because her HUD and its confirmation number stay off a shared Mac screen, which
  `sharingType = none` does not ensure on macOS 15.4 and later (ADR 0604).
* Good, because a reading the OS does not give is shown as unknown in Settings.
* Bad, because a call is found by app and window title lists, which a new app or a renamed window
  escapes until the list is updated; a microphone in use by another program covers most of them.
* Bad, because macOS's screen-watcher check is a private CoreGraphics function, looked up at run
  time and treated as unknown when absent.
* Bad, because only frames she already hears give speaking: with her ear closed it is unknown.
* Neutral, because lines are still said by the parts that speak first (ADR 0502, #1273): the gate
  decides only when.

## More Information

Issue #1281. Signals the person leaving and coming back (screen lock, sleep) come with #1283.
Camera presence and lip reading are out of scope.
