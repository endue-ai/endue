---
status: accepted
date: 2026-11-16
decision-makers: Team endue
---

# The microphone's audio crosses the bridge, and the chrome shows and stops every capture

## Context and Problem Statement

`specs/bridge/v0` declared `audio.capture.start` and `audio.capture.stop`, and its README said that
"audio itself never leaves the core through the bridge in v0": a capture was only for the wake word
(`audio.wake`). The core answered both with `unsupported`, and `desk-sys` had a cpal input that
nothing used. Eris's ear (`packages/runtime/src/eris/ear.ts`) listens with Web Audio and Web Speech,
which may not hear inside CEF. Issue #311 asks for capture that an app and Eris can use, a chrome
that shows while anything captures and lets the person stop it, and tests on a fake device.

## Decision Drivers

* An app, and Eris without Web Speech, need the audio itself, not only a wake word
* The person sees every capture, whoever started it, and can stop it from the chrome
* A capture ends with whatever let it run: its app, its grant, its surfaces
* No test opens a real microphone

## Considered Options

* Frames over the bridge: `audio.frame` (20 ms of base64 LINEAR16 and its level) to the caller,
  `audio.ended` with a reason, `audio.capturing` to the runtime
* A level-only event, with the samples behind a separate opt-in
* Keep audio in the core and give the runtime only a level through `ShellBridge.audio.levels`

## Decision Outcome

Chosen option: "frames over the bridge", accepted by the person on #311 on 2026-11-15, because it is
what `desk-sys` already produces and what a recogniser needs, at 50 small events a second.

* **audio.frame** goes only to the capture's caller: `captureId`, `atMs`, `sampleRate`, `pcm` (mono
  signed 16-bit little-endian, base64), `rmsDb`, `peakDb`.
* **audio.ended** comes once, last: `stopped`, `stopped_by_person` (the runtime stopped another
  caller's capture), `app_stopped`, `surface_closed` (the caller's last open surface closed),
  `revoked`, or `device` with the error's message.
* **audio.capturing** goes only to the runtime: every capture in force and its caller, on each change.
  The runtime may stop any capture; another caller's id is `not_found` to everyone else.
* **Asking.** A caller without a grant is asked once through the existing prompt (`check_or_ask`, as
  perm.request asks), then the OS (`request_access`) if it was never asked; `NSMicrophoneUsageDescription`
  is in the macOS Info.plist, and says that the desk and the apps you allow can hear the
  microphone, with no promise of where the sound goes (#378). desk-boot injects
  `desk_sys::audio::os()`; tests inject `FakeInput`.
* **The chrome.** The rail's Listen button (composition D, #291) is on with a dot while anything
  captures, names who listens, and stops every capture when pressed. The account bar, which stays
  when the rail is hidden or another app holds `role:rail`, shows it on the avatar too, and its
  menu's first row stops every capture. The shell bridge hands a late listener the list in force.
* **What ends a capture.** A stop needs only ownership, as net.close (a `once` grant the start spent
  must not keep an app from stopping its own capture). The runtime stops an app's captures when
  one of its windows closes, or its frame loads again, is unloaded or is stopped (`app-mic.ts`,
  called from `frames/install.ts`), and when the shell loads a stalled app page again by itself,
  which it tells the desk's page first (`desk://frame-reloaded`, `web_host/revive.rs`, #378); the core
  ends a socket caller's (`cli`, `agent:<id>`) when its last connection closes (`Core::caller_left`).
  A caller holds at most four captures; a fifth is `forbidden`. desk-mcp opens one connection per call, so an agent's
  capture ends as soon as the call that started it returns: it fails safe, and an agent cannot keep
  the microphone open between calls.
* **The socket.** desk-ipc sends `audio.frame` and `audio.ended` only to a connection whose caller
  they name, and `audio.capturing` to none, whoever else is connected. Delivery goes by caller name, so every
  `cli` connection hears a capture another `cli` connection started (it needs `audio:capture`
  granted to `cli`); #347 folds that in. Every other event still
  reaches every connection; giving each event only to whom it names is #347.
* **Eris.** Without `SpeechRecognition` her ear captures through the bridge and draws the level from
  each frame's spectrum. `specs/brain` has no speech-to-text, so she hears no words that way yet.
* **Wake word.** `wakeWord: true` answers `unsupported` until the core has a wake-word engine.

### Consequences

* Good, because an app can capture with one permission, and the person always sees and can stop it.
* Good, because the core's tests run the cpal pipeline on a fake input, never a microphone.
* Bad, because 20 ms frames cost about 50 events a second for each capture on the bridge.
* Bad, because without Web Speech the ear shows the level but hears no words: transcription and the
  wake word are follow-ups.
* Bad, because every end of an app's page the runtime sees (a window closed, a reload by the
  runtime or by the shell, a frame unloaded out of sight or stopped, a crash) reports
  `stopped_by_person`, as the runtime stops the capture: `surface_closed` comes only when an app
  closes its own last surface with `ui.surface.close` (#378).
* Bad, because Windows and Linux capture is tested only through the fake: cpal serves them, but no
  real device there was tried for this change.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code. The microphone's audio crosses the bridge
as `audio.frame`, with `audio.capturing` and `audio.ended`, and `packages/runtime/src/app-mic.ts` shows
and stops each capture.

## More Information

Core: `crates/desk-core/src/core_audio.rs`, `crates/desk-core/tests/audio.rs`. Spec:
`specs/bridge/v0/audio.schema.json` and its vectors. Runtime: `packages/runtime/src/eris/ear-capture.ts`,
`packages/runtime/src/shell/mic.ts`, `desktop/desk/src/shell-bridge.ts`. The input itself:
`crates/desk-sys/src/audio.rs`. Follow-ups: speech-to-text without Web Speech, and the wake word.
