---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Her seat says her spoken turn on the desk

## Context and Problem Statement

With the desk's edges at `eris` (ADR 0841) her seat at the top centre says how the work stands,
the sentence her island says over other apps (ADR 0832). Her spoken turn showed on the desk only
in her card above the talk line, and over other apps on her HUD (ADR 0604), which follows the turn
only while Listening is on and `desk.eris.hud` allows it. The third draft of the desk's inner UI
puts her turn where the person looks for her: the seat grows, says the words she hears as they
come, how far along she is while she thinks, then her answer or her question, and goes back to the
standing sentence. Where does the seat learn the turn, and by whose rules?

## Decision Drivers

* One rule for what a turn shows and how long its line stays, on the desk and over other apps
* The desk's page is hers: the seat follows a turn whatever Listening and the HUD setting say
* No bridge method or event, and nothing new for the core
* The seat stays one sentence, centred and clear of the desktops

## Considered Options

* The HUD model makes the turn's view for the desk's page too, ungated, kept one per desk
* The seat follows the talk phase and her card's lines by itself
* The seat reads what the HUD host is sent

## Decision Outcome

Chosen option: "the HUD model makes the turn's view for the desk's page too", because the HUD
already knows when a woken ear counts, what a heard line ended with and how long each line stays
(`LINGER_MS`, `ASKING_MS`, in text only time to read it). `Hud` gives the desk the same view of the
turn without the Listening gate and without a window's picture (`desk` in `HudDeps`), once each
change; `turnFor(store)` keeps it per desk (`eris/desk-turn.ts`) and `turnLine` says what the seat
shows of it. The seat (`shell/Seat.ts`) marks the turn's tone in `data-turn`: her gold edge while
she listens or speaks, as the talk line's light (ADR 0772), the warning while she asks, the danger
border when the turn failed, neutral while she thinks or once she is done. It grows to at most
640 px, never to the desktops, and its accessible name follows what it says. A press still opens
her tasks. Following the talk phase in the seat would have been a second copy of the HUD's rules;
the host's view is gated by Listening and absent where there is no shell.

### Consequences

* Good, because the desk and the HUD over other apps never disagree on a turn or its timing
* Good, because the seat follows a turn the person typed, a click on her or her shortcut alike
* Bad, because her card above the talk line still says the words heard and her answer too: on the
  desk the turn shows in two places until her card gives the seat its lines, a later task
* Bad, because the seat is drawn only with the edges at `eris`; with `one` and `all` the turn shows
  as before

## More Information

Issue 1826. Scenes A1, B1 and C2 of the third draft. `docs/ko/desk-structure.md`, the section on
the desk when it is not in front, names the seat; it can say that the seat speaks the turn too.
