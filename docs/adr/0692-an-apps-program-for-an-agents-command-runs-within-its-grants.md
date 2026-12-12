---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A program an app runs for an agent's command runs within that agent's grants

## Context and Problem Statement

ADR 0590 confines the programs an agent, an MCP server or a routine spawns itself, and the one
program a Terminal `run` the person approved starts for an agent. ADR 0665 adds the Local agents
app's `ask` and `work`, which name the agent's invocation in `proc.spawn`. Every other app's spawn
was the app's own (`Decision::Own`): when an agent calls Git, Docker, API Studio, Database, Ports,
Network, Android emulator, Traffic or Local models, the program those apps start for it runs with the
app's grant and the person's rights. The requirement of epic #1094 is that no process an agent
starts runs with more than its grants. How does the core know which agent an app's spawn is for, and
what does the program get?

## Decision Drivers

* The core decides who a program runs for; an app's word only ever narrows what runs
* Apps keep working without code of their own: the SDK knows which command a handler serves
* What the person or an app runs for itself is unchanged
* Programs whose job needs more than any grant can name are decided once, in the open
* No spec change: `proc.spawn` already takes `invocationId`

## Considered Options

* Each app passes the invocation it serves to `proc.spawn`, as the Local agents app does
* The SDK names the invocation a handler serves; the core checks it is pending for the app
* The core confines every spawn of an app while any agent's invocation of it is pending

## Decision Outcome

Chosen: the SDK names it and the core checks it. Passing it by hand leaves every app (and every
community app) to remember it. Confining every spawn from the core while a call is pending cannot
tell two agents' calls apart and would need the policies of several agents intersected.

* **Who it runs for.** `Core::spawn_confined` (unchanged): a `proc.spawn` that names an invocation
  still pending for the caller runs for that invocation's agent, confined to the agent's grants
  (`granted_policy`), or as ADR 0691 has it where nothing confines. An invocation that is not the
  caller's own pending one (forged, another app's, already answered) is refused
  (`permission-denied`). A pending invocation the person or an app made names nobody: own, as before.
* **Who approved it.** Apart, in `core_proc.rs`: the one program a Terminal `run` the person
  reviewed names, by that approval (ADR 0590); every other spawn, an agent's or not, by the app's own
  `proc:spawn` grant, as without an invocation. So the program is one the app may run, and it reaches
  what the agent may reach: the agent's grants intersected with the app's. The built-in Local agents
  app is no longer a special case here; its programs keep their policy (ADR 0665).
* **The SDK.** While a handler serves a `cmd.invoked` whose caller or `onBehalfOf` is an agent or an
  MCP server, every `proc.spawn` the app makes that names no invocation names the newest such one
  (`spawnFor`, `servingAgent` in `packages/app-sdk`). JavaScript has no context that follows an
  `await` in the engine the desk runs, so a spawn the app makes for itself meanwhile (a refresh) is
  made for the agent too; that only narrows it. With two agents' calls in flight at once, the newest
  one's grants count. An app that names an invocation itself keeps it (the Terminal's approved
  `run`, the Local agents app). An app that bypasses the SDK runs its programs as its own: it could do
  so anyway, under its own grant.
* **Programs that work through a daemon.** `docker` (Docker, Docker Studio, and an agent spawning it
  itself) hands its work to a daemon that can start containers reading and changing any of the
  person's files; no grant names it, and confined to an agent's grants the program cannot reach it.
  Decision: the act asks the person. Before `docker` runs for a holder, the core asks on the "Run it
  unconfined?" card (ADR 0505, ADR 0691), saying why; on yes it runs unconfined, and the yes lasts
  for that holder and program (revocable in Permissions); on no the call is refused with the card
  named. Destructive Docker commands still need their own review, per act, as before.
* **Every other listed app.** Confined to the agent's grants. Git and Git Studio (`git`, `gh`,
  `glab`), API Studio (`curl`), Database (its clients), Local models, Ports, Network, Traffic and
  the Android emulator (`adb`, `emulator`) work for an agent within the folders and hosts it holds;
  a program that fails after the sandbox refused it something no grant allows gets the card that
  offers to let it run unconfined (ADR 0505). None of them is withdrawn from agents.

### Consequences

* Good, because whichever app an agent asks, the program it starts reaches only what the agent was
  granted, and no app has to say so.
* Good, because the app's own work, the person's commands and the Terminal's approved runs are as
  before.
* Bad, because an agent's call of Git, Database and the rest fails until the agent holds the folder
  or host the program needs; the refusal is on the `perm` log under the agent.
* Bad, because the first `docker` an agent's call runs asks the person, and a yes gives that agent
  the person's rights through Docker.
* Bad, because an app's own spawn that overlaps an agent's call is confined for that agent.
* Bad, because an MCP server's or a routine's call of an app command names no agent in the core's
  pending invocation, so its programs stay the app's own; recorded for a follow-up.

### Confirmation

`crates/desk-core/tests/proc_for_agent.rs`: a spawn serving Eris's invocation runs confined to her
grants (on macOS it reads her folder and not another), the same spawn from the app alone and one
serving the person's command are the app's own, a forged, another app's or an answered invocation is
refused, and `docker` for Eris asks on the card first. `packages/app-sdk/src/serving.test.ts`: a
handler's spawn carries the invocation without the app passing it, for an agent or on its behalf,
and none for the person's command or after the answer.

## More Information

Amends [ADR 0590](0590-terminal-runs-local-agents-and-native-apps-run-confined.md) and
[ADR 0665](0665-an-agents-local-agent-run-is-confined-to-its-grants.md). Issue #1334, epic #1094.
