---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# Her own send counts down instead of asking for the number

Amends [ADR 0444](0444-a-spoken-command-is-the-persons-own-act.md) (what cannot be taken back takes
the number on the screen), [ADR 0621](0621-eris-asks-for-approvals-and-the-person-answers-in-words.md)
and [ADR 0623](0623-spoken-approvals-take-the-cards-answers-and-not-her-own-voice.md) (how a held
call is asked and answered).

## Context and Problem Statement

The person asks Eris to send a message, she writes it, and the send waits for a two-digit number
said or typed back, as every act that cannot be taken back does. For a send the person just asked
for, while they are right there, the number is one more step than they need: they already said
what to send and to whom, and what they want is a moment to see it and stop it. Payments,
deletions and posts are another matter. When may her send go ahead on its own after a pause, and
what keeps that pause from becoming a yes nobody gave?

## Decision Drivers

* A send the person asked for in this turn should not need the number
* Stopping it is one word, heard at once, even while she still speaks
* Anything that is no clear answer holds the send; silence only ever approves the one send she said
* Paying, deleting, posting and other agents' calls keep the number
* The person chooses the seconds, or turns it off; Eris cannot change it

## Considered Options

* Her own send in a turn the person started counts down while they are with her
* Every tier 3 call counts down
* Keep the number for every send

## Decision Outcome

Chosen option: "her own send counts down", because it is the one case where the person has just
said what to send, and the number protects nothing they did not already decide; every other tier 3
act keeps it (ADR 0444).

* A held call counts down only when all of these hold: it is Eris's own (`agent:eris`), it belongs
  to a task (a turn the person started), its only words that cannot be taken back are send words
  (`보내`, `전송`, `送信`, `发送`, `send`, `envoyer`, `senden`), it is no `net.fetch`, approvals are not
  set to every call, `desk.eris.send-pause` is above 0 (default 5 seconds, at most 10), and the
  person spoke or typed to her in the last five minutes. Otherwise it asks for the number as
  before.
* She says what she will send and to whom, and that it goes in so many seconds unless they say
  cancel. The seconds start when she has finished saying it.
* When they run out the call is allowed once. A no or cancel denies it; a yes sends it now. Any
  other line, or one she cannot read, holds it: the countdown stops and the call asks for its
  number, as it would have without the pause.
* While it counts down, a spoken line is heard even over her own voice, so a stop never waits for
  her to finish. A call settled elsewhere, or a stop of everything, drops the countdown with the
  ask.
* `desk.eris.send-pause` is protected: only the person changes it, in Settings › General under
  approvals (Off, 3, 5, 10 seconds).

### Consequences

* Good, because a send the person asked for goes in a few seconds with nothing to read back.
* Good, because one word stops it at any point, and anything unclear falls back to the number.
* Bad, because a send now goes ahead if the person says nothing for those seconds; the line she
  says, the caption and the setting are what tell them so.
* Neutral, because which calls count as a send is read from words, as tier 3 already is; a call
  whose words name a send and also a payment or deletion still takes the number.

### Confirmation

`packages/runtime/src/eris/ask-pause.test.ts`: which calls count down, the countdown going ahead,
yes at once and cancel denying, another line holding it for the number, the seconds starting after
her speech and a spoken cancel heard over her, a call settled elsewhere, delete, another agent and a
call outside a task taking the number, every-call approvals and 0 seconds taking the number, the
person away taking the number, and 3 seconds. By hand on a Mac: ask Eris to send a message, hear
the countdown, and say cancel once and nothing once.
