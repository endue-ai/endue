---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# A sentence endue AI cannot voice is asked again, and her voice is loud

Amends [ADR 0515](0515-eris-hears-and-speaks-through-endue-ai.md) (endue AI's voice resting) and
[ADR 0610](0610-the-desk-plays-her-voice-so-the-person-can-cut-in.md) (the desk plays her voice).

## Context and Problem Statement

She stopped speaking in the middle of answers, and then said nothing for a minute. The record of
how her answers ended (ADR 0906) showed why: endue AI answers one sentence with "closed", the same
code it gives when voice is off for the person, and the desk then rests endue AI's voice for sixty
seconds. The rest of the answer and the next answers went silent. The person also asked for her
voice to be loud by default; clips from endue AI vary in loudness and play as they come.

## Decision Drivers

* One sentence endue AI fails does not silence the answer or the next ones
* Voice that is really off for the person still rests, so the desk does not ask in vain
* Her voice is heard over the room without the person turning up the system's volume

## Considered Options

* Ask a closed sentence once more, and rest only when the answer's first sentence is closed twice
* Never rest on "closed"
* Keep resting; wait for endue AI to tell the two apart

## Decision Outcome

Chosen option: "ask once more, rest only on the first sentence closed twice", because a failure
mid-answer is endue AI's, while voice that is off fails from the first sentence every time.

* A sentence answered "closed" or "failed" is asked once more. Still closed after a sentence of the
  answer spoke, it is shown as text and she goes on; closed twice before any spoke, endue AI rests
  as before.
* Each clip is brought to one loudness before the desk plays it, its peaks bent under full scale:
  `desk.eris.volume` is `quiet` (-24 dBFS), `normal` (-18) or `loud` (-13), loud unless chosen, in
  Settings > Eris. At most 18 dB louder or 12 dB quieter; silence stays silent. The system's volume
  still sets the rest.

### Consequences

* Good, because one failed sentence costs one sentence, and she is heard at once.
* Bad, because a closed sentence costs one more request; why endue AI fails a sentence is still
  found only in its own logs.

## More Information

Code: `packages/runtime/src/eris/cloud-voice.ts`, `voice-level.ts`, `voice-out.ts`,
`local-voice.ts`, `her-voice.ts`, `core/defaults.ts`, `settings-ui/eris-voice.ts`. Tests:
`eris/cloud-voice.closed.test.ts`, `eris/voice-endings.test.ts`, `eris/voice-level.test.ts`,
`eris/voice-out.test.ts`.
