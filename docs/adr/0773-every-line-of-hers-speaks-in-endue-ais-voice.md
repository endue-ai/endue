---
status: superseded by 0827
date: 2026-12-16
decision-makers: Team endue
---

# Every line of hers speaks in endue AI's voice, and a woman's voice stands in for it

Amends [ADR 0515](0515-eris-hears-and-speaks-through-endue-ai.md) (endue AI hears and speaks for her)
and [ADR 0611](0611-she-answers-within-a-second-of-the-last-word.md) (her ack). Leaves
[ADR 0618](0618-the-person-picks-eriss-voice-by-listening.md) (the person picks the local voice) as
it is while endue AI does not speak for her.

## Context and Problem Statement

On a Mac signed in to endue AI the person heard Eris change from a woman's voice to a man's and back.
Her lines came from two voices that do not sound alike: endue AI's (a woman's, chosen on endue AI)
and the desk's own (Aiden, a man's, ADR 0446, or a man's system voice, ADR 0493). Three paths mixed
them:

* Only the answers of spoken turns went to endue AI. The lines she says first (what she tells,
  briefs, reminds of, asks, halts, undoes, offers and walks through) always used the desk's voice.
* Her ack is a clip endue AI made earlier and the desk kept, so it played in endue AI's voice even
  while endue AI rested after saying it would not speak (closed, signed out); the answer that
  followed was the desk's.
* A sentence endue AI missed (failed, slow, a clip that would not play) handed the rest of the reply
  to the desk's voice, a man's, in the middle of what a woman was saying.

The person chose one voice, endue AI's, for all of her lines. The desk does not know which voice
endue AI speaks in: the speech call carries no voice and answers only audio.

## Decision Drivers

* One voice for every line of hers while endue AI speaks for her
* She never goes quiet: a line endue AI cannot say is still said
* Where the desk must say part of a line, the person does not hear another kind of voice take over
* Signed out, closed for the person, or with endue AI's voice off in the mode, her voice is the
  person's pick, as before

## Considered Options

* Every line through one set of her voices per desk, the ack following the answer's way, and a
  woman's voice of the desk standing in for a line endue AI missed in passing
* Every line through endue AI, with the desk's voice (the person's pick) for any miss
* The desk's voice for every line (endue AI's voice off)

## Decision Outcome

Chosen option: "one set of her voices per desk, the ack following the answer, a woman's voice
standing in", because it is the only one in which the person hears no man's voice while endue AI
speaks for her. With the pick for misses a slow sentence still turns her into a man; the desk's
voice alone gives up the voice the person chose.

* `eris/her-voice.ts`: `herVoices(ctx)` makes her voices (`erisVoices`) once per desk. Spoken turns
  and every mount that says a line (feed, briefing, promises, asks, halt, undo, speak-up, abilities,
  access offer, setup walk) use them; a test keeps any part of the desk from saying her lines with
  the desk's voice alone.
* `cloud-voice.ts`: `resting()` says endue AI said it does not speak for her now. A reply goes on in
  the stand-in voice (`standIn`) once endue AI spoke a sentence of it, or when the miss is passing
  (failed, timeout, unsupported, a clip that would not play); closed or signed out from its first
  sentence, the desk's own voice says it.
* `local-voice.ts`: the stand-in is the local preset `STAND_IN_VOICE` (Sohee), said through
  `replyVoice(host, voice)`, which plays none of her recorded clips (ADR 0697, recorded as Aiden). Her
  ack is endue AI's only while endue AI does not rest; else it is the desk's, as her answer is.
* desk-voice: `voices::woman` names the presets that are a woman's voice (Sohee, Vivian, Serena, Ono
  Anna). Where the local voice is not here, the Mac's system voice keeps to a woman's for them
  (Yuna, Samantha, then macOS's Flo, Sandy, Shelley) and to a man's only where none is installed.

### Consequences

* Good, because while endue AI speaks for her the person hears a woman throughout: her answers, her
  acks and the lines she says first.
* Good, because a rest after closed or signed out now holds for all of her lines and her acks at once.
* Bad, because the stand-in is like endue AI's voice, not the same: a missed sentence still sounds
  like another woman.
* Bad, because the lines she says first now wait for endue AI (one sentence's synthesis) rather
  than starting on the desk, and her fixed lines no longer play their recordings while endue AI
  speaks for her.
* Bad, because `STAND_IN_VOICE` follows endue AI's voice by hand: if endue AI's voice changes to a
  man's, the constant changes with it. A voice endue AI names in its answer would remove that.
* Neutral, because a person who picked a woman's preset (ADR 0618) also hears a woman's system voice
  where the local voice is not here.

## More Information

Web Speech, the last resort of a page with no native voice, keeps its man-first order (`mouth.ts`).
By hand on a Mac signed in to endue AI: ask a spoken question, wait for a reminder or a briefing,
and halt her ("멈춰"); every line is endue AI's voice. With the network cut mid-answer, the rest is a
woman's voice.
