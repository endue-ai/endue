---
status: accepted
date: 2026-12-06
decision-makers: Team endue
---

# Eris speaks as Aiden, and the first run speaks the desk's language and hears the person

Changes ADR 0422's preset (Sohee) and the first run's English-only script.

## Context and Problem Statement

The person asked for four things at once (#995): a first install whose onboarding follows the
system language; a first run that plays Qwen recordings made ahead of time, never saying the name
the person typed; Eris's Qwen voice male and bright, in the system language; and the Mac's built-in
speech recognition in use. The first run was English only, recorded with the female Sohee preset,
and did not hear the person. Which voice, how do the words and recordings follow the language, and
how does the first run hear?

## Decision Drivers

* The first run speaks before anything is downloaded: its recordings ship in the app
* Nothing a person typed reaches a voice; their name is theirs to read, not to hear
* One voice across Korean and English, and the same voice live and recorded
* No audio leaves the computer for recognition (ADR 0406)
* The 0.6B CustomVoice model the Mac downloads takes no style instruction

## Considered Options

* Ryan (a dynamic male preset) or Aiden (a sunny, bright male preset) for both languages
* A different preset per language (Sohee for Korean, a male one for English)
* The 1.7B model, whose instruction could ask for a bright tone

## Decision Outcome

Chosen option: "Aiden for both languages", because it is the preset whose own character is bright
and male, and one voice in both languages keeps her one person (ADR 0027).

* **The voice.** `scripts/eris-voice/speaker.m` uses Aiden for every line, live and recorded; the
  language follows the reply's. The 0.6B model ignores style instructions and the engine's emotion
  steers are built for 1.7B, so the preset carries the tone.
* **Before the model.** The system voice prefers a male voice in the language
  (`crates/desk-voice/src/system_voice.rs`, `packages/runtime/src/eris/mouth.ts`): natural
  downloads first, then macOS's Reed, Eddy and Rocko for Korean, then the voices she used before.
* **The first run's words** are the app's catalogs (`apps/onboarding/messages/{en,ko}.json`, ADR
  0250), read through `ctx.messages` in the desk language, which follows the system.
* **Its recordings** are `ui/recordings/<lang>-<message id>.wav`, rendered by
  `scripts/eris-voice/record.mjs` from the catalogs. A line with a name or a time has a `.plain`
  sibling that is recorded instead; the caption shows the name, the voice does not say it.
* **Hearing.** With the microphone allowed, each question listens through `audio.capture.start`
  with `transcribe` in the desk language: the Mac's on-device recogniser. The words so far fill the
  field, a ring around her follows the voice, and once the person stops the final words answer; a
  name is taken out of "My name is Ada" or "저는 동수예요". Typing always works.
* **Shorter.** The greeting is three lines, "I'd rather talk than type" and the microphone question
  are one, and the field comes sooner; a progress rail shows the five steps.

### Consequences

* Good, because a Korean Mac meets Eris in Korean from the first second, with no download.
* Good, because the first run now hears the person with the recogniser the desk already trusts.
* Bad, because Aiden is a native English preset: his Korean may carry an accent. Korean has no male
  preset in the 0.6B model; the 1.7B model with an instruction is the way to a native-sounding one.
* Bad, because the recordings double (88 files) and must be rendered again when a line changes.
* Bad, because the docs still call Eris "she"; a voice change is not a persona change here.

## More Information

Issue #995. ADR 0422 (the local voice), ADR 0406 (on-device recognition), ADR 0250 (catalogs).
