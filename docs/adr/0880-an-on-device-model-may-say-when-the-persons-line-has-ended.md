---
status: accepted
date: 2026-12-21
decision-makers: Team endue
---

# An on-device model may say when the person's line has ended

Changes ADR 0611 (the line ends by what was heard) and ADR 0800 (the desk reads a line while the
person says it). Proposed first, then accepted once the measurement below held.

## Context and Problem Statement

A spoken line ends after a pause that depends on how its words end (`endpoint.ts`, ADR 0611):
400 ms for a line that reads complete, 2 s for one that is plainly unfinished, 800 ms for anything
else. The word lists cannot be complete: in Korean, Japanese and Chinese most lines that are not
short commands wait the 800 ms, and in English, French and German a line reads complete unless its
last word is an open one, so a line the person has not finished is cut after 400 ms. The decision
model reads a line while it is said (ADR 0800) and ends a line it is sure of
after 250 ms, but it is a call to endue AI: it needs the network and a signed-in desk, and it
answers for at most four reads of a line.

ADR 0611 named a model that judges the end of a turn as the best option and set it aside because
each language needs one. A small model now covers all six desk languages. Should the desk use one,
and which?

## Decision Drivers

* All six desk languages, Korean among the most used.
* On the device: no audio leaves the computer for this (ADR 0730), and it works signed out.
* A licence that lets the desk download and run the weights in its own code.
* Small and fast on a laptop CPU: tens of megabytes at most, tens of milliseconds a check.
* Runs where the desk already runs models: Rust, through tract (`desk-speaker`, ADR 0613).
* Falls back to the word rules whenever it cannot answer.

## Considered Options

* Smart Turn v3 (Pipecat): an audio model of the end of a turn.
* LiveKit's turn detector: a text model of the end of an utterance.
* TEN Turn Detection: a text model on a 7B language model.
* Vogent-Turn-80M.
* Keep the word rules and the decision model's read (no change).

## Decision Outcome

Chosen: Smart Turn v3.2, the unquantised file, because on this desk's own code it matched the
vendor's accuracy in all six languages and took about 50 ms a check on a Mac (see Confirmation).

How it works:

* The model is one of Eris's installed models (`desk-voice`, `Kind::Turn`), pinned to its Hub
  commit (`pipecat-ai/smart-turn-v3` at `f766f81d3cfdf7737ac64aad813d91bbfd56bf93`), one file
  (`smart-turn-v3.2-gpu.onnx`, 32,411,198 bytes) and its SHA-256
  (`ab8dc64b88713f90b571c15b714bd1330e6c883cad8763dacf65c9376dc539be`), and never looked up
  again. It is not bundled: Settings › Eris voice › End of speech downloads it after the person's
  yes (since ADR 0882 the desk downloads it on its own unless the person said no). Turn off keeps
  the file and stops its use; Remove deletes it.
* `desk-turn` runs it on the CPU through tract and checks the file's SHA-256 against the pinned
  one again before it loads it: any other file is no model. It computes the model's own features,
  Whisper's 80-band log mel over the last 8 s of the line, as Hugging Face's
  `WhisperFeatureExtractor` does; they match that extractor's to 2e-4.
* The core answers `audio.turn.check` (`pcm`, the line as LINEAR16 at 16 kHz) with how likely the
  line is complete (`ended`, 0 to 1). It needs `audio:capture`, keeps nothing, and is `unsupported`
  without the model.
* The runtime's ear keeps the line's last 8 s in memory. Once the person has been quiet for 200 ms
  after a sound or a word, her line's end asks the core, one ask at a time, once per quiet stretch
  and at most six a line, and only while the model is in use: otherwise nothing is sent.
* Each language has two bounds of sure, picked on the test set so that at most 1% of unfinished
  lines read as complete (the person would be cut off) and at most 2% of complete lines read as
  unfinished (she would wait longer). Sure it is complete: the line ends after 250 ms of quiet.
  Sure it is not: the line waits the unfinished pause unless more comes. Anything else: the word
  rules' pause. The decision model's read (ADR 0800) still sets the pause when it is sure; where
  the two are sure and disagree, the word rules decide.
