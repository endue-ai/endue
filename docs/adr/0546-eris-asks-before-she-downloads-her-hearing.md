---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris asks once before she downloads her hearing, and the release builds eris-hearing

Continues ADR 0492 (whisper.cpp hears on Windows and Linux) and ADR 0457 (she asks before she
downloads her voice), and closes 0492's first "Bad" consequence.

## Context and Problem Statement

Off macOS the desk's recogniser is whisper.cpp's `whisper-cli`, `eris-hearing`, beside the desk's
executable, over Whisper small (q5_1, 190 MB) in the data folder (ADR 0492). desk-voice's
`Voice::hearing` had the consent and the download, but nothing asked, nothing showed the model, and
the release built no helper: Windows and Linux heard no words. When is the person asked, what do
they answer, where do they change their mind, and how does the helper reach their computer?

## Decision Drivers

* Nothing large is downloaded without a yes (ADR 0457); no audio leaves the computer (ADR 0406)
* Asked once, when it is wanted; a no stays a no
* One file beside the executable that needs nothing else, from a pinned, verified source
* No new command a frame could call: only the desk's own page downloads or removes a model

## Considered Options

* Ask at the first start, or in the first-run app
* Ask the first time she would hear (a click to talk or hands-free), before the microphone
* whisper.cpp's prebuilt binaries, or a build of the pinned release in the packaging step

## Decision Outcome

Chosen: ask the first time she would hear, and build the pinned release, because the person then
knows what the question is about, and whisper.cpp publishes no Linux binaries while its Windows
zips need four DLLs beside them.

* **The question.** Off macOS, when a spoken turn or hands-free opens the ear and the shell says
  `ask` (the helper is here and this model version was not answered), a dialog in the desk's
  language says what is downloaded (Whisper small), its size, its source (Hugging Face), that it
  runs on the computer and the audio stays there, and that Settings removes it. **Download** is the
  yes: the dialog shows how much has come, and closes when the model is here, and she listens;
  **Hide** leaves the download running. **Don't download** is kept for this version: only Settings
  downloads it later. Closing the dialog saves nothing and asks again in the next run.
* **Signed in or not.** The question is the same: off macOS the core's recogniser needs the local
  model for the words so far and as the fallback, whatever endue AI hears (ADR 0515).
* **Settings › General** shows the model (not downloaded, downloading with how much has come,
  ready, failed) with Download, Stop download, Retry download and Remove. Remove takes the yes
  back and deletes the model and any partial download (`Voice::remove`).
* **The shell's commands** ride on the main page's private `eris_voice` command with
  `model: "hearing"` (status, choose, later, retry, remove), answered on every OS; the allow-list
  does not change. desk-voice is a dependency of the shell on every OS.
* **eris-hearing.** `scripts/eris-hearing/build.mjs` fetches whisper.cpp `v1.9.6` with git and
  refuses any commit but `96ec4d9823e9d0211944172da35f9f29134af990` (git checks every object's hash
  as it comes; no archive's SHA-256 could be taken where this was written). CMake builds
  `whisper-cli` static, without OpenMP, SDL2 or curl, with `GGML_NATIVE=OFF` (AVX2, FMA and F16C:
  x86-64 processors from 2013 on), and with the static Visual C++ runtime on Windows. cef-package
  puts it beside the executable as `eris-hearing.exe` or `eris-hearing` (in `/usr/lib/endue-desk`
  on Linux), signs it with the other PE files, and writes `licenses/eris-hearing.txt`: whisper.cpp's
  and ggml's MIT licence and those of miniaudio and stb_vorbis, which `whisper-cli` compiles in.
  The release builds Windows x64 and Linux x64 only, so there is no arm64 helper.

### Consequences

* Good, because a Windows or Linux desk hears words after one yes, and downloads nothing before.
* Good, because the helper is one file with no DLL or shared library of its own to ship.
* Bad, because the first spoken turn waits for the question, and after a yes for the download.
* Bad, because a processor without AVX2 cannot run the helper; a build with ggml's CPU variants
  would need its shared libraries beside it.
* Bad, because each release builds whisper.cpp again, about a minute on a Linux runner.
* Neutral: `ShellBridge`, `DeskContext` and the runtime's options carry the hearing host beside
  the voice host.

## More Information

#1181; `crates/desk-voice` (`Voice::remove`), `desktop/desk/shell/src/hearing_model.rs`,
`desktop/desk/src/eris-hearing.ts`, `packages/runtime/src/eris/hearing-model.ts`,
`packages/runtime/src/settings-ui/eris-hearing-row.ts`, `scripts/eris-hearing/build.mjs`,
`scripts/cef-package/config.mjs`; by hand: `docs/qa/voice-windows-linux.md`.
