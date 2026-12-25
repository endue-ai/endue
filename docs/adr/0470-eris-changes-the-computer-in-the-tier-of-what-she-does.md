---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris changes the computer in the tier of what she does, through the built-in System app

## Context and Problem Statement

ADR 0465 gave the desk one way to change the computer itself (`system.state`, `system.set`,
`system.act`). Nothing offered it to Eris: "turn it down", "dark mode", "lock the screen" and
"restart" had no agent command (#1098, ED-04 of #1094). #716's tiers say what each should cost the
person: reading nothing, a reversible change no card but a notice with Undo, what the person's own
line asked for no card, what cannot be taken back an approval. Where does each tier live, and how
does the desk know a line asked for a lock?

## Decision Drivers

* One implementation for the page, the palette and every agent (ADR 0465)
* A card only where it protects something (#716); never one for what the person just said
* What ends the person's work never runs on an agent's word, at any approval level (ADR 0078)
* An agent cannot make its own words count as the person's
* Built-in features keep the community app format (AGENTS.md, rule 9)

## Considered Options

* Agent commands in the desk's own runtime
* A built-in app `endue.system`, whose acts name the agent invocation they run for
* Every act held at cmd.invoke, by manifest flags only

## Decision Outcome

Chosen: the built-in app, with the tier taken where the act is done.

* **The app.** `apps/system` offers `state`, `volume`, `mute`, `appearance`, `sleep-display`,
  `lock`, `sleep`, `screenshot`, `restart`, `shut-down`, `log-out` and the page with the same
  controls. It holds `system:read`, `system:control` on every group and `ui:notify`.
* **Reversible changes.** Volume, mute and appearance answer `{ before, after }`, carry `undo`
  (`endue.system.restore`), and an agent's call is told on a notice whose Undo button runs the
  restore. A notice may now carry one button (`ui.notify`'s `action`) that runs one of the notifying
  app's own commands as the person; the core refuses a command the app does not provide.
* **What the line asked for.** `system.act` takes an `invocationId`, which only the built-in
  `endue.system` may pass: the core finds the agent and turn of that pending command, and a lock,
  sleep or display sleep runs with no card when the person's line of that turn holds a word for it
  (`system_asked.rs`: English words, Korean stems; a command id or tool name in the line names
  nothing). Otherwise it waits for one approval (`system.act`, the act as its target). The core keeps
  the person's line for each turn while it goes on, only when the person said it.
* **What ends the work.** Restart, shut down and log out are irreversible commands, `risk:
  destructive`, held at cmd.invoke for every agent at every level, `never` included, with no task or
  always answer. The card names the unsaved buffers and running agent runs they would end, which the
  Permissions app reads (`desk.buffers.list`, `desk.runs.list`) when it shows the card.
* **Other agents.** ADR 0268 stands: an installed app's agent commands need no scope prompt. Another
  agent is asked through approvals (its level is always `every`, and no line of the person's names
  its acts) and capped by `agents.<id>.allow`.

### Consequences

* Good, because the page, the palette and agents run one function each, and a new act is a command
  and a word list, not a new path.
* Good, because a forged or reused invocation id is refused, so an app cannot borrow an agent's tier.
* Bad, because a line is matched by words, in two languages; other languages wait for the person
  until ED-15 gives Eris the desk's six.
* Bad, because the card's list of what would end is read when it shows, not when the act runs: work
  left unsaved after the card appeared is not named.
* Neutral: runs without the person (ED-17) never have a restart approved by their own setup; since
  these always wait, nothing more is needed here.
