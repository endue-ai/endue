---
status: accepted
date: 2026-11-30
decision-makers: Team endue
---

Status: amended by ADR 0457: nothing is downloaded before the person says yes, at the first reply Eris says
aloud.

# Eris speaks with a version the person chose

## Context and Problem Statement

Eris already transcribes microphone input on the device (ADR 0406). Her system voice depends on
the platform. The first greeting has to work offline, even before a large local model is available.

## Considered Options

* Run speech synthesis on an external service.
* Package the full model with every desktop installation.
* Package a native inference helper and first-run recordings, and cache verified weights separately.

## Decision Outcome

Use Qwen3-TTS-12Hz-0.6B-CustomVoice and its Sohee preset (Aiden since ADR 0446). The Mac downloads the shared multilingual
weights in the background at 16 GiB and above. Apple Silicon and the same memory threshold govern
the automatic offer. Settings also permits an explicit choice on smaller Macs and in source builds
for Intel Macs. Official macOS releases target Apple Silicon (ADR 0402).
The person's answer belongs to the model version. The separate “never ask” preference belongs to
the device. Acquiring weights grants no permission to use them.

The signed desktop package carries the inference helper. The shell selects the voice for each reply,
can stop it mid-turn and uses macOS speech while weights are unavailable. Onboarding plays the
recorded script from the app bundle, including neutral spoken variants for personalized captions.
On macOS a first-run page blocked by browser autoplay can ask the desk to play a named WAV from
that same bundle. This works before the first click. A skip cancels both pending and audible lines.

### Consequences

The first run needs no network. Live local synthesis costs about 2.5 GB of disk space.
After an upgrade, the cache retires the previous verified weights. The new release needs fresh
consent. A device that suppresses questions keeps using system speech until the person opts in.

## More Information

[Runtime contract](../../specs/runtime/v0/eris-voice.md) · [Qwen model](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-0.6B-CustomVoice) · [Native inference](https://github.com/gabriele-mastrapasqua/qwen3-tts)
