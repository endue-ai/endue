---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# Her name is learned from three sayings in the first run

Builds on [ADR 0503](0503-hey-eris-wakes-her-through-an-engine-on-this-computer.md) (her name wakes
her through an engine that learns it from three sayings) and
[ADR 0809](0809-one-press-in-the-first-run-sets-up-what-eris-suggests.md) (one press in the first
run sets up what she suggests).

## Context and Problem Statement

With "Start as suggested", her name is switched on at the first run's last line. The wake engine
knows no saying yet, so the first time Listening opens it asks for her name three times, right
after the first run has said goodbye: a second setup the person did not expect, in a voice of hers
they have not met. The first run already talks to the person and holds the microphone; it is the
place to learn her name, with the person looking at her.

## Decision Drivers

* Her name works when the first run ends, without another setup
* The person sees each saying heard, and can go on without it
* Nothing outside the first run can record or teach a saying through it
* A miss is asked for again, never counted as a saying

## Considered Options

* The first run learns it: a scene after the person's name, one saying per desk command
* The first run turns Listening on early and lets the wake listener's own learning ask
* Keep learning at the first time Listening opens

## Decision Outcome

Chosen option: "the first run learns it", because the person meets her asking for her name with a
mark for each saying, and her name already wakes her when the first run ends.

* Where "Start as suggested" kept her name on, scene `hey` follows the person's name (also after
  Skip intro). It is resumable and asked once.
* The desk's shell defines `desk.setup.learn` (`packages/runtime/src/eris/first-setup.ts`), which,
  like the other `desk.setup.*` commands, answers only `endue.onboarding`. Each call records one
  saying on the desk's own ear (`recordSaying`) and hands it to the wake engine
  (`audio.wake.learn`); it answers how many sayings the engine holds, or `heard: false` for none.
  The audio stays inside the core, which keeps features only (ADR 0503).
* The scene (`apps/onboarding/ui/wake.js`) shows three dots that fill as sayings are learned and a
  status line under them. A miss is asked for again; two in a row, or Later, end the scene.
* With three sayings, her line says to call her. With none, it says she asks again at the end: the
  wake listener finds nothing learned and asks for the three when Listening comes on. With one or
  two, her name wakes her from those, and Settings › Eris voice (Learn again) teaches it anew.
* The microphone grant of "Start as suggested" covers the sayings: no prompt in the scene.

### Consequences

* Good, because her name wakes her as soon as the first run ends, and the person heard her ask
* Good, because a first run quit in the middle resumes at her name
* Bad, because a first run kept with one or two sayings wakes on fewer than three; nothing asks for
  the rest unless the person teaches it again in Settings
* Bad, because her lines in the scene have no recording yet; captions show them until they are
  recorded on a Mac (`scripts/eris-voice/record.mjs --missing`)
