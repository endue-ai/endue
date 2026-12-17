---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# The desk reads a line while the person says it

Amends [ADR 0611](0611-she-answers-within-a-second-of-the-last-word.md) (she answers within a
second of the last word: a spoken line ends by what was heard) and [ADR 0798](0798-a-decision-reaches-the-desk-within-six-tenths-of-a-second.md) (a decision
reaches the desk within six tenths of a second). Third phase of making Eris decide as the person
speaks, after [ADR 0799](0799-the-decision-model-says-which-way-a-line-goes.md).

## Context and Problem Statement

A spoken line waits twice after the person's last word. First for the pause that ends the line:
400 ms when the last word reads complete, 800 ms when the word list cannot tell (a noun, a name,
"오늘 서울 날씨"), 2 s when it reads unfinished. Then, once the line is sent, for the decision
model the quick path asks (up to 600 ms). The words so far were on the desk all along: the decision
model could have read them while the person was still speaking, and said both what the line asks
and whether it is finished.

## Decision Drivers

* Her answer starts sooner after a spoken line
* Nothing runs before the line ends: a line read early is only prepared
* Few calls: decisions cost money and a daily quota (2,000 a day on endue AI)
* The same rules as the quick path: no model asked where it would not be asked at the line's end

## Considered Options

* Keep waiting for the line's end, as now
* Ask about the words so far, at most four times a line, and let a sure answer set the pause and
  serve the line's end
* Stream the audio to a model that acts while the person speaks

## Decision Outcome

Chosen option: "ask about the words so far", because it saves both waits with the decision model
the desk already has, and acts on nothing before the line ends.

* `brain.foresee` (runtime only) takes the words so far and answers at once: `asked` is false where
  the quick path would ask no model (signed out, offline, another brain, a language without scored
  thresholds, over 500 characters), and the runtime asks no more for the line. Otherwise the core
  asks the line's usual questions and `finished` (`done` or `more`) on a thread of its own, and
  tells the runtime with `brain.foreseen` (`text`, `finished` from 0 to 1).
* Lines are the same line when their letters and digits match, case aside (`line_key`): a
  recogniser's final words often differ from its words so far only in spaces and punctuation. The
  same words are never asked twice; the core keeps at most eight lines' answers, for at most 30 s,
  and never logs them.
* The runtime (`foresee.ts`) asks once the words stood still for 200 ms, one ask at a time, at most
  four a line, only for a listen someone asked for (her name, a click, her shortcut, a follow-up
  window, kept listening, a cut-in); hands-free's next line is not read early.
* A line the model holds finished at `SURE` (0.9) or more ends after 250 ms of quiet; one it holds
  finished at 0.1 or less waits 2 s; anything else keeps the word list's pause (ADR 0611). The
  person's quiet still ends the line: the model only moves the pause.
* At the line's end the quick path takes the answer for the same line (`Taken::Came`, logged as
  made while it was said with the wait, never the line), waits for one still asked within its
  600 ms deadline, or sends the line to the brain as late when it does not come in time. Other
  words are asked afresh, as before.
* `finished` at 0.9 is a first figure until the scoring run records it, as `way` was in ADR 0799.

### Consequences

* Good, because a line the word list cannot judge ends up to 550 ms sooner, and the decision at its
  end is often already made: the 600 ms the quick path may wait mostly goes.
* Good, because a line the model sees going on ("메일 보내줘" before "그리고 ...") is not cut off.
* Bad, because a line costs up to four more decisions than before; one already asked costs none at
  its end. The quota of ADR 0798 bounds the day.
* Bad, because a wrong "finished" ends a line early; 250 ms is still a pause, and the person can
  say the rest as the next line.
* Neutral: until thresholds are scored (ADR 0798) no model is asked, early or late.

### Confirmation

`crates/desk-core/tests/foresee_line.rs`: a line read while said is asked once in all and its pick
runs; one still asked at the end is waited for; one too late goes to the brain without a second
ask; other words are asked afresh; only the runtime may ask, and nothing is read where step three
is off. `packages/runtime/src/eris/talk.foresee.test.ts`: the asks' timing and limits, a sure
finish ending the line after 250 ms and a sure "more" waiting the long pause. `crates/desk-intent`
tests check the `finished` question, its reading and `line_key`.
