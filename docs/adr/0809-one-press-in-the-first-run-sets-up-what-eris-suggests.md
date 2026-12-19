---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# One press in the first run sets up what Eris suggests

Builds on [ADR 0131](0131-opening-a-file-the-person-chose-grants-its-opener-the-folder.md) (an act of
the person's answers a grant), [ADR 0503](0503-hey-eris-wakes-her-through-an-engine-on-this-computer.md)
(her name wakes her) and [ADR 0644](0644-eris-offers-a-missing-permission-once-a-day-and-walks-through-setup.md)
(the setup walk).

## Context and Problem Statement

The first run asked for the microphone and then left everything off. Its last line said "Say Hey Eris
anytime", but `desk.eris.hey` stayed off; start at login stayed off; nothing said whether Codex or
Claude Code was there to take work. Turning Listening on later asked again on a desk card (the runtime
held no `audio:capture`), on top of the yes the person had given Eris and the system's own prompt:
three presses for one microphone. The person wants the desk set up with one press.

## Decision Drivers

* One press of the person's sets up what most people want, and each part can still be turned off
* What she says is true: her name wakes her only where it was switched on
* Nothing wakes her while the first run still talks to the person
* No other caller can switch these on, and no prompt is skipped for anyone but the person

## Considered Options

* Turn the defaults on for everyone (`desk.eris.hey`, `desk.login.start`)
* A card in the microphone question whose press the desk keeps through three commands
* Keep the first run as it is and open Settings at its end

## Decision Outcome

Chosen option: "a card in the microphone question", because the person sees what is switched on,
and the press they already make for the microphone becomes the only one.

* Where the desk tells what is here, the microphone question carries a card: what was found (agent
  programs the desk can run, model servers on this computer, or a line saying none takes work yet)
  and the switches it would turn: her name wakes her (with a wake engine), the desk opens when the
  computer starts (where the login policy app declares `desk.login.start`), the morning briefing.
  Each is on until the person turns it off; the yes reads "Start as suggested", or "Start with
  these" once one is off. Not now keeps nothing.
* The desk's shell defines `desk.setup.survey`, `desk.setup.apply` and `desk.setup.finish`
  (`packages/runtime/src/eris/first-setup.ts`). Each answers only `endue.onboarding`; the person in
  the palette and every other caller is refused.
* `apply` grants the runtime (`desk`) `audio:capture` with `wakeWord`, for always, through
  `perm.grant`: the press is the person's yes, as opening a file is in ADR 0131. It sets
  `desk.login.start` and `desk.eris.briefing.morning` at once and keeps her name for the end
  (`setup-pending` in the desk's storage). A grant the core refuses keeps Listening off.
* `finish`, at the first run's last line, turns `desk.eris.hey` on. Her last line says "Say Hey
  Eris" only then; kept without it, her caption says to press her.
* A desk that serves no survey (a browser, an older desk) keeps the plain microphone question.

### Consequences

* Good, because the microphone is asked once by the desk and once by the system, never by a card
* Good, because the last line of the first run is true, and start at login and the briefing are on
  for those who keep them
* Bad, because the desk's ear holds the microphone for always from the first run; Settings ›
  Permissions takes it back
* Bad, because the caption telling to press her has no recording yet; it shows without her voice
  until the lines are recorded on a Mac (`scripts/eris-voice/record.mjs --missing`)

## More Information

Later steps of the same work: her name said three times inside the first run, and the walk through
the system's permissions that opens each one and shows what it gives at once.
