---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Live subtitles hear one app through a Core Audio tap and translate through the desk's brain

## Context and Problem Statement

During a call or a video in another language, Eris shows subtitles in the desk's language on her
island at the top of the display, for the person only (#1735). That needs three things the desk lacked: the sound of
one app, not the microphone; recognition that runs for an hour, line by line; and a translation
fast enough to read along. The spike was a design study over the code, Apple's documentation and
the bindings the desk already builds on (objc2); its numbers are estimates until measured.

## Decision Drivers

* The app's sound has its own ask; the person's microphone stays theirs (#1735).
* The subtitles hide while the screen is shared, which the desk reads from the window server
  (`CGSIsScreenWatcherPresent`, ADR 0630).
* No audio leaves the Mac; recognition stays on the device (ADR 0406).
* Apple's APIs are called from Rust through objc2; the desk has no Swift build.

## Considered Options

* Sound: ScreenCaptureKit (`SCStream` with `capturesAudio`, one app in its filter, macOS 13).
* Sound: a Core Audio process tap (`CATapDescription` of one process, `AudioHardwareCreateProcessTap`
  and a private aggregate device, macOS 14.2).
* Translation: Apple's Translation framework on the device (macOS 15), through a Swift helper.
* Translation: the desk's brain through `brain.ask`, the recognised text only.

## Decision Outcome

Chosen: a Core Audio process tap for the sound, Speech's on-device recogniser restarted per line,
and the desk's brain for the translation, because:

* An `SCStream` of the desk's own is a screen watcher: the attention sensor would read it as the
  screen being shared and hide the very subtitles it feeds, the menu bar would say the screen is
  recorded, and the grant asked is Screen Recording. A tap asks for System Audio Recording only
  (`NSAudioCaptureUsageDescription`), shows no screen indicator and runs no video pipeline.
* Speech's recogniser already runs on the device with buffer requests (`speech/macos.rs`). A capture
  with `transcribe.lines` starts it again after 0.7 s of audio with no new words, or after 8 s, so a
  recognition never grows for an hour, and each line comes with punctuation (`addsPunctuation`),
  which marks questions.
* The Translation framework's sessions are Swift only (`TranslationSession`, no Objective-C face);
  a Swift helper would add a toolchain, a bundle and its signing for one feature. The brain is
  already the desk's: endue AI, or the person's own and local with `brain.local-only`.

### Delay per line (estimated, owed a measurement)

| Step | Estimate |
| --- | ---: |
| Tap to frame (20 ms frames, one 10 ms IO cycle) | 30 ms |
| Recogniser's words so far after a word is said | 300–600 ms |
| Line ends: no new words for | 700 ms |
| Brain's tool call for one or a few lines | 500–1500 ms |

The original words show as they are heard, within about half a second, set apart until their
translation replaces them, which comes 1.2–2.2 s after the speaker pauses. Where the others speak
the desk's language nothing is translated and the line shows at once.

### Cost per minute (estimated, owed a measurement)

Speech runs at about 130–160 words a minute, some 200 tokens, in 10 to 20 lines. With one request
in flight and the lines that wait sent together, a minute takes at most about 15 requests of about
270 tokens in (instructions, two lines before, the line) and 25 out: about 4,000 tokens in and 400
out a minute, the summary at the end once more the whole text. The price is the brain's per token;
a local brain costs nothing but its time. Neither number is measured yet: a run against recorded
calls, counting the tokens and the time from a line's end to its translation shown, is owed before
the pause (0.7 s), the longest line (8 s) or the batch (4 lines) change.

### How the rest holds

* The desk asks once before it first hears an app (`desk.eris.subtitles.allowed`); macOS asks its
  own at the first tap. The person's microphone is not captured unless they turn
  `desk.eris.subtitles.mine` on, and the microphone chrome leaves an app's sound out.
* The subtitles are lines on her island over other apps (ADR 0604, ADR 0832, ADR 0846), hung from
  the top of the display; they hide whenever the screen is shared, whatever `while-sharing` lets her HUD do, and
  what was said meanwhile does not show afterwards.
* While they run her answers are aloud only into headphones; elsewhere they stay text (ADR 0788).
* At the end the transcript makes one brain.ask for her summary card (ADR 0637), decisions and
  to-dos, and her question whether the to-dos go to Reminders (ADR 0481, one save after a yes).

### Consequences

* Good, because the subtitles do not hide themselves, and the person grants sound, not the screen.
* Good, because no audio leaves the Mac and no frame of the app's sound reaches a page: a capture of
  an app's sound sends its words only, never `audio.frame`, and it is the runtime's alone.
* Bad, because taps need macOS 14.2; on 13.0 to 14.1 subtitles are `unsupported`.
* Bad, because macOS gives no way to read the tap's grant: a refusal delivers silence, so the desk
  can only say that nothing was heard and where the setting is.
* Bad, because the recognised words of other people go to the brain to be translated: the person's
  brain, but off the Mac unless it is local. They are not kept there by the desk, and the original
  words are kept on this Mac only when the person turns `desk.eris.subtitles.keep` on.
* Bad, because the recogniser cannot tell the language spoken: the person names it
  (`desk.eris.subtitles.from`).

## More Information

Issue #1735. Reading the room: ADR 0630, ADR 0632. On-device recognition: ADR 0406, ADR 0493. Her
HUD over other apps: ADR 0604. Her answer card: ADR 0637. Reminders: ADR 0481, ADR 0650.
