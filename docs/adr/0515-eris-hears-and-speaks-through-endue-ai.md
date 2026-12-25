---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Signed in, Eris hears and speaks through endue AI

Amends ADR 0406 (speech becomes words on the device) and ADR 0422 (Eris speaks on device).

## Context and Problem Statement

ADR 0406 kept every spoken word on the computer: the OS recogniser turns a turn into words, and
ADR 0422 has a local model or the OS voice read her replies. Both work offline, but the OS
recogniser mishears names and mixed Korean and English, and the local voice is a 2.5 GB download
that not every Mac runs well. endue AI already serves the web's voice: a dictation endpoint
(`gpt-transcribe`) and a per-sentence speech endpoint in the agent's own voice. A person signed in
to endue pays for it already. Where should a signed-in desk hear and speak, and what stays local?

## Decision Drivers

* Quick to hear, quick and clear to answer: under a second from the end of a turn to her first
  sound is the goal
* One voice for Eris wherever she speaks: the desk, the web and a call
* The endue ID token never reaches a page (ADR 0122)
* Signed out or offline, she still hears and speaks, as before
* The person knows when their voice leaves the computer, and can keep it local

## Considered Options

* Keep everything on the device (ADR 0406, 0422 as they are)
* Call a speech provider from the page with a key of the desk's own
* Ask endue AI from the core with the person's token, and fall back to the device on any miss

## Decision Outcome

Chosen option: "ask endue AI from the core", because it reaches the voice the person already has on
endue AI without a key on the computer, and every miss leaves the desk where ADR 0406 left it.

* The core asks `POST /api/v1/ai/voice-listen/dictations` (surface `desk`) and
  `POST /api/v1/ai/voice-listen/speech` (Eris's agent from `GET /api/v1/ai/secretary`, found at most
  once a minute) with the account's token: `Core::endue_dictate` and `Core::endue_speech`. A miss is
  typed: `signed_out`, `closed` (voice not open for the person, or no Eris), `unsupported` (a
  language other than Korean or English, a turn under 0.3 s or over 18 s, a sentence over 1,000
  characters) or `failed`. (Since then: every desk language is asked for and a turn or sentence
  outside endue AI's limits is `invalid`, ADR 0874; her agent is kept 10 minutes and found as a
  spoken turn begins, through the shell's `warm`, so her first sentence does not wait for it. endue
  AI is given each sentence as it is read aloud, `speech-text.ts`, while her soul text keeps it as
  written.)
* The main page reaches them through the shell's private command `eris_cloud_voice`; the shell
  answers on a thread of its own and sends `eris://cloud-voice` with the call's id, so no other
  command waits on the network. No app frame can call it, and no spec changes.
* Hearing: while she listens, the turn's frames are kept as 16 kHz mono. When she stops, they go as
  one WAV; endue AI's words are the turn's when they come within 2.5 s and say something, else the
  on-device words stand. The on-device recogniser still shows the words so far.
* Speaking: her reply goes sentence by sentence, the next sentence asked while one plays, and played
  in the page. A sentence that misses or takes over 7 s hands the rest of the reply to the desk's
  own voice. After `closed` or `signed_out`, endue AI rests for a minute. (Since then: a reply's
  first sentence that takes over 4 s to say is asked for as two pieces at once, cut where a clause
  ends, so her first sound waits for the shorter clip; `firstParts` in `speech-text.ts`.)
* The profile's `eris.manner.cloudVoice` turns it off; a profile that does not name it reads as on.
  The first time endue AI would hear her, the desk says once that it does, and that signed out
  everything stays on the computer.
* endue AI chooses the voice and models. Today that is `gpt-transcribe` and the TTS its voice
  configuration names; the designed Eris voice (Qwen-Audio-3.1 TTS Flash, which speaks Korean where
  the Plus model does not) comes from endue AI's side without a desk change.

### Consequences

* Good, because a signed-in desk hears with a stronger recogniser and answers in her own voice, the
  same one the web uses, with no download.
* Good, because the token stays in the core and a page sees only words and audio.
* Good, because signed out, offline, closed or slow, she hears and speaks as before.
* Bad, because a signed-in person's turns and her replies leave the computer by default; the notice
  and the profile setting are the only controls until the settings show one.
* Bad, because a turn can wait up to 2.5 s more for endue AI's words, and a reply's first sound
  waits for one sentence's synthesis: whole-reply streaming is not there yet.
* Bad, because only Korean and English go to endue AI, and only where the shell has a voice host
  (macOS today).

## More Information

Issue #1161. Desk side: `crates/desk-platform/src/voice.rs`, `crates/desk-core/src/core_endue_voice.rs`,
`desktop/desk/shell/src/eris_cloud_voice.rs`, `packages/runtime/src/eris/cloud-voice.ts` and
`cloud-ear.ts`. endue AI side: the `desk` dictation surface and the voice gate for desk users.
