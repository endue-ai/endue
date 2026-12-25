---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

# Eris asks before she downloads her voice

Amends ADR 0422, under which a Mac with 16 GiB or more downloads the model in the background.

## Context and Problem Statement

The desk downloaded 2.5 GB from Hugging Face on its first start, for a voice the person may never turn on,
and asked afterwards whether to use it. The `curl` it started went on after the desk had quit. When is the
model downloaded, and what ends that?

## Decision Drivers

* Nothing large is downloaded without a yes
* A reply is not held up by a question or a download
* Whoever answered, or has the model, is not asked again

## Considered Options

* Ask at the first start
* Ask at the first microphone request, as ADR 0422 asks whether to use the voice
* Ask when Eris first says a reply aloud

## Decision Outcome

Chosen option: "ask when Eris first says a reply aloud", because the person then hears what the question is
about, and whoever only types to her, or has muted her, is never asked.

* **No yes, no request.** The desk asks Hugging Face for nothing, not even for a newer version, until the
  person chooses the local voice in the question or in Settings. Nothing is downloaded at the start either:
  a download the desk's end cut short goes on at the next spoken reply, or from Settings.
* **One question**, ADR 0422's, with the size and the source in it, on the same Macs. She speaks with the
  system's voice meanwhile. "Download" is the yes for that version. "Not now" saves nothing, and the next run
  asks again. "Never ask" is ADR 0422's preference, and leaves the voice as it is. Where the model is here
  already, the question is only whether to use it.
* **Settings** says whether the voice is downloaded and, while it comes, how much of it has. Choosing the
  system voice, or "Stop download", stops it. Choosing the local voice again goes on from there.
* **The download ends with the desk.** `curl` prints the file and the desk writes it, so a desk that quits
  ends `curl`, and `curl` finds nobody to print to after a desk that crashed.
* **A version is downloaded as it was agreed to.** The desk looks for a newer one only after it has tried.

### Consequences

* Good, because a new desk downloads nothing the person did not ask for.
* Bad, because the first replies after a yes still have the system's voice.
* Bad, because a question now opens while she speaks.
* Weights downloaded without a question before this stay where they are.

## More Information

`crates/desk-voice`, `desktop/desk/shell/src/eris_voice.rs`, `packages/runtime/src/eris/local-voice.ts` and
`packages/runtime/src/settings-ui/eris-voice-row.ts`.

`specs/runtime/v0/eris-voice.md` still says what this changes. For its maintainers:

* "A Mac with at least 16 GiB physical memory stages the 0.6B CustomVoice model in the background." No Mac
  does before a yes.
* "Only Apple Silicon Macs meeting that memory threshold offer it during a spoken request." The threshold is
  now named nowhere before, and the question comes as she says a reply.
* "The first microphone request for each model version offers local synthesis, the system voice, or the
  system voice with future questions suppressed." The first spoken reply does, and it offers the download,
  "Not now" and "Never ask".
* "Both ordinary answers apply to that model version." Only the yes does: "Not now" is for the run.
