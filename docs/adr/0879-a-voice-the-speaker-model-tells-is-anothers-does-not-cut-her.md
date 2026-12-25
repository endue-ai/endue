---
status: accepted
date: 2026-12-21
decision-makers: Team endue
---

# A voice the speaker model tells is another's does not cut her

Amends [ADR 0610](0610-the-desk-plays-her-voice-so-the-person-can-cut-in.md) (the desk plays her
voice so the person can cut in) and [ADR 0757](0757-the-persons-own-words-cut-her-off.md) (the
person's own words cut her off). Builds on
[ADR 0613](0613-only-the-persons-voice-says-the-number-aloud.md) (only the person's voice says the
number aloud).

## Context and Problem Statement

While a line of hers plays, her cut-in ear ends it when a near voice says a cut-in ("잠깐", "stop")
or two words of its own. The near-voice gate and the word rules decide; nobody checks whose voice
it is. A TV in the room, or someone talking to the person, can cut her off. The automated tests keep
a far TV out, but a near one, or a second person at the desk, passes the gate.

The desk already tells the person's voice from others. Since ADR 0613, a person can learn their
voice in Settings, with a speaker model that runs on this computer (ERes2Net, through tract). It
checks the number of a tier 3 question said aloud. The model is unsure on short speech: at one
second, 11 % of the person's own lines scored under the 0.40 threshold, and the lowest scored 0.18,
while no other voice scored over 0.33. At a second and a half, no line was misjudged. A cut-in is
short, and its word rules usually fire within a second of the near voice.

## Decision Drivers

* A cut by the person is never lost or made slower than it is today
* Nothing about the voice leaves the computer or is kept
* A desk without a voice learned, or without the model, behaves as before
* The check's numbers are kept, so its limits can be set from the person's own use

## Considered Options

* Check the near voice at each would-be cut, and hold the cut only when the model tells the voice is
  another's, well under its threshold
* Cut only when the model says it is the person's voice (at or above its threshold)
* Lower the near-voice gate's threshold when a voice is learned, and check every cut

## Decision Outcome

Chosen option: "check the near voice, and hold the cut only when the model tells it is another's".

* An echo capture keeps its cleaned frames while the near voice goes on: the last second and a half
  at 16 kHz, and how much of it was heard in all (`Seen`, `core_audio/cut_in.rs`).
* A cut-in ear of a capture at 16 kHz gets the runtime's learned voice when there is one and the
  model is on this computer (`Core::cut_voice`). When the word rules would end her line, it checks
  the kept near voice first (`cut_in/whose.rs`). The check needs a second of speech, the least a
  voice is learned from. A score under the model's threshold minus 0.15 (0.25 for ERes2Net) holds
  the cut, and her line plays on. Any other result cuts her as before: a score above that, too
  little speech, a failed model, or a voice learned by another model version.
* A held near voice is checked again once 300 ms more of it is heard, so the person who goes on
  talking cuts her as soon as the model can tell.
* The desk's log (channel `audio`) keeps each check's score, rounded, and how long the near voice
  was. It never keeps the audio or the words.

### Consequences

* Good, because a near TV or another person saying a cut-in for a second or more no longer cuts her
  once the person's voice is learned.
* Good, because a cut-in said in under a second ("잠깐") cuts her exactly as before: the check cannot
  tell, so it never delays or blocks the usual cut.
* Good, because a desk without a voice learned does not run the model at all.
* Bad, because the check runs on the recogniser's words thread before the cut: about 200 ms for a
  second and a half of speech on one core (ADR 0613's measure), less on Apple silicon. A cut that is
  checked comes that much later than today.
* Bad, because the person's own voice can still score under 0.25 on a second of speech, which held
  one in 35 of ADR 0613's lines. A person who stops talking right after is not heard as a cut.
* Bad, because cleaned frames are not what the model learned from: the canceller may change how the
  voice scores. Neither margin is measured in a room yet.
* Neutral: the near-voice gate is unchanged. Lowering it for a learned voice waits for the room
  numbers in `docs/qa/eris-cut-in.md`.

## Pros and Cons of the Options

### Cut only when the model says it is the person's voice

* Good, because a voice the model cannot place never cuts her.
* Bad, because the model cannot place a voice in under a second, which is most cut-ins: they would
  wait for more speech or never cut her at all.

### Lower the gate when a voice is learned, and check every cut

* Good, because a quiet person would be heard.
* Bad, because it lets more sound reach a check that is unsure on short speech, before anything is
  measured in a room.

## More Information

Settings › Eris voice › Voice check says it beside the rest of what the learned voice does. The
Keeps panel still names the stored voice the one for approvals: it is the same voice, kept the same
way, and nothing more is kept for this.

Rows 8a and 8b of `docs/qa/eris-cut-in.md` check it by hand and write down the scores the margin is
set from. The unit tests run over a fake speaker model (`cut_in/whose_tests.rs`,
`crates/desk-core/tests/audio_cut_voice.rs`).
