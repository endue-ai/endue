---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# "Hey Eris" wakes her through a template engine of our own, learned from the person's voice

Continues ADR 0245 (microphone capture), ADR 0406 (speech becomes words on the device) and ADR 0444
(Listening is hands-free use).

## Context and Problem Statement

With Listening on, the OS recogniser hears every line and the router looks for her name in the words
(#1120). The recogniser should not run until her name is heard, and nothing heard before it should be
kept. `audio.capture.start { wakeWord }` was in the spec and answered `unsupported`. Which engine
hears the name, under which licence, at what size, how often does it wake by mistake or miss, and
what does it cost at rest?

## Decision Drivers

* Apache-2.0 distribution of the desk, model weights included; no key, account or network
* Korean and English first; her name is short and close to common words ("Iris", "Eric", "엘리스")
* Nothing before the name leaves the engine; the recogniser opens only after it
* Small and cheap at rest: the desk runs all day with no window (ADR 0225)
* Testable in CI without a microphone or a model download

## Considered Options

* **openWakeWord**: code Apache-2.0, but its pretrained models are CC BY-NC-SA 4.0, so they cannot
  ship. A "Hey Eris" model would be trained from synthetic speech whose voices carry their own
  licences, and run on ONNX Runtime. Not usable as it stands.
* **Porcupine (Picovoice)**: proprietary engine and models, an AccessKey per device, custom words
  made in its console. Not compatible with an Apache-2.0 desk with no account.
* **sherpa-onnx keyword spotting**: code Apache-2.0; the 3.3 M-parameter GigaSpeech zipformer is
  published as Apache-2.0 (int8 files 5.2 MB, plus ONNX Runtime). Open vocabulary, English and
  Chinese models only, none for Korean; trained on GigaSpeech, whose own terms should be read before
  shipping. Measured below.
* **Vosk with a grammar**: Apache-2.0 code and models (small English 40 MB, Korean 82 MB), but it is
  a full recogniser running all the time, which is what the requirement rules out. Not measured.
* **rustpotter**: Apache-2.0, pure Rust, the same idea as ours (DTW over MFCCs of a few recordings)
  or small trained models; its author calls it not production-grade. A dependency to audit for what
  ~560 lines give us with every threshold in our hands.
* **A template detector of our own**: mel cepstra (13, with deltas, normalized per stretch) and
  dynamic time warping against three sayings the person records once. Apache-2.0 by construction,
  no model file, any language.

## Decision Outcome

Chosen option: "a template detector of our own", because it is the only one that ships under
Apache-2.0 with nothing to download, hears Korean as well as English, and woke on nothing in 32 hours
of speech in the measurements below, at a cost at rest that does not show.

* `desk-sys::audio::wake`: `Template::learn` (a saying of 0.2 to 2 s) and `Detector::push`, which
  keeps two seconds of features and no audio, compares only while there is speech, and wakes below
  `THRESHOLD` (1.25), then rests 1.5 s.
* `audio.wake.learn` keeps a saying's cepstra (as text, two decimals) in the caller's own store,
  three at most; `audio.wake.forget` clears them. A wake capture is 16 kHz; before any saying it is
  `not_found`.
* A wake capture sends nothing before the name: no `audio.frame`, no `audio.heard`, no recogniser.
  Then `audio.wake` once, and the line's frames and words until the caller stops it.
* The runtime: the rail's Listening switch is `desk.eris.hey` (off by default, kept across restarts).
  While it is on, the screen unlocked, the mode's `eris.scope.mic` is `wake-word` and her turn is at
  rest, it holds one wake capture, shown as the microphone on for Eris (ADR 0245). Her name starts a
  spoken turn on that same capture, so the words after the name are heard; the next wake capture
  opens when the turn is over. Turned on with no saying learned, she asks for her name three times.
  `desk.eris.summon` with `hold: "down"`/`"up"` is push to talk.

### Measurements

All on synthesized speech (espeak-ng voices, 16 kHz, pace ±15 %, pitch ±8, level 0.3 to 1.0, noise
−62 to −42 dBFS), on this lane's Linux container (x86-64, one core of four), release build. Sixteen
voices, eight saying "hey eris", eight "에리스", each learned from three of its own sayings and tested
on six more and on its near-names; the false wakes over one hour of English and one of Korean prose
read by other voices, with no name in it, for each voice's templates (32 voice-hours).

| | ours, threshold 1.25 | sherpa-onnx KWS (3.3 M, int8) |
| --- | --- | --- |
| her name woke her | en 38/48 (79 %), ko 33/48 (69 %) | en 3/72, ko 0/60 (no Korean model) |
| "hey iris", "harris", "paris", "heiress", "hey ares", "eris" | 0/48 | 2/132 over all English near-names |
| "hey eric" / "hey erin" | 3/8 / 2/8 | |
| "아이리스", "에리카", "그리스", "에릭", "에어리스" | 0/40 | 0/80 |
| "메리스" / "엘리스" | 5/8 / 2/8 | |
| false wakes in ordinary speech | 0 in 32 h | 0 in 2 h |
| processor, speech all the time | 1.3 to 2.1 % of a core (mean 1.6) | 2.1 to 2.2 % |
| processor, a quiet room | 0.13 % | not measured |
| size | no model; 3 sayings ≈ 40 KB in the store | 5.2 MB model + ONNX Runtime |

sherpa-onnx's misses come from synthetic voices and a rare word; on the same voices "hello world"
and "merry christmas" woke it. The repository keeps two of the voices (one per language) as 16 kHz
μ-law fixtures, 660 KB, for `crates/desk-sys/tests/wake.rs` and `crates/desk-core/tests/audio_wake.rs`.

### Consequences

* Good, because nothing is downloaded, licensed or signed in to, and the recogniser never hears what
  was said before her name.
* Good, because it hears her name in whatever language the person says it.
* Bad, because the person must say her name three times before it works, and it is tuned to that
  voice: another person in the room is unlikely to wake her.
* Bad, because one sound away is too close: "hey eric", "메리스" and "엘리스" wake it a third to
  half of the time in these measurements.
* Bad, because a fifth to a third of the sayings were missed on synthetic voices. Real voices, real
  rooms, the false wakes per hour of a day of a person's own audio and the processor on Apple silicon
  must be measured on a Mac before the threshold is final.
* Bad, because the screen lock and the release of Eris's shortcut come from the CEF shell
  (`ShellBridge.screen`, `hold: "up"`), which this change does not wire; until it does, the lock does
  not pause listening and the shortcut summons as before.

## More Information

Issue #1120 (ED-20, epic #1094). `crates/desk-sys/src/audio/wake*`,
`crates/desk-core/src/core_audio/wake.rs`, `packages/runtime/src/eris/{wake,wake-learn,hey,
hey-mount,push}.ts`. `docs/ko/desk-structure.md`'s section on Eris's ear should name the wake engine
when it is next edited.
