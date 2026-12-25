---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Her earcons are made on the computer, stay quiet, and follow the line's mark

## Context and Problem Statement

A person who talks to Eris while another app is in front cannot see her figure, and before the HUD
over other apps (#1262) nothing tells them that she heard her name, that a command ran, that it
found nothing, or that it waits for their yes or a number. Spoken replies say it, but too slowly
for "volume down". What sound says each, where is it made, and how does it stay out of the way?

## Decision Drivers

* Heard without a look, over any app
* Short enough not to talk over the person, quiet enough for an office
* No download, no file to ship, no network
* Off with one setting, and silent while the computer is muted

## Considered Options

* Audio files shipped with the desk, played by the shell
* The OS's own alert sounds
* Tones made in the desk's page with Web Audio

## Decision Outcome

Chosen option: "tones made in the page with Web Audio", because four sine tones need no assets and
no shell code, play wherever the desk's audio plays, and can be tested with a stand-in context.

* Four earcons, each under 250 ms, at most gain 0.12: wake (one high tone, 1320 Hz) when her ear
  opens for a turn the person started (her name, a click, her shortcut, Listening turned on), not
  for a follow-up window (ADR 0601) or the next line of hands-free use; done (a 40 ms click) for a
  line marked done; problem (one low tone, 300 Hz) for a line that found nothing or failed;
  asking (two high tones) for a line that waits for a spoken yes or a number. A line Eris works on
  makes no sound: her reply follows.
* `desk.eris.earcons`, on by default, turns them off. A muted computer mutes them with every other
  sound, so the desk does not read the volume.
* One audio context is made on the first earcon and kept; it is not the microphone's.

### Consequences

* Good, because the person hears that a command ran, or that it waits for them, at once.
* Good, because a theme or a later setting can change the notes without touching the call sites.
* Bad, because the page's audio context may start suspended until the desk has had input; the
  first earcon then resumes it and may be late or lost once.
* Bad, because the tones are fixed for now; choosing other sounds is out of scope.

## More Information

Issue #1261. The marks come from `voice.hear` (ADR 0444). The HUD that shows the same over other
apps is #1262; the Settings screen that holds the switch is #1263.
