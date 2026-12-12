---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris's voice settings live in one section, and its rows run the same switches

## Context and Problem Statement

How Eris hears and answers was spread out: Listening is a rail button, her local voice and hearing
models are rows in General, the follow-up window (ADR 0601) and her earcons (ADR 0602) were
generated rows in General, and learning her name again had no control at all. Where does a person
set all of it, without two controls for one thing drifting apart?

## Decision Drivers

* One place, found by search in every language
* A row and the control it mirrors are one switch: changing either shows in both at once
* Only the person changes these; an agent cannot
* No change to how profiles hold her manner

## Considered Options

* Keep the rows where they are and add the new ones to General
* A section of its own, Settings › Eris voice, whose rows write the desk's settings or run the
  commands her figure defines

## Decision Outcome

Chosen option: "a section of its own", because the person thinks of her voice as one thing, and a
row that runs her figure's command cannot disagree with the rail's button.

* Section `voice` (the id `eris` would match her figure's `.eris` styles), after General.
* Listening runs `desk.eris.listen`, the rail button's toggle with its microphone question, and
  shows `desk.eris.hey`; "Learn again" runs `desk.eris.relearn`, which forgets her name and opens
  Listening, so she asks for it three times. Both rows show only where the desk hears her name,
  which is where her figure defines the commands.
* Follow-up offers off, 5, 8 and 15 seconds; Sounds is a switch. Both write the desk's settings
  and follow changes made elsewhere.
* Her local voice and hearing models' rows move here from General; the approval level stays in
  General, one link away. General no longer draws the three settings.
* The desk's settings are written by the runtime alone; agents write their own app's settings.

### Consequences

* Good, because everything about her voice is in one section, and nothing is drawn twice.
* Bad, because spoken replies and hearing through endue AI stay in each profile's manner (ADR
  0502, ADR 0515): there is no profile editor to write them yet, so this section does not show them.
* Bad, because the HUD's switch and Reset position arrive with the HUD (#1262).

## More Information

Issue #1263. Rows: `packages/runtime/src/settings-ui/eris-voice.ts`.
