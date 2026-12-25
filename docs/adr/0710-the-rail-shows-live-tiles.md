---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

Amends ADR 0028 (what the right rail holds) and ADR 0094 (where the brain is chosen). Arrange stays
as ADR 0220 has it.

# The rail shows live tiles

## Context and Problem Statement

The right rail had seven icon buttons: the brain, what Eris sees, tasks, other desks, the tool
sandbox, Listen and Arrange. Three were filled only by the sample desk: in the app, "what Eris sees"
always said nothing was on, "other desks" was always empty, and the sandbox choice changed nothing.
An icon with a dot needs a hover to say what it means. The person asked for a rail that is
understood at a glance and holds what is needed every day, functional and designed, and chose
"live tiles" out of five drafts.

## Decision Drivers

* Read without a hover: a value, not an icon with a dot
* Only what the desk can fill in the app; nothing that is always empty
* Calm: nothing moves on its own (ADR 0460) and a resting rail takes no frames (ADR 0164)
* Colour means the person is needed, so it stays rare
* The rail stays as tall as it was, which the canvas map under it counts on (`draw_map.rs`)

## Considered Options

* Live tiles: one value and one word each, with a border that fills
* A control-centre list of the computer's switches
* Verbs for the window in front (summarise, translate, send)
* The day as a time axis
* Keep the icons and fill the three empty ones

## Decision Outcome

Chosen option: "Live tiles", because the person picked it and it answers "what is the state now"
without a press.

* **Tiles** (`shell/rail-tiles.ts`): the clock (time, then the next event's countdown within the
  hour, or the weekday), the notifications (unread count, a bell, or a moon under do not disturb),
  the sound (volume), the battery (charge; Wi-Fi alone on a computer without one), listening. A
  timer (Eris's promises, ADR 0650) and the work in progress (A2A tasks and running local-agent
  runs) show only while there are any. Then Arrange.
* **Border**: the tile's outline is drawn as far as its amount: volume, charge, a timer's time
  left, work done. It starts at the top's middle and goes clockwise.
* **Colour**: warning for what comes soon (an event in ten minutes, a timer's last minute, a fifth of
  the battery, Wi-Fi off, a task waiting for the person), danger for what is on now (a tenth of the
  battery, another app holding the microphone), the star while Eris listens.
* **Press**: opens the tile's card beside it (`shell/rail-cards.ts`): today's events and timers to
  start; each timer with Cancel; each task; quieter, louder, mute and the tracks; Wi-Fi, Bluetooth,
  light or dark and the System app. A control shows only where its command exists. The
  notifications open the centre, and listening stays a switch (ADR 0245). The wheel on the sound
  tile turns the volume.
* **Sources** (`shell/rail-sources.ts`): `endue.system.state` every 30 s and `.radios` every 2 min,
  and again after the rail changes something; the calendar every 5 min through `data.query`, only
  once `perm.query` says it is allowed (the card asks once, through the feed's shared answer); the
  notices' `unread()`/`onChange()` on `RuntimeNotices`; the clock on the minute, and by the second
  only while a timer runs.
* **The brain** moves to the avatar's menu (`system/account-brain.ts`): a row with the brain in force
  and its dot opens the same choice. `desk.eris.model` with nothing named opens it there, with or
  without the rail.

### Consequences

* Good, because every tile has a real value in the app, and the placeholders are gone.
* Good, because the most common checks (time, next meeting, volume, battery, mic) need no press.
* Bad, because a browser page without the system's state shows only the clock, the notifications
  and listening.
* Bad, because a timer and the work in progress each make the rail 48 taller; with both, on an app
  shorter than about 830, its bottom can reach the canvas map's corner.
* Bad, because the notifications tile repeats the bell beside the status line.
* Left out: now playing and the camera, which the bridge does not report yet.

## More Information

Drafts and the chosen mockup were made outside the repository. Tests: `shell/rail-tiles.test.ts`,
`shell/Rail.test.ts`, `shell/Rail.arrange.test.ts`, `shell/Rail.mic.test.ts`,
`system/AccountBar.test.ts`, and the runtime e2e `shell`, `shell-bars`, `arrange`, `design-studio`.
