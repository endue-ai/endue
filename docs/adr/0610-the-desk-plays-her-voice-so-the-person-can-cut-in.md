---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# The desk plays her voice itself, so the person can cut in over her

## Context and Problem Statement

While Eris speaks, her ear is closed (ADR 0601): she would hear her own voice through the speakers
as the person's. So "wait", "no" or "stop" said over a long reply does nothing; the person waits or
reaches for Escape. Hearing over her needs her voice taken out of the microphone (acoustic echo
cancellation), and a canceller needs the exact signal that went to the speakers. Her endue AI
voice played in the page (ADR 0515), and the desk's own voices (the local voice, the system voice,
Web Speech) play in other processes, so the core never had that signal.

## Decision Drivers

* A cut-in stops her within 300 ms of the person's words
* Her own voice, music and a far TV never stop her
* Nothing leaves the computer before a cut-in; recognition stays on the device (ADR 0406)
* Every desk OS, with no OS-specific voice processing to keep in step
* Testable with recorded audio, without a speaker or a microphone

## Considered Options

* The OS's voice processing (macOS VoiceProcessingIO, Windows communications mode): it cancels
  only what plays through its own unit, ducks every other sound, and differs per OS
* The browser's `echoCancellation` on getUserMedia: the desk's microphone is the core's capture
  (ADR 0245), not the page's
* The core plays her voice and cancels it in software (WebRTC AEC3, the `sonora` Rust port)

## Decision Outcome

Chosen option: "the core plays her voice and cancels it in software", because only then does the
canceller hold the very samples that reached the speakers, on every OS, and the same code runs in
tests over recorded rooms.

* `audio.play` (runtime only) queues pieces of one of her lines, LINEAR16 with what the line says;
  `audio.hush` ends it; `audio.played` says how each line ended: `done`, `hushed` or `cut`.
* `audio.capture.start` takes `echo`: the desk's one canceller (16 kHz, AEC3 with a strong first
  echo gain) is lent to that capture and takes her voice out of its frames and words. The canceller
  stays warm between captures, so music and a TV are heard as the room, not as new sound.
* A near-voice gate (12 dB over the room's floor and above -35 dBFS) marks the person close to the
  microphone. While a line plays, a runtime capture with `echo` and `transcribe` whose first three
  words since the line began start with a cut-in of the desk's language (잠깐, 아니, 멈춰; wait,
  no, stop; and the other four languages) cuts it, if the gate opened in the last second and her
  own line does not say those words. The core hushes at once and sends `cut` with the words heard.
* The runtime plays endue AI's clips through `audio.play` (decoded in the page). While such a line
  plays, her spoken turn opens an echo ear on the device, with nothing sent to endue AI. A cut stops
  her soul text, and she listens on that ear: the words after the cut-in are her next line, and a
  cut-in alone ends the turn without a word.

### Consequences

* Good, because "잠깐, 그거 말고 내일 일정" over a long reply stops her and is answered.
* Good, because the recorded-room tests hold the canceller to 25 dB and the gate to 300 ms.
* Bad, because the desk's own voices still play outside the core, so her ear stays closed while
  they speak (ADR 0601 stands there) until they are routed through `audio.play` too. Amended by
  ADR 0759: the local voice and the Mac's system voice play through the desk.
* Bad, because the thresholds come from synthesized rooms; real speakers, rooms and Bluetooth
  delays must be checked on a Mac, and a delay past about 500 ms defeats the canceller.
* Bad, because the microphone stays open while she speaks through the desk (on-device only).

## More Information

Issue #1270. Amended by ADR 0757: two words of the person's own cut her too, not only a cut-in.
ADR 0877: the ear of a spoken turn asks for her voice taken out too, where the desk can.
Amends ADR 0601 (her ear while she speaks) and ADR 0515 (where her endue AI voice
plays). Builds on ADR 0245 (audio.capture) and ADR 0406 (words on the device).

Amended by ADR 0879: with the person's voice learned, a near voice the speaker model tells is
another's does not cut her.
