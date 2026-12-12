---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris learns her timing from the person's word, knows headphones from speakers, and follows one sharing rule

## Context and Problem Statement

Eris reads the room before she speaks first (ADR 0630, ADR 0631), but nothing tells her when her
timing was still wrong, nor why she chose a moment. She cannot tell whether her voice reaches only
the person (headphones) or the whole room. Each surface she draws over other apps (her HUD, her
marks, later answer cards and progress lines) would handle a shared screen on its own. How does she
learn from a "not now", explain a "why now?", know where sound goes, and keep one rule for sharing?

## Decision Drivers

* Data stays on this computer for now (epic #1289); integration with endue AI comes later
* Approvals and corrections are words to Eris, not buttons
* A correction must change what she does next time, not only be counted
* One rule for sharing that every surface reads, now and in the surfaces still to come
* No new permission: the OS's default output device is read without one

## Considered Options

* Count "not now" for the quality page only
* Keep a timing note in the runtime's shell storage and match it there
* Keep the note in the core, by the moment she spoke in, and hold her with a signal (`asked`)

## Decision Outcome

Chosen option: "keep the note in the core and hold her with `asked`", because the core already reads
every signal and the app in front each second, so the moment a note names and the moment it matches
again are read the same way, and every part that asks the attention state is held without knowing
about notes.

* `AttentionState.output` says `headphones` or `speakers`, absent where the OS does not say. macOS
  reads Core Audio's default output device: built in by its data source (`hdpn`, `ispk`) or name,
  Bluetooth as headphones unless named a speaker, USB as speakers unless named a headset, HDMI,
  DisplayPort and AirPlay as speakers. Windows reads the default render endpoint's form factor
  (headphones, headset, handset; speakers, line level, S/PDIF, a display's sound). Linux tells none.
  Absent is read as speakers by the parts that care (the feed, the briefing).
* Whoever has her speak first tells the runtime (`Attention.spoke(line)`); the gate does it for its
  lines. Within two minutes, "그땐 말하지 마" / "not now" (and the like in the six languages, read
  after any waiting offer, so "not now" to an offer stays "later") calls `attention.note` with the
  time she spoke, counts `timing.note` for the quality page (ADR 0665), and she answers in one line
  that she will wait at such moments.
* The core keeps two minutes of moments (the app in front, the signals that held, idle and asked
  left out) and stores the note with the moment at `saidAt`, newest first, at most 200, in its own
  store under the desk's namespace (`eris.attention.notes`). `attention.notes` lists them and
  `attention.forget` forgets them all; only the desk calls them.
* `asked` holds her voice while a noted moment is here again: the same app in front and the noted
  signals holding (a note whose app was not known needs signals of its own). It has its switch like
  every signal, and Settings › When she speaks shows how many notes there are, with Forget.
* "왜 지금 말했어?" / "why now?" within ten minutes answers from the state she spoke in: the signals
  that were clear, those this computer cannot tell, or that it was urgent when a signal held.
* One sharing rule: `showsOverApps(state)` is `AttentionState.hud`. The HUD veil reads it, the shell's
  overlay marks hide on the core's `attention.changed` while it is false, and answer cards and
  progress lines are to read the same flag. Hiding is the rule on every OS, because macOS 15.4 and
  later capture windows that ask to stay out of a share. `desk.eris.attention.while-sharing` keeps
  them all showing.

### Consequences

* Good, because one "not now" changes what she does in that app and moment from then on, and the
  person can see and forget the notes.
* Good, because a new surface needs one flag to follow sharing, not a rule of its own.
* Bad, because a note made with no other signal holds her whenever that app is in front; urgent lines
  still show silently, and Forget clears it.
* Bad, because headphones by name on macOS can be wrong for an unusual device; it only decides
  whether a line's content may be read aloud.
* Neutral, because notes are local until endue AI keeps them.

## More Information

Issue #1312; builds on #1281 (ADR 0630) and #1283 (ADR 0631). The quality page (#1319, ADR 0665)
counts timing notes. By-hand Mac checks for each surface while sharing: `docs/qa/eris-while-sharing.md`.
