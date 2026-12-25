---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Only the person's voice says the number aloud

## Context and Problem Statement

An agent's tier 3 act (send, pay, delete) waits for a number that Eris shows on the screen and never
says (ADR 0621). Anyone near the computer can read it and say it aloud: a visitor, a call on the
speaker, a video. The issue asks for an optional check that the voice saying the number is the
person's own, with a speaker model that runs on this computer and keeps only an embedding, and with
false accept and false reject rates measured on recorded voices and on the person's own voice.

## Decision Drivers

* Nothing about the person's voice leaves the computer or is kept as audio
* A refused voice only costs typing the number, so a false accept matters more than a false reject
* A spoken number is short: one to two seconds of speech
* No native runtime to ship for three systems; the model comes only after the person's yes
* A voice the desk can no longer check never refuses every spoken number for good

## Considered Options

* 3D-Speaker ERes2Net base (zh-cn 200k, 39.6 MB, Apache-2.0) from the sherpa-onnx release, run with
  tract (pure Rust)
* 3D-Speaker CAM++ (zh-cn, 28 MB), the same way
* WeSpeaker ResNet34 (VoxCeleb, 26 MB)
* The OS: no system speaker-verification API on macOS, Windows or Linux

## Decision Outcome

Chosen option: "ERes2Net run with tract", because it told voices apart best on short lines and tract
runs it with a symbolic length to within 1e-6 of onnxruntime, with no native library.

* The model's features are Kaldi's 80-band filterbank as sherpa-onnx computes it (no dither, frames
  centred and mirrored at the edges, DC removed, 0.97 pre-emphasis, Povey window, 20 to 7600 Hz),
  then each band's mean taken out (`crates/desk-speaker/src/fbank.rs`; a test holds it to Kaldi's
  numbers within 1e-3, and its embedding matched sherpa-onnx's at cosine 1.0000000). Speech is cut
  from the first to the last 20 ms frame 15 dB above the line's 10th percentile and above -50 dBFS.
  A saying needs one second of speech, a check 0.4 s; a line is cut at ten seconds.
* The core keeps the voice in the caller's own store (`audio.speaker`): the model version and up to
  five unit embeddings at four decimals, never audio (`audio.speaker.learn`). `audio.speaker.check`
  compares a line's embedding with their normalised mean by cosine: `same` at 0.40 or more. A print
  made by another model version is `not_found`. All three methods need `audio:capture`. The core
  holds the model through a `SpeakerModel` trait that desk-boot fills with `desk-speaker`, so
  desk-core does not depend on tract.
* desk-voice downloads the model only after Download in Settings › Eris voice › Voice check, pinned
  by name, size and sha256, never looked up and never asked at start, into the desk's data folder
  (`eris-speaker`), as it does her hearing model (ADR 0546). The shell answers `eris_voice` with
  `model: "speaker"`; only the main page may call it.
* The check is on while a voice is learned; there is no switch. Learn my voice shows three lines to
  read, one at a time, as notices (not spoken, so her voice is not learned), and keeps the voice only
  when all three are taken. Forget my voice turns it off; Remove model forgets the voice first.
  Settings drives it all through `desk.eris.voice`, which refuses any caller but the desk.
* With a voice learned, the number of a tier 3 question said aloud goes ahead only when
  `audio.speaker.check` says `same` for the line's audio, which the ear keeps in memory as 16 kHz
  for the turn (after her name, for a wake capture) and drops. Anything else (another voice, no
  audio, under 0.4 s, a failed check, a store it cannot read) and she says she could not confirm the
  voice and asks for the number typed. A spoken no or later, a wrong number, a typed answer and tier
  2 questions are never checked. The voice print is a store in Settings › What Eris keeps (ADR 0667,
  `after: "relearn"`).

### Measurements

Recorded voices, 16 kHz: 4 voices learned from 3 sayings each (public recordings from the
sherpa-onnx test sets), tested against their other lines and 21 other voices (another speaker of
that set, 7 WenetSpeech and 2 GigaSpeech lines, her own recorded voice lines, 10 espeak-ng voices in
Korean and English). Each line also cut to its first 2, 1.5 and 1 s of speech.

| Model (onnxruntime) | Whole lines | 2 s | 1.5 s | 1 s |
| --- | --- | --- | --- | --- |
| ERes2Net, equal error rate | 0 % | 0 % | 0 % | 2.9 % |
| CAM++, equal error rate | | | | 6.1 % (34 % rejects at no false accept) |
| ResNet34, equal error rate | | | | 5.7 % |

ERes2Net in Rust (`cargo run -p desk-speaker --release --example measure`) at 0.40:

| Speech | Genuine / other tries | False accept | False reject | Lowest genuine / highest other |
| --- | --- | --- | --- | --- |
| Whole lines | 9 / 623 | 0 % | 0 % | 0.52 / 0.39 |
| 2 s | 14 / 890 | 0 % | 0 % | 0.44 / 0.35 |
| 1.5 s | 21 / 1359 | 0 % | 0 % | 0.41 / 0.38 |
| 1 s | 35 / 2161 | 0 % | 11.4 % | 0.18 / 0.33 |

One saying of three seconds takes 487 ms on one core of the container, one second 136 ms. The
person's own voice on a Mac (enrolment, then 20 approvals in a quiet and in a noisy room) is in
`docs/qa/eris-voice-check.md`; its numbers are added here once measured.

### Consequences

* Good, because a number read off the screen by someone else is refused, and nothing of the voice
  but 512 numbers per saying is kept.
* Good, because a voice that cannot be checked any more is forgotten with the model, and every
  doubt only asks for typing.
* Bad, because a number said in one second or less is refused about one time in nine; "38번으로
  해" passes more often than "38".
* Bad, because the measurement holds 25 voices and few genuine lines; the margin at 1.5 s is thin
  (0.41 against 0.38) and the person's own numbers decide whether 0.40 stays.
* Bad, because a recording of the person's own voice saying the number would pass: this is no
  defence against replay.
* Bad, because hands-free commands' own spoken code (desk-handsfree `Tier::Code`) is not checked
  yet.

## More Information

Issue #1284. Builds on ADR 0621 (approvals in words), ADR 0503 (her name, whose sayings are learned
the same way), ADR 0546 (a model downloaded after a yes) and ADR 0667 (what Eris keeps). ADR 0879
checks the same voice before a cut-in over her line ends it.
