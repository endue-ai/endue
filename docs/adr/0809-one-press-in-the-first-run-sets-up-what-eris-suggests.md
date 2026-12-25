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
* The card and its two choices fit the first run's smallest window (1024×500) whole with every
  switch, and the page does not scroll: in a window 700 px high or less the caption keeps only its
  words' height, the choices stand nearer the bottom edge and the rows take the kit's row padding,
  while the default and larger windows draw the card as before (#1846, `first-run-fits.spec.ts`).

### Consequences

* Good, because the microphone is asked once by the desk and once by the system, never by a card
* Good, because the last line of the first run is true, and start at login and the briefing are on
  for those who keep them
* Bad, because the desk's ear holds the microphone for always from the first run; Settings ›
  Permissions takes it back
* Bad, because the caption telling to press her has no recording yet; it shows without her voice
  until the lines are recorded on a Mac (`scripts/eris-voice/record.mjs --missing`)

## Getting the developer tools (#1845)

On a desk that lacks some of the release's developer tools, the card has one more switch, so the
person who has an agent program or a model server here gets the tools it works with from the same
press, with the market's review as the only yes (ADR 0865).

* `desk.setup.survey` answers `devtools`: the names, in the desk's language and the catalog's order,
  of the apps of the build catalog's `dev-tools` group that `app.list` does not hold, worked out with
  `officialAnswer` (ADR 0866, `first-setup-devtools.ts`), never from the network or a market. Where
  `app.list` fails, every app is installed or the catalog has no such group, it is empty.
* The card shows "Get developer tools (Docker, Database and 6 more)" after every other switch, only
  when `devtools` is not empty: the first two names and a count of the rest, three catalog texts so
  each language writes its own list. It is on when the card found an agent program or a model
  server, off otherwise. The yes reads "Start as suggested" while every switch is as the card first
  showed it, and "Start with these" once one differs.
* `apply { devtools }` keeps the choice in `setup-pending`, as `true` only while the group still has
  an app not installed. It calls no `app.install`, no `perm.grant` and no market: broad permissions
  are never granted by a checkbox.
* `finish` answers as before (`{ hey, walk }`). Two seconds after it answered, once the first run has
  closed, the runtime runs `desk.market.get { group: "dev-tools", wait: true }` itself, without a
  caller, as it runs the walk: Settings › Market opens at the group's review, with each app, its
  permissions and the size, and Install or Cancel is the person's. The first run never waits on it
  or on the network; a list that cannot be read, or lists no such group, says so in Settings.
* The onboarding app's manifest and `MARKET_OPENERS` stay as they are: the app has closed by then.
* Bad, because a desk that quits between the first run's end and the review settling opens neither
  the review nor the walk the next time.

## More Information

Later steps of the same work: her name said three times inside the first run, and the walk through
the system's permissions that opens each one and shows what it gives at once.