* No model, the setting off, an error, a late answer or a sound after the ask: the word rules
  alone, as before.
* The settings page names the licences, BSD 2-Clause (Copyright (c) 2024–2025, Daily) and MIT
  (Copyright (c) 2022 OpenAI, for the Whisper encoder), and shows both texts in full behind a
  disclosure; `crates/desk-turn/NOTICE` carries them too. Both licences allow commercial use; they
  ask only that the copyright line and the licence text go with a copy.

### Consequences

* Good, because on the test set most complete lines in Korean (94%), Japanese (90%), French (81%)
  and German (77%) end 250 ms after the person's last sound instead of 400 or 800 ms.
* Good, because the model hears how the line was said (a falling or a held tone), which the words
  alone do not show: most unfinished lines (77% to 97%) wait the long pause instead of being cut
  at 400 or 800 ms.
* Bad, because about 2% of complete lines wait the long pause, and about 1% of unfinished ones end
  after 250 ms where the word rules would have waited 400 or 800 ms.
* Good, because it works signed out and nothing leaves the computer.
* Bad, because the desk downloads another 32 MB model. The 8 MB quantised file runs wrong in tract:
  its answers on the test set were right only half the time.
* Bad, because the model is surer of some languages than others: it is sure a complete line is
  complete for 59% of English lines and 31% of Chinese ones; the rest keep the word rules.
* Bad, because the bounds were picked on the same test set they were measured on, which is partly
  synthetic speech; a person's own lines may differ. The bounds are one table in `turn-sight.ts`.
* Bad, because the model "is not designed to run on very short audio segments", which spoken
  commands often are; there the word rules still answer when it is not sure.

### Confirmation

Measured on 2026-12-21 on an Apple silicon Mac, with the person's OK to download the files from
Pipecat's repositories on Hugging Face only:

* The test set `pipecat-ai/smart-turn-data-v3.2-test` at `dfc179241fee65b0efe81ca37786f41ce26f38ec`
  (CC BY 4.0): every line of five desk languages and 1,400 of the 7,820 English lines, taken
  evenly, 6,626 in all. It was kept outside the repository and deleted after.
* Accuracy at 0.5 through `desk-turn` (`cargo run -p desk-turn --release --example measure`)
  against the model card's figures for the unquantised v3.2 file:

  | Language | Lines | Here | Model card |
  | --- | --- | --- | --- |
  | Korean | 889 | 97.64% | 97.64% |
  | Japanese | 834 | 97.12% | 97.12% |
  | German | 1,322 | 96.60% | 96.60% |
  | French | 1,252 | 94.73% | 94.73% |
  | English | 1,400 | 94.50% | 94.71% (all 7,820) |
  | Chinese | 929 | 90.53% | 90.53% |

* The quantised file through tract: 50.26% over the same lines, though the features fed to it were
  the reference's. onnxruntime runs it right, so the desk takes the unquantised file.
* One check, features included: 48 ms median and 53 ms at the 95th percentile, model load 32 to 73
  ms once.
* The bounds and what they decide on the test set:

  | Language | Complete from | Complete lines caught | Unfinished lines read complete | Unfinished up to | Unfinished lines caught | Complete lines read unfinished |
  | --- | --- | --- | --- | --- | --- | --- |
  | Korean | 0.964 | 94.4% | 0.90% | 0.252 | 96.6% | 1.81% |
  | Japanese | 0.976 | 89.5% | 0.97% | 0.101 | 94.4% | 1.90% |
  | Chinese | 0.985 | 31.1% | 0.88% | 0.037 | 77.0% | 1.90% |
  | English | 0.987 | 59.2% | 0.98% | 0.090 | 88.8% | 1.90% |
  | French | 0.977 | 81.4% | 0.98% | 0.114 | 90.7% | 1.88% |
  | German | 0.985 | 77.2% | 0.90% | 0.357 | 95.3% | 1.97% |

