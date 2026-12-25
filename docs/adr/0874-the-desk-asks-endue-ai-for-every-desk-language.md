---
status: accepted
date: 2026-12-21
decision-makers: Team endue
---

# The desk asks endue AI for every desk language, and rests one endue AI does not have

Amends [ADR 0515](0515-eris-hears-and-speaks-through-endue-ai.md) (only Korean and English go to
endue AI) and [ADR 0827](0827-endue-ai-is-her-only-voice.md) (a sentence endue AI does not say is soul
text only, language by language decided on the desk).

## Context and Problem Statement

Eris answers in the desk's six languages (ADR 0493), but the desk asked endue AI for her voice and
ear in Korean and English alone: the list stood in the page (`CLOUD_LANGS`) and in the core
(`VoiceLang`). endue AI is her only voice (ADR 0827), so on a Japanese, Chinese, French or German desk
she had none, and would have none until a new desk shipped after endue AI learned the language. endue
AI still takes only `ko` and `en` today and answers any other with 400 `VOICE_LISTEN_INVALID_INPUT`.
How does she speak a language the day endue AI does, without asking in vain with every line until then?

## Decision Drivers

* A language endue AI adds works on the desks people already have
* A language it lacks costs next to nothing: no request per sentence, no turn's audio sent in vain
* Korean and English stay as they are

## Considered Options

* Ask for every desk language, and rest one endue AI answers `unsupported`
* Ask endue AI for the list of its languages first
* Keep the list on the desk and widen it with a release once endue AI serves more

## Decision Outcome

Chosen option: "ask, and rest", because the answer endue AI already gives is enough. A list needs an
endpoint endue AI does not have, and a wider list on the desk needs a release for each language.

* **Core**: `VoiceLang` is the desk's six. `voice_unsupported` reads the 400's code, and `Core` answers
  it as the miss `unsupported`, which the page does not ask for again. A language the desk does not
  have is `unsupported` with no request, as before.
* **Limits**: the 400 carries the same code for a text or turn endue AI does not take, so the desk
  asks only within endue AI's limits. The page cuts a sentence longer than endue AI speaks at once
  (240 characters) where a clause or a word ends (`speech-pieces.ts`) and the pieces play in order;
  the core refuses a sentence or a turn outside the limits (`speech_fits`, `dictation_fits`) as the
  miss `invalid`, with no request, and `invalid` rests no language. endue AI names what it refused
  in `details.field`: `language` is `unsupported`; `text`, or a field the desk does not know, is
  `invalid`; none, as before endue AI named it, is still read as the language.
* **Page** (`cloud-langs.ts`): one gate per desk, shared by her voice, her acks and her ear. An
  `unsupported` answer in a language endue AI is not known to have (Korean and English are) and has not
  spoken in this session rests that language for 10 minutes: her lines are soul text only, no ack is
  fetched and no turn's audio is sent. Once endue AI spoke a sentence in a language, `unsupported` is
  about that sentence alone.
* Until endue AI has spoken a language, one sentence or one ack is asked at a time, so a language it
  lacks costs one request in 10 minutes, not two sentences and five acks at once.

### Consequences

* Good, because the day endue AI serves Japanese, Chinese, French or German, she speaks and hears it
  within 10 minutes on every desk with this change; no desk release is needed.
* Good, because Korean and English are asked for as before.
* Bad, because Japanese, Chinese, French and German stay soul text only until endue AI serves them.
* Bad, because a turn in one of those languages that the device heard no words in now leaves the
  computer where `eris.manner.cloudVoice` is on, as a Korean or English one does: at most one in 10
  minutes while endue AI refuses them.
* Bad, because the 400 does not say what it refused: a first sentence endue AI refuses for a reason
  the desk does not know of rests the language too while endue AI names no field, and a Korean or English sentence it refuses is
  no longer asked for twice. Its length is never that reason: the desk keeps to endue AI's limits.

## More Information

`packages/runtime/src/eris/cloud-langs.ts`, `packages/runtime/src/eris/speech-pieces.ts` and their
tests, `crates/desk-platform/src/voice.rs`,
`crates/desk-core/src/core_endue_voice.rs`.
