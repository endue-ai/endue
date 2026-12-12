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
* A program runs within the grants of exactly the caller it serves, whoever else's call is in
  flight, and never within more than one caller's grants when the app cannot tell which

## Considered Options

* Each app passes the invocation it serves to `proc.spawn`, as the Local agents app does
* The SDK names the invocation a handler serves; the core checks it is pending for the app
* The core confines every spawn of an app while any agent's invocation of it is pending

## Decision Outcome

Chosen: the SDK names it and the core checks it. Passing it by hand leaves every app (and every
community app) to remember it. Confining every spawn from the core while a call is pending cannot
tell two agents' calls apart and would need the policies of several agents intersected.

* **Who it runs for.** `Core::spawn_holders`: a `proc.spawn` that names an invocation still
  pending for the caller runs for the agent, MCP server or routine that invocation was called by
  or on behalf of (the pending invocation records it as its `holder`, for all three kinds of
  caller ADR 0590 confines), confined to that caller's grants (`granted_policy`), or as ADR 0691
  has it where nothing confines. An invocation that is not the
  caller's own pending one (forged, another app's, already answered) is refused
  (`permission-denied`). A pending invocation the person or an app made names nobody: own, as before.
* **Who approved it.** Apart, in `core_proc.rs`: the one program a Terminal `run` the person
  reviewed names, by that approval (ADR 0590); every other spawn, an agent's or not, by the app's own
  `proc:spawn` grant, as without an invocation. So the program is one the app may run, and it reaches
  what the agent may reach: the agent's grants intersected with the app's. The built-in Local agents
  app is no longer a special case here; its programs keep their policy (ADR 0665).
* **The SDK.** While a handler serves a `cmd.invoked` whose caller or `onBehalfOf` is an agent, an
  MCP server or a routine, every `proc.spawn` the app makes that names no invocation names what it
  serves (`spawnFor`, `servingNow` in `packages/app-sdk`). A spawn made before the handler's first
  `await` names exactly the invocation that handler serves (none for the person's command).
  JavaScript has no context that follows an `await` in the engine the desk runs, so after one the
  SDK cannot tell which handler a spawn comes from: it names the newest invocation still served as
  `invocationId` and every other one as `alsoServing`. A spawn the app makes for itself meanwhile
  (a refresh) is made for them too; that only narrows it. An app that names an invocation itself
  keeps it, and it alone counts (the Terminal, ADR 0693; the Local agents app). An app that
  bypasses the SDK runs its programs as its own: it could do so anyway, under its own grant.
* **Several callers at once (amended for #1399).** A spawn naming `alsoServing` runs within the
  grants of every caller of the named invocations that are still pending for the app (an answered
  or unknown one counts for nobody): the policies' intersection, where a folder pattern one grants
  stays only when each of them covers it (reading by a read or write grant, writing by a write
  grant) and a host only when each reaches it. It runs unconfined only when every one of them was
  let run the program unconfined, and where nothing confines, or the program works through a
  daemon, the card asks for each of them. Its refusals go to the `perm` log of the named one.
  `proc.spawn` gains the optional `alsoServing` (`specs/bridge/v0/proc.schema.json`); never the
  grants of only the newest call.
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
* Bad, because a spawn after an `await` while two callers' calls are in flight reaches only what
  both may, so it can fail where either alone would have worked; the app can name its invocation
  itself to be exact.

### Confirmation

`crates/desk-core/tests/proc_for_agent.rs`: a spawn serving Eris's invocation runs confined to her
grants (on macOS it reads her folder and not another), the same spawn from the app alone and one
serving the person's command are the app's own, a forged, another app's or an answered invocation is
refused, and `docker` for Eris asks on the card first. `packages/app-sdk/src/serving.test.ts`: a
handler's spawn carries the invocation without the app passing it, for an agent or on its behalf,
and none for the person's command or after the answer; overlapping handlers name exactly their own
before their first `await` and all those still served after it, for an MCP server's and a
routine's call as for an agent's. `proc_for_agent.rs` (#1399): a spawn that may serve two agents
reaches only what both may (on macOS it reads the folder both hold and not the one only one
holds), runs unconfined only when both were let, and an MCP server's and a routine's call confine
it to their grants.

## More Information

Amends [ADR 0590](0590-terminal-runs-local-agents-and-native-apps-run-confined.md) and
[ADR 0665](0665-an-agents-local-agent-run-is-confined-to-its-grants.md). Issue #1334, epic #1094; amended
by #1399 (several callers at once, MCP servers and routines).
