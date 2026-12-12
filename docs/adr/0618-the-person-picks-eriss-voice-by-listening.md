---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# The person picks Eris's voice by listening

Changes ADR 0446's single preset: Aiden stays the voice until the person picks another.

## Context and Problem Statement

The local voice speaks every reply with one preset, Aiden (ADR 0446), and nothing in Settings lets
the person hear or change it. Her voice is half of who she is, and a person who finds Aiden's
Korean accented has no way out. How does the person pick her voice, hear it before they do, and
keep it, without a voice design step and without a reply ever failing for it?

## Decision Drivers

* Pick by ear: each voice has a sample, heard before it is chosen
* The choice stays on this computer, and later reaches endue AI's voice from the same place
* Every reply speaks with it from the next line on, Korean and English alike
* A voice the model no longer offers never breaks a reply
* No recordings to ship or render again

## Considered Options

* The presets of the local model, each sampled live, the pick kept beside the yes to the model
* Shipped recordings per preset and language
* A desk setting the runtime sends with each line

## Decision Outcome

Chosen option: "The presets of the local model, sampled live", because the model already holds
every voice, a live sample sounds exactly like the replies, and desk-voice already keeps the
local voice's choice.

* **The voices.** desk-voice lists the nine presets of Qwen3-TTS 0.6B CustomVoice (`voices.rs`):
  Aiden, Ryan, Sohee, Vivian, Serena, Uncle_Fu, Dylan, Eric and Ono_Anna. Each speaks Korean and
  English and its own language best; Settings says which that is.
* **The pick** is kept in desk-voice's `choice.json` beside the yes to the model, not tied to a
  version, so a newer model keeps it. `Voice::pick` refuses a name the model does not offer; a
  stored name a later release no longer lists reads as Aiden. The status carries `voice` and
  `voices`, so endue AI's voice can follow the same pick once it takes a voice name.
* **Every line** the shell sends the helper carries the voice (`{text, lang, voice}`), so the next
  sentence speaks with a new pick. The helper (`speaker.m`) asks the model for that preset and
  falls back to Aiden when it has none; the first run's packaged recordings stay Aiden.
* **Settings › Eris voice** shows a row per voice under the local voice: its name, what it sounds
  like and its language, the one in use checked, and Listen. Listen speaks a short line live in
  that voice without choosing it, in the desk's language where the local voice has it (Korean,
  English) and English elsewhere; it waits until the local voice is ready. The main page's private
  `eris_voice` command gains `pick` and an optional `voice` on `speak`; `specs/` is unchanged.

### Consequences

* Good, because the person hears every voice as it will sound before keeping one, and the pick
  holds across restarts and new models.
* Good, because nothing new ships: the samples come from the model already on the computer.
* Bad, because samples wait for the local voice; before its download only the list shows.
* Bad, because most presets are native in another language: their Korean and English may carry an
  accent, which the labels say.
* Bad, because endue AI's voice and macOS's voice do not follow the pick yet.

## More Information

Issue #1292 (JV-09b), split from #1279 (ADR 0616), part of epic #1289. ADR 0422 (the local
voice), ADR 0446 (Aiden), ADR 0457 (the versioned choice).
