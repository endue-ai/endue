---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris hears with whisper.cpp on Windows and Linux, and speaks with the system's voice

Continues ADR 0406 (speech becomes words on the device), ADR 0457 (she asks before she downloads her
voice) and ADR 0465 (the computer itself is one system in desk-sys).

## Context and Problem Statement

On macOS a spoken line becomes words through the Speech framework, on the device. Windows and Linux had
no recogniser (`desk_sys::speech::os()` answered none), her voice was macOS's `say`, and `system.*`
answered `unsupported` (#1126, ED-26). What hears on those systems, without audio leaving the
computer, and how does a spoken "turn it down" work there?

## Decision Drivers

* No audio leaves the computer, ever (ADR 0406)
* Nothing large is downloaded without a yes (ADR 0457)
* A permissive licence, a download a laptop takes, and few word errors in Korean and English
* One model for the desk's six languages, not one per language
* No C++ in the Rust build, so Windows code is type-checked from any machine

## Considered Options

* Windows's own recogniser (Windows.Media.SpeechRecognition)
* Vosk (Apache-2.0), a Kaldi model per language
* sherpa-onnx (Apache-2.0), streaming zipformer models per language
* whisper.cpp (MIT) with OpenAI's multilingual Whisper models (MIT), linked through whisper-rs
* whisper.cpp's own `whisper-cli` as a helper process

## Decision Outcome

Chosen: whisper.cpp's `whisper-cli` as a helper, `eris-hearing`, over the multilingual `small` model
quantized to q5_1, because it is the only candidate with one permissive model for all six languages
and published Korean figures within reach of the Mac's.

| | Licence | Download | English WER | Korean WER |
| --- | --- | --- | --- | --- |
| Whisper base (q5_1) | MIT | 60 MB | 5.0 LibriSpeech clean, 10.1 Fleurs | 27.8 Fleurs |
| **Whisper small (q5_1)** | MIT | **190 MB** | **3.4 LibriSpeech clean, 6.6 Fleurs** | **19.6 Fleurs** |
| Whisper medium (q5_0) | MIT | 539 MB | 2.9, 5.4 | 16.4 |
| Vosk small en / ko | Apache-2.0 | 40 MB + 82 MB | 9.85 LibriSpeech clean | 28.1 Zeroth test |

Whisper's figures are the paper's greedy decoding of the unquantized models (Radford et al., *Robust
Speech Recognition via Large-Scale Weak Supervision*, 2022: Table 8 for English, Table 13 for Fleurs
Korean); Vosk's are its model list (alphacephei.com/vosk/models). sherpa-onnx's Korean model has a
CER on KsponSpeech only, so it cannot be set beside these, and its Rust crate downloads prebuilt
libraries while it builds. Sizes are the files at
`huggingface.co/ggerganov/whisper.cpp` (commit `f281eb45af861ab5e5297d23694b7d46e090c02c`).
**Our own word errors are not measured yet**: no audio could be recorded where this was written.
`crates/desk-sys/tests/speech_local.rs` (`recorded_audio_is_heard_within_its_word_error_budget`,
ignored) measures them from recorded Korean and English lines on a Windows or Linux runner, with a
budget of 10% for English and 25% for Korean; `docs/qa/voice-windows-linux.md` says how. If small
misses it, medium is the next step, at 539 MB.

* **Windows's own recogniser is not used.** Its free dictation needs Windows's online speech
  recognition, which sends the audio to Microsoft; offline it recognises only fixed phrases, and there
  is no flag, like macOS's `requiresOnDeviceRecognition`, that makes it fail rather than go online.
* **Hearing.** `desk_sys::speech::os()` is `local::Local` off macOS: the helper beside the desk's
  executable, the model in the desk's data folder under `eris-hearing`. It supports no language until
  the person said yes to the model's version and the download came whole and verified, read at every
  start. A recognition keeps the capture's frames in memory (two minutes at most); every 2 s of
  audio the helper reads the last 30 s again for the words so far, and at the end the whole line for
  the final words, waiting up to 6 s (`local::FINAL_WAIT`, the OS recogniser's 1.5 s is too short
  for a model on a laptop's processor). The audio goes to the helper as a WAV on its stdin, nothing
  is written to disk, and a cancelled recognition ends its helper.
* **The download.** desk-voice's `Voice::hearing` is the voice's consent and download (ADR 0457) for
  a second manifest: the same host, Hugging Face, at a fixed revision, with each file's size and
  SHA-256, through the same curl (System32's on Windows). The question is asked only off macOS.
* **Speaking.** The local voice needs Apple silicon (its helper is MLX), so Windows and Linux speak
  with the system's voice: System.Speech (SAPI) through Windows PowerShell with a voice of the
  language when one is installed, and `espeak-ng`, else speech-dispatcher's `spd-say`, on Linux. The
  text is on the program's stdin and the language beside a fixed script, never in it.
* **`system.*`.** Windows: Core Audio's `IAudioEndpointVolume`, the Personalize key with the
  `ImmersiveColorSet` broadcast, `GetSystemPowerStatus`, `LockWorkStation`, `SetSuspendState`, the
  monitor's power message, and `shutdown.exe` by its full path for restart, shut down and log out.
  Linux: `wpctl` else `pactl`, `gsettings` (`color-scheme`), sysfs for the power, `loginctl
  lock-session`, `systemctl suspend|reboot|poweroff`, `xset`, `gnome-screenshot`, `spectacle` or
  `grim`, and GNOME's or Xfce's log-out tool, each by its full path under `/usr/bin` or `/bin`. What a
  computer has no way to do (a screenshot on Windows, a tool that is not installed) is `unsupported`
  in words that say where the person can do it.
* **Hands-free** acts wherever computer use does: `desk_handsfree::computer_use` asks desk-computer
  at runtime, and a command it cannot run there goes to Eris instead of failing without a word.

### Consequences

* Good, because a spoken line on Windows and Linux becomes words on the computer, in six languages.
* Good, because no C++ is linked into the desk: a crash of the model ends a helper, not the desk.
* Bad, because there is no question or Settings row for the hearing model yet (desk-shell and the
  runtime), and the release does not build or ship `eris-hearing` yet: until both land, Windows and
  Linux still hear no words, and nothing is downloaded. ADR 0546 adds both.
* Bad, because the words so far come every 2 s, not word by word, and each read costs processor time.
* Bad, because `capture.stop` may wait up to 6 s there for the final words.
* Bad, because a language without an installed SAPI voice is read by Windows's default voice, and
  `espeak-ng` sounds robotic.
* Neutral: brightness and Do Not Disturb stay outside `system.*`, as ADR 0465 left them.

### Confirmation

`crates/desk-sys/tests/{speech_local,system_linux,system_windows}.rs`, `crates/desk-voice/tests/hearing.rs`,
`crates/desk-voice/src/os_voice.rs`'s tests and `crates/desk-handsfree/tests/platform.rs` on every
platform; the calls into Windows (`crates/desk-sys/src/system/windows_os.rs`) are type-checked for
`x86_64-pc-windows-msvc` and run by hand from `docs/qa/voice-windows-linux.md`.
