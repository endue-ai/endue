---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# She can be stopped while she works, and picked up again

## Context and Problem Statement

ADR 0610 lets the person cut in while her voice plays. A turn that thinks or acts on the computer in
silence could still be stopped by voice only in hands-free mode, because Hey Eris holds its wake
capture only while her turn is at rest (ADR 0503). After a cut-in nothing could pick her answer up
again, and "계속해" always meant "resume everything" (ADR 0620), even when nothing was halted. The
issue also asked that taking her echo out never quiet the person's other audio more than the OS must.

## Decision Drivers

* A cut-in word ("잠깐", "wait") stops a working turn within 300 ms, in the six desk languages, with
  no name
* Her voice's ear (ADR 0610) keeps the desk's one echo canceller the moment she speaks
* No microphone opens for a typed turn unless the person turned Listening on
* "계속해" resumes everything while it is halted, and goes on with her answer otherwise
* A cut-in word is never a yes to what she asks (ADR 0621)

## Considered Options

* The core watches an echo capture while any turn of hers runs, and stops the turn itself
* The runtime opens a plain on-device capture while she works, and stops the turn as "Stop Eris" does
* Hands-free mode only, as before

## Decision Outcome

Chosen option: "a plain on-device capture in the runtime", because she is silent while she works, so
the ear needs no echo canceller, and the runtime already knows when her spoken turn thinks and when
her card's turn runs.

* While her spoken turn thinks, or a typed turn runs on her card while Listening is on, the mode lets
  her listen and the person is here (`attention.now().listen`), `work-ear.ts` holds one capture that
  turns speech into words on this computer. A cut-in counts among the first three words of a
  sentence (one begins after 800 ms of quiet), with a voice above the near level within the last
  second, as the core counts it over her voice (ADR 0610; `cut-words.ts` keeps the core's lists, and
  a test reads the Rust file). Words heard while a line of hers sounds, and 500 ms after, do not count.
* The cut stops the turn in the frame it is heard: the card's turn through `brain.stop`, her spoken
  turn at once (her late answer and any ack are dropped). Delegated tasks and routines go on: "stop
  everything" stays the word for all work. Her spoken turn takes the ear past the cut-in, so what the
  person says next is her next line; with nothing after it she says what she stopped ("네, 멈췄어요:
  Safari.", the card's step when there is one). She does not speak over the person.
* The grammar has `GoOn` ("계속해", "go on", "carry on", "続けて", "接着说", "continue", "mach
  weiter") and `SayAgain` ("다시 말해", "say that again", "もう一度言って", "再说一遍", "répète",
  "sag das noch mal"), both lines for her. `Context.halted`, set by the core from its halt before each
  heard line, reads `GoOn` as `ResumeAll`. A partial never settles either, so the final words decide.
* As the next line after a cut-in over her voice, "go on" says the rest of her answer from the start
  of the sentence she was in, with what streamed in after the cut; "say that again" says her last
  answer whole. Neither asks the brain. Any other line, a stop or a halt uses up what "go on" would
  resume, and the words then go to the brain, which sees the cut turn (ADR 0507).
* No OS voice processing runs. Her voice plays through cpal's HAL output unit (cpal 0.18 pins
  `HalOutput` on macOS) and her echo is taken out in software (ADR 0610), so macOS's
  `voiceProcessingOtherAudioDuckingConfiguration` never applies and other audio is not ducked: the
  level change is 0 dB by construction. The by-hand check with music on a Mac is in
  `docs/qa/eris-cut-in.md`.

### Consequences

* Good, because a long computer task can be stopped with one word, and "잠깐, 메일 먼저" both stops it
  and asks for the next thing.
* Good, because the ear while she works never takes the canceller her voice's ear needs.
* Bad, because a typed turn with Listening on lights the microphone while it runs.
* Bad, because a cut-in said during her ack, or within 500 ms of it, is not heard.
* Bad, because the runtime and the core each keep the cut-in lists; the test only keeps them equal.
* Bad, because "go on" says the rest as one line, not as it streamed; and typed lines still read
  "계속해" as "resume everything" (`halt-intent.ts`).

## More Information

Issue #1309. Builds on ADR 0610 (cutting in over her voice), ADR 0611 (her answer streamed), ADR
0620 (stop everything) and ADR 0621 (approvals in words). Speaker check is #1284. Amended by
ADR 0886: while she works, a whole line of "그만", "취소" or "됐어" (and the other five languages)
stops everything.
