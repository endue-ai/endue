---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris notices when the person is away and catches them up on return

## Context and Problem Statement

Eris reads the room before she speaks first (ADR 0630), but she cannot tell that the person left.
She would say a line to an empty room, and her wake capture stays open on a locked computer. When
the person comes back, what she held should not come as a stream of lines. How does she know the
person is away, what does she stop doing, and how does she catch them up?

## Decision Drivers

* No camera and no new permission: what the OS already tells of input, the lock and the displays
* Tact both ways: a person reading or cooking is not gone, and calling her name proves they are here
* Her ear closes where the person surely is not there, and only there
* One line on return, with the details on screen rather than read out

## Considered Options

* Treat the existing `idle` signal (a minute without input) as away
* Away from the lock alone
* An `away` signal from no input for a set time, the lock or sleeping displays, with `listen` apart

## Decision Outcome

Chosen option: "an `away` signal with `listen` apart", because a minute is far too short to hold
her, a lock alone misses a person who walked off, and closing her ear on idle alone would make a
person who is reading or across the room unable to call her.

* desk-sys's sensor adds `locked` and `asleep`: macOS's session dictionary
  (`CGSSessionScreenIsLocked`) and the main display asleep; Windows's session lock flag
  (`WTSSessionInfoEx`) and the screen saver running; X11's screen saver on for asleep. Linux's lock
  would need logind over D-Bus and stays unknown.
* The core's `away` holds at once while the screen is locked or asleep, and after the away time
  (`desk.eris.attention.away-after`, 5 minutes, 1 to 60) without input or her name heard by a wake
  capture, unless a meeting or a presentation holds. It ends at the next input, unlock or her name.
  It holds her voice like a meeting and has its switch like every signal.
* `AttentionState.listen` is false while the screen is locked or asleep. The Hey Eris controller's
  lock is the shell's lock or `listen` false, so her ear closes on every OS the core can read.
  Away by no input alone keeps her ear open.
* Back from away, the gate (ADR 0630) says one line when more than one waited ("그동안 세 가지가
  있었어요.", "While you were away, three things came up.") and shows the list on her HUD for 12 s
  or until her next turn: a brief the attention veil shows over the shell's HUD, whatever Listening
  says, not while the screen is shared or her HUD is off. One held line is said as it was. Counts
  one to ten are words, as each catalog words them.
* Parts that speak first get all this through `gateFor(ctx, say)`.

### Consequences

* Good, because she no longer talks to an empty room, and a locked computer does not listen.
* Good, because calling her name brings the person back, so hands-free use is not cut off by a
  long read.
* Bad, because a person watching a film without touching anything counts as away after the away
  time unless the player fills the screen (presenting); the setting can stretch it to an hour.
* Bad, because Linux tells no lock, and Wayland no input: away there rests on X11's screen saver.
* Neutral, because routines keep their own presence (ADR 0500) for now.

## More Information

Issue #1283; builds on #1281 (ADR 0630). Camera presence and locking the computer are out of scope.
