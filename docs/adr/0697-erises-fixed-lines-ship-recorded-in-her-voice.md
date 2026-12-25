---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris's fixed lines ship recorded in her voice

## Context and Problem Statement

When the local voice (Qwen3-TTS 0.6B, ADR 0446) is not downloaded or cannot run, the shell reads
Eris's replies with the system's voice. Her error lines are the ones a person hears most often in that
state: "I need the microphone to hear you", "I didn't catch that", "I can't turn speech into words on
this computer yet". In the system voice they sound unlike her and poor.

## Decision Drivers

- The lines she says when something fails sound like her, with no download.
- Her voice stays one voice: the recordings are her live voice (Aiden), not another speaker.
- A changed line is never played with its old words.

## Considered Options

- Record the fixed lines ahead of time with her own engine and ship them, as the first run does.
- Ask endue AI's voice for them at run time.
- Keep the system voice.

## Decision Outcome

Chosen option: record them. `scripts/eris-voice/record-eris.mjs` renders `eris.talk.nothing`,
`refused`, `unheard`, `speechRefused` and `failed` in English and Korean, the local voice's languages,
with the pinned engine and weights, into `apps/eris/ui/recordings/<lang>-eris-<id>.wav`, and writes
`lines.json` with the words each clip says. The runtime's local voice plays a clip whenever a reply is
exactly one of those lines in that language, before asking the host to synthesise; a missing clip falls
back to the host's voice and then to Web Speech. The shell plays clips from `eris/ui/recordings` as it
does from the first run's folder. endue AI's voice, when on, still speaks first.

### Consequences

- Good: her error lines sound like her on every Mac, at once and offline.
- Good: `recorded.test.ts` fails when a catalog line no longer matches its clip's words.
- Bad: about 2.5 MB more in the app bundle; ja, zh, fr and de keep the system voice.
- Bad: changing one of these lines needs the engine and weights to record it again.

Since ADR 0827 the desk plays none of these clips; they have left the build (ADR 0827, More Information).
