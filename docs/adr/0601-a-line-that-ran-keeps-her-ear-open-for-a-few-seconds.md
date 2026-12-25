---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A line that ran keeps her ear open for a few seconds, and stop or rest ends it

## Context and Problem Statement

Where the desk hears her name (ADR 0503), every line needs it: "Hey Eris, Chrome left half", then
"Hey Eris, Notes right half", then "Hey Eris, volume down". Once a line ran, the wake capture
holds the microphone again and nothing else is heard. A desk without a wake engine already listens
after every line (ADR 0444), but there nothing waits for a name. How does a short run of commands
need her name once, without her listening for good?

## Decision Drivers

* A run of commands needs her name once
* She never listens longer than the person chose, and silence ends it without a word
* "Stop" and "rest" end the conversation at once
* Her own voice never opens or extends it
* Testable frame by frame, without a microphone

## Considered Options

* Keep the wake capture and lower its threshold for a few seconds after a line
* A follow-up window: after a line that ran, her spoken turn opens her ear once more for a set
  time, as if her name had been said
* Always listen for commands (no name at all)

## Decision Outcome

Chosen option: "a follow-up window", because it reuses her spoken turn as it is (the same ear,
grammar, hands-free path and brain) and only changes when that turn starts and how long it waits.

* `desk.eris.follow-up` holds its length in whole seconds, 0 to 15, 8 by default; 0 is off.
* It opens only with Listening on, where her name opens her ear, after a line that ran: a command
  hands-free use showed, her spoken answer, or a failed turn. A quiet line (dictation typed, or a
  line not heard while she rests) or one that heard nothing opens none.
* It waits that long for a first word instead of her usual eight seconds; silence through it ends
  it with no line of hers, and the wake capture takes the microphone back.
* `voice.hear` answers `ends: true` for "stop" and "rest" (an optional field of
  `VoiceHearResult`), and then no window opens. Turning Listening off cancels her turn, as today.
* Her ring shows the share of the window left while it waits for a first word.

### Consequences

* Good, because "Hey Eris, Chrome left half … Notes right half … volume down" needs her name once.
* Good, because nothing new reads the microphone: the window is her own turn, and her ear is
  closed while she speaks.
* Bad, because for up to the window's length after a line, what is said nearby is heard as a line
  for her; a shorter setting, 0, or "rest" ends that.
* Bad, because dictation through the wake word still needs her name per line; that belongs to a
  later always-command mode.

## More Information

Issue #1260. Extends ADR 0503 (Hey Eris) and ADR 0444 (hands-free use). Sounds (earcons) and the
HUD over other apps are #1261 and #1262.
