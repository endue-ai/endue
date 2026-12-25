---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# endue AI is her only voice, and a line it does not say is soul text only

Supersedes [ADR 0773](0773-every-line-of-hers-speaks-in-endue-ais-voice.md) (a woman's voice of the
desk stands in for endue AI's). Amends [ADR 0515](0515-eris-hears-and-speaks-through-endue-ai.md)
(any miss hands the rest of a reply to the desk's voice), [ADR 0611](0611-she-answers-within-a-second-of-the-last-word.md)
(her ack in the desk's voice), and, on the desk, [ADR 0457](0457-eris-asks-before-she-downloads-her-voice.md),
[ADR 0618](0618-the-person-picks-eriss-voice-by-listening.md) and
[ADR 0697](0697-erises-fixed-lines-ship-recorded-in-her-voice.md): the desk no longer asks to download the
local voice, Settings no longer offers it or its presets, and her recorded lines are not played.

## Context and Problem Statement

Signed in, Eris sounded clean most of the time and strange some of the time. Her lines came from
four engines: endue AI's voice, the local Qwen3-TTS 0.6B voice, the Mac's system voice and the
page's Web Speech, and the desk moved between them on its own:

* A sentence endue AI missed (slower than 7 s, failed, a clip that would not play) handed the rest of
  the reply to a stand-in, Sohee on the local model, so her voice changed in the middle of a reply.
* Without the local model, or when its helper ended before its first sound, the stand-in and her own
  voice were the Mac's system voice; in Korean, without a downloaded voice, that is Reed, Eddy or
  Rocko, which sound like an old screen reader.
* The local model samples each line afresh (temperature 0.9, a seed from the clock), so the same
  voice sometimes slurs a word or trails off, and on a busy CPU it stutters.
* Signed out or closed, every line went to the desk's own voice for at least a minute.

The person decided that every sound of hers comes from endue AI, and that a line endue AI cannot
say is not said rather than said in another voice.

## Decision Drivers

* One voice, endue AI's, for every sound she makes
* No other kind of voice takes over in the middle of a reply, or for a whole one
* She never goes blank: what she does not say still shows as soul text, for as long as it takes to read

## Considered Options

* endue AI only; a line it does not say is soul text, signed out included
* endue AI while signed in, soul text for a missed sentence, the desk's own voice when signed out or
  closed
* Keep the stand-in (ADR 0773)

## Decision Outcome

Chosen option: "endue AI only", because it is the only one in which the person never hears a voice
other than endue AI's. Signed out or closed, she has no voice until endue AI speaks for her again.

* `cloud-voice.ts`: a sentence endue AI answers `failed` is asked for once more; one it still does
  not say (slow, failed again, unsupported, a clip that will not play) shows as soul text for its
  reading time (`msPerChar`) and the next sentence plays in endue AI's voice. Closed or signed out,
  endue AI rests 60 s and the rest of the reply, and every line in that time, is soul text only.
  `reply` and `queue` answer null while endue AI does not speak, so a spoken turn shows its answer
  as it does with her voice off. (Since then: a sentence whose audio has not come 1.2 s after its
  turn shows as soul text first (`SOUL_FIRST_MS`, the speech's `onShow`), and endue AI's voice still
  says it when the audio comes; one it never says is read from when it showed.)
* `ack.ts`: an ack is endue AI's kept clip or none.
* `local-voice.ts`: `erisVoices` has no desk voice; `replyVoice`, the stand-in, `offerVoice` and
  `warmVoice` are gone, with `speech-queue.ts` and `speakAloud`. Settings drops the local voice row
  and its presets (`eris-voice-row.ts`, `eris-voice-pick.ts`) and their words.
* The shell's local and system voices (`desk-voice`, the `eris-voice` helper) are left as they are:
  the first run before sign-in still plays its recordings, and nothing on the desk says her lines
  through them.

### Consequences

* Good, because the person hears one voice, endue AI's, or none: no mid-reply switch, no system
  voice, no local model's slips.
* Good, because the desk no longer offers a 2.5 GB download and holds 1.3 GB of memory for a voice it
  does not use.
* Bad, because signed out, closed, offline or with `eris.manner.cloudVoice` off she is silent.
* Bad, because a sentence endue AI misses is missing from what she says; the person reads it instead.
* Bad, because the local voice, its helper and her recordings still ship though nothing on the desk
  plays them; taking them out of the build is left to a later change.

## More Information

`packages/runtime/src/eris/{cloud-voice,ack,local-voice,her-voice}.ts` and their tests.

Since ADR 0881 the brain is told when a turn's answer will be heard, so it answers as speech before
her voice reads it.

Her recorded fixed lines (ADR 0697) have left the build: `apps/eris/ui/recordings`, `recorded.ts`,
`scripts/eris-voice/record-eris.mjs` and the voice host's `recording`. The first run's recordings
stay, and so do the local voice and its helper.
