---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# A long press keeps her listening after every line, until a press, "stop" or the lock ends it

Continues ADR 0444 (hands-free use), ADR 0503 (Hey Eris) and ADR 0601 (the follow-up window).

## Context and Problem Statement

A click on Eris, or on the talk line's microphone, is one spoken line: she listens, answers and her
ear closes. Her name opens it again where the desk hears it (ADR 0503), and a line that ran keeps it
open for a few seconds (ADR 0601). A person talking with her for a while, hands on something else,
wants her ear to stay open without a name or a click per line, and to say when that ends. How is
that asked for, how does it end, and what does she do with silence while it lasts?

## Decision Drivers

* A click stays one line; nothing new to learn for those who never want more
* She never listens longer than the person chose, and every way to end it is obvious
* Silence and noise cost nothing: no "I didn't catch that" every eight seconds
* Works where the desk has no wake engine and no hands-free host, too
* Testable frame by frame, without a microphone

## Considered Options

* A long press on her figure or the microphone turns kept listening on; a press turns it off
* Push to talk on the pointer, as on her shortcut (`hold: "down"`/`"up"`): she listens while held
* A switch in Settings › Eris voice, or the rail's Listening tile with a third state
* The follow-up window set to its longest (15 s)

## Decision Outcome

Chosen option: "a long press turns kept listening on", because it is where the person already
reaches for her, it leaves the click as it was, and pressing her again is the obvious way out.
Push to talk on a pointer means holding the button for the whole line, which is the opposite of
hands-free; a settings switch is far from the moment it is wanted; the follow-up window still ends
in silence.

* `shell/long-press.ts`: the primary button held still for 500 ms fires once, and swallows the
  click its release makes; moving past the drag threshold is a drag, as before.
* `eris/keep.ts`: the store's `keepListening`, off at start and never kept across restarts. On, her
  ear opens at once if her turn rests, her ring shows whole in her colour (`data-kept`) and the
  microphone takes her colour; the first time in a session one line says how it ends.
  `desk.eris.keep` turns it on or off from the palette.
* `eris/talk.ts` (`TalkDeps.kept`): after every line (an answer, a command that ran, a failed turn)
  her ear opens again with no wake earcon; a listen that hears nothing, or a voice with no words,
  ends without a line of hers and opens again.
* It ends on a press on her or the microphone (short or long), "stop" or "rest" (hands-free use's
  `ends`, or the spoken grammar's Stop and Rest phrases where there is no hands-free host),
  Escape or Stop Eris, the rail's microphone (every capture stops), the screen locking or the
  displays sleeping (ADR 0631), and an ear that cannot open (her refusal line once, not a loop).

### Consequences

* Good, because a conversation needs no name and no click per line, and a click is still one line.
* Good, because nothing new reads the microphone: it is her own turn, closed while she speaks.
* Bad, because while it is on, what is said near the computer is heard as a line for her and
  answered. Her ring and the microphone show it the whole time, and the lock ends it.
* Bad, because the recogniser is opened again after every eight seconds of silence; the cost on a
  Mac over an hour must be measured before it is offered anywhere but the person's own press.
* Bad, because the Stop and Rest phrases are kept twice, in desk-spoken's grammar and in
  `keep.ts`, as `halt-intent.ts` keeps StopAll's; a change to one must change the other.

## More Information

`docs/ko/desk-structure.md`'s section on Eris's ear should name kept listening when it is next
edited.
