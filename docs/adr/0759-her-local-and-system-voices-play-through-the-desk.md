---
status: accepted
date: 2026-12-14
decision-makers: Team endue
---

# Her local and system voices play through the desk, so she can be cut in on there too

## Context and Problem Statement

ADR 0610 lets the person cut in over Eris only while her voice plays through the desk (`audio.play`):
the core then knows what the speaker plays and can take it out of the microphone. Only endue AI's
clips did. The local voice (the Qwen helper, `scripts/eris-voice/speaker.m`) played through its own
AVAudioEngine, and the system voice (`say`) through macOS, so with endue AI's voice off, signed out
or in a language endue AI does not speak, nothing listened while she spoke. On a Mac that read as
"she cannot be interrupted".

## Decision Drivers

* Whichever voice she speaks in, the person can cut in over her as ADR 0610 and ADR 0757 describe
* Her first sound comes no later than before: the local voice still speaks as it makes the line
* One output for her voice, so the canceller always knows what the speaker plays
* No contract change: `audio.play`, `audio.hush` and `audio.played` stay as they are

## Considered Options

* Keep them outside the core, and leave her ear closed while they speak (ADR 0601)
* Take the Mac's own voice processing (VoiceProcessingIO) for them, as for any app's sound
* Send their samples to the page, which plays them through `audio.play` like endue AI's clips

## Decision Outcome

Chosen option: "send their samples to the page", because it reuses the whole path ADR 0610 built and
measured; VoiceProcessingIO cancels only its own output and ducks every other sound (ADR 0610).

* The local helper started with `--pipe` plays nothing: it prints each piece it makes as
  `pcm <base64 of mono 16-bit samples at 24 kHz>`. The Mac's system voice renders the line to a WAV
  file (`say -o`, 16-bit at 24 kHz), which is read and sent in pieces of a second once it is written.
  The system voices of Linux and Windows still play on the device, outside the core.
* `desk_voice::Player::start_piped` asks for a line that way, `with_pcm` says where its pieces go.
  The shell (`eris_voice`, `pipe: true`) emits them to the main page as `eris://voice-pcm`, and the
  page's native voice, given the desk's output, plays them as one line there (`pipedLine`): the first
  piece carries the line's text, an empty last piece ends it once the shell has sent them all.
* The host says its lines can be cut in on (`ErisVoiceHost.cuts`); the reply voice, the line queue
  and endue AI's fallback to the desk's voice then pass a cut on, so the spoken turn's barge-in
  (`barge.ts`) listens over these voices as over endue AI's.
* A voice that streams its pieces can send one after a hush or a cut, so the speaker lets go of a
  piece of a line that already ended (the last sixteen are kept) instead of starting it again.
* A warm local helper is started with `--pipe` when the page has the desk's output, so the first
  line does not wait for the helper to load again.

### Consequences

* Good, because with endue AI's voice off, or signed out, "잠깐" or the person's own words stop her.
* Good, because every line of hers, endue AI's or the desk's own, reaches the canceller as the far
  end, so the echo ear has learned the room whichever voice spoke first.
* Bad, because a system-voice line on the Mac starts once `say` has rendered all of it, not as it
  begins: a long sentence starts later than before.
* Bad, because pieces of the local voice that come slower than the speaker plays leave short gaps,
  as they would have on AVAudioEngine.
* Bad, because Linux and Windows system voices still cannot be cut in on.
* Neutral: Settings' voice sample and her other lines (briefings, promises) play through the desk too,
  so every line of hers takes the same path.

## More Information

Issue #1484. Amends ADR 0610 (which of her voices play through the desk) and ADR 0493 (how the
system voice speaks on the Mac). Builds on ADR 0457 (the local voice), ADR 0754 (its idle end) and
ADR 0757 (the person's own words cut her). Real rooms and voices: `docs/qa/eris-cut-in.md`.
