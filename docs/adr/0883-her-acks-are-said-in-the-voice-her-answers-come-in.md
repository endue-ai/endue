---
status: accepted
date: 2026-12-21
decision-makers: Team endue
---

# Her acks are said in the voice her answers come in

Changes ADR 0611 (she answers within a second of the last word), which kept each ack once.

## Context and Problem Statement

Her short acks ("바로 볼게요", "확인해볼게요") are synthesized by endue AI once and kept in the
desk's store (ADR 0611), keyed by language and text only. endue AI reads her lines in the voice her
agent picked from its voice catalog, or its own default for the language, and that voice can change.
A desk kept acks made on 2026-12-13 in one voice and went on playing them after her agent's voice
changed, so the acks came in a woman's voice and the answers in a man's. The desk never asked again,
because the text had not changed. How does the desk keep acks in the voice of her answers?

## Decision Drivers

* One voice in a turn: the ack and the answer sound like the same person.
* The ack still never waits on the network (ADR 0611).
* A change of voice on endue AI reaches the acks without a restart or a setting.
* Few extra requests to endue AI.

## Considered Options

* Key kept acks by the voice endue AI names for each clip, and hear that voice once a run.
* Ask endue AI for every ack each time.
* Forget kept acks on each start.

## Decision Outcome

Chosen: key kept acks by the voice endue AI names, because it keeps acks local and follows a
change of voice within a turn.

* endue AI's `/voice-listen/speech` answer names the voice it read the sentence in (`tts.voice`).
  `desk-platform` reads it into `VoiceAudio.voice`, the shell passes it to the page with the
  sentence's audio, and the runtime's `CloudSpoken` carries it.
* Her answers and her acks share one `SpokenVoice` (`eris/voice-id.ts`): the voice of endue AI's
  latest clip this run. Every sentence of an answer tells it.
* A kept ack carries the voice it was read in, `""` when endue AI named none. An ack is said only
  when its voice is the one endue AI reads her in now; one kept in another voice, or kept before
  voices were named, is never said and is made again.
* Once a run, before endue AI has read anything, warming her acks asks one ack again rather than
  reading it back, to hear her voice; the others are read back when they are in it, or made again.
* When an answer comes in another voice, her acks in every language kept this run are made again
  in the background; an ack asked for meanwhile is not said.
* An endue AI that names no voice keeps its acks as before, with one ack asked again each run.

### Consequences

* Good, because acks and answers sound the same, and a voice picked on endue AI reaches the acks
  within one answer.
* Good, because acks still play from this computer without waiting.
* Neutral, because each run asks endue AI for one ack in each language she speaks.
* Bad, because the desk learns of a change of voice from an answer: the ack of the turn whose answer
  first comes in the new voice is still in the old one, and the next ack may be skipped while its
  replacements are made.

### Confirmation

`packages/runtime/src/eris/ack.test.ts`: acks kept before voices were named are made again in her
voice; after an answer in another voice the old acks are never said and all are made again; after a
restart one ack is asked again, and all are made again when the voice changed while the desk was
closed; an endue AI that names no voice keeps its acks. `cloud-voice.test.ts`: each sentence tells
the shared voice. `desktop/desk/src/eris-voice.test.ts`, `eris_cloud_voice.rs` and
`crates/desk-platform/tests/voice.rs`, `crates/desk-core/tests/endue_voice.rs`: the voice comes
through from endue AI's answer to the page, and nothing when it names none.

## Pros and Cons of the Options

### Key kept acks by the voice endue AI names

* Good, because it follows the voice endue AI actually used.
* Bad, because it needs one request a run to hear the voice before any answer.

### Ask endue AI for every ack each time

* Good, because the voice is always current.
* Bad, because the ack would wait on the network, which ADR 0611 rules out.

### Forget kept acks on each start

* Good, because it is simple.
* Bad, because it asks for every ack on every start and still misses a change made while the desk
  runs.

## More Information

Found on a real desk: its acks were kept on 2026-12-13, and their pitch (about 180 to 260 Hz)
was a woman's voice while her answers came in her agent's newer, male voice. endue AI picks the
voice from the agent's catalog choice since its agent voice catalog, else its default for the
language.