* Not done as proposed: the test set has no transcripts, so the word rules could not be run on the
  same lines; and no recorded desk lines were replayed, because the person's own voice is checked
  by hand. Instead a local replay ran each test line's real answer through the runtime's own
  `LineWatch` and `TurnSight`, frame by frame, the model answering 50 ms after it is asked, under
  words the word rules read as unsure in Korean, Japanese and Chinese and as complete in the other
  three (Korean and English were also run under complete words, with the same result). The wait
  from the last sound to the line's end, before and after:

  | Language | Before | Complete lines after (mean) | Ended at 260 ms | Unfinished lines waiting 2 s |
  | --- | --- | --- | --- | --- |
  | Korean | 820 ms | 313 ms | 94.4% | 96.6% |
  | Japanese | 820 ms | 342 ms | 89.5% | 94.4% |
  | Chinese | 820 ms | 669 ms | 31.1% | 77.0% |
  | English | 420 ms | 356 ms | 59.2% | 88.8% |
  | French | 420 ms | 320 ms | 81.4% | 90.7% |
  | German | 420 ms | 328 ms | 77.2% | 95.3% |

  Before, every line ended at the word rules' pause, finished or not.

All six languages passed: accuracy matched the card, and every bound keeps its share of wrong
answers within 1% and 2%. `crates/desk-turn/tests/features.rs` holds the features to the
reference, and `docs/qa/TESTING.md` lists the rest.

## Pros and Cons of the Options

### Smart Turn v3

Audio in (16 kHz mono, up to 8 s, run once a voice-activity detector hears quiet), the likelihood
that the turn is complete out. A Whisper Tiny encoder with a linear head, about 8M parameters; 8 MB
as int8 ONNX for the CPU, 32 MB unquantised. 23 languages, the six desk languages among them.
The code and the weights are BSD-2-Clause ("Copyright (c) 2024–2025, Daily"): the weights' licence
is stated in the model card's metadata, and the model's repository has no LICENSE file of its own.
The Whisper encoder it starts from is MIT ("Copyright (c) 2022 OpenAI"). The training data is
CC BY 4.0, not BSD; the desk neither ships nor trains on it.

* Good, because it covers all six languages and is small enough to run on every check.
* Good, because the licence and the open training data allow the desk to vet, download and run it.
* Good, because the vendor's test set gives per-language accuracy, which this desk reproduced.
* Good, because one check takes about 50 ms on a Mac, preprocessing included.
* Neutral, because it needs a voice-activity signal, which the desk's capture gate gives.
* Bad, because tract runs only the unquantised file right, four times the size.

### LiveKit's turn detector

Text in (the transcript so far), the likelihood that the utterance has ended out. 14 languages,
the six desk languages among them; about 400 MB of memory and about 25 ms a check.

* Good, because it reads the words, which the desk already has from its recogniser.
* Bad, because the weights are under the LiveKit Model License, whose published text allows them
  only with the LiveKit Agents framework. The desk cannot run them on their own.
* Bad, because it needs about 400 MB of memory, against Smart Turn's 32 MB file.

### TEN Turn Detection

Text in, on Qwen2.5-7B: about 8B parameters, English and Chinese only.

* Bad, because it is far too large for a check on every pause and misses four desk languages.

### Vogent-Turn-80M

* Bad, because its weights are gated behind sharing contact details, so they could not be read or
  vetted for this decision.

### Keep the word rules and the decision model's read

* Good, because nothing new is downloaded or run.
* Bad, because lines the word lists cannot tell about keep waiting 800 ms, and signed out nothing
  shortens them.

## More Information

The plan's twelfth step (speed 8 and accuracy 5 of the Eris voice plan). `crates/desk-turn` runs
the model, `crates/desk-voice` installs it, `crates/desk-core/src/core_audio/turn.rs` answers
`audio.turn.check`, and `packages/runtime/src/eris/turn-sight.ts` and `line-end-model.ts` hear the
line's end with it; `endpoint.ts` and `foresee.ts` hold the other readings.

Sources: the Smart Turn model card (`pipecat-ai/smart-turn-v3` on Hugging Face) and repository
(`pipecat-ai/smart-turn` on GitHub) for the model, its licence, its features and its accuracy;
LiveKit's `livekit-plugins-turn-detector` package and the LiveKit Model License text; the TEN Turn
Detection repository.
