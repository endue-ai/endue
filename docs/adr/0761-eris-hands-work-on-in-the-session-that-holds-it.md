---
status: accepted
date: 2026-12-15
decision-makers: Team endue
---

# Eris hands work on in the session that holds it, as the agent that asked

Amends [ADR 0665](0665-an-agents-local-agent-run-is-confined-to-its-grants.md) (an agent's local
agent run is confined to its grants), [ADR 0580](0580-a-local-agents-run-outlives-the-desk-and-is-joined-again.md)
(Eris's read-only tasks run in the core) and [ADR 0099](0099-eris-asks-local-agents-read-only-and-hands-them-work-with-approval.md)
(read-only asks, work with approval). Builds on `desk.agents.find-session` (#1486). Epic #1491,
issue #1487.

## Context and Problem Statement

Claude Code and Codex each keep sessions that already hold a piece of work: the conversation, the
folder and branch, and the rule and memory files the program reads there. When Eris hands work
over, she started a new session every time, so the program began again without what it knew. Her
read-only tasks ran in the core through `desk.agents.ask`, in the Local agents app's work folder;
work that changes files went to the app's `work`, which cannot continue a session.

The runtime answers `desk.agents.ask` by calling the core's `agents.ask` as the desk itself, so the
core saw Eris's runs as the person's: ADR 0665's confinement to the asking agent's grants did not
apply to them, and the core refuses access `agent` from an agent. How does Eris continue a session,
read-only or with changes, while her run stays hers?

## Decision Drivers

* The program goes on with what it knows: the same session, in the session's own folder
* An agent's run is confined to its grants and the program's, whichever way it asked (ADR 0665)
* Work that may change files waits for the person, and the person knows what changes where
* One run in the core for every task, so a restart joins it again (ADR 0580)
* One writer per session

## Considered Options

* The core's `agents.ask` takes the invocation the desk answers, as `proc.spawn` does (chosen)
* The Local agents app's `work` takes a session
* Let the desk's runs stay the person's

## Decision Outcome

Chosen option: "the core's `agents.ask` takes the invocation", because it is the path the core
already has for an app's spawn (`invocationId`, ADR 0665): naming an invocation only narrows what
runs, every task stays one core run, and Eris's read-only runs get the confinement they lacked. The
person chose it over the app's `work`, which would split reads and writes across two paths and lose
the restart join for writes.

* **`agents.ask` gains `invocationId`.** A caller that answers a pending invocation of its own
  command names it; the run is then the invoker's (`Core::local_ask_holder`): an agent's, MCP
  server's or routine's run, confined to its grants (`local_confinement` for that holder) and
  listed under its name (`run.caller`). A person's invocation leaves the run the caller's own. Access
  `agent` is taken only when the invocation is `desk.agents.work`; one not pending, or another
  provider's, is `invalid_params`.
* **The runtime names it.** A desk command's handler hears its invocation id
  (`CommandCaller.invocationId`), and `desk.agents.ask`, `desk.agents.dispatch` and
  `desk.agents.work` pass it on. Where nothing confines (Linux, Windows), Eris's runs now wait for
  the person's "run it unconfined" once, as her other runs do (ADR 0691).
* **`desk.agents.work`** (new, offered to agents, irreversible, risk `runs`): `agent`, `prompt`,
  `sessionId` and Codex's `fork`; agent access, in the session's own folder. Eris asks for it in
  words (ADR 0621) naming the program, the folder and the session's title, read from the program's
  files (`agents.transcript`), never from the call, and the prompt (`eris/ask-work.ts`).
* **`desk.agents.ask`** takes `fork` for Codex too.
* **Delegated tasks** (`desk.eris.delegate`) take `session` (local `claude` or `codex` only, no
  `folder`) and `fork` (Codex, with `session`). A session task always runs in the core: read-only
  through `desk.agents.ask`, with `changeFiles` through `desk.agents.work`; where the core does not
  find the program it fails without starting anything. The row keeps the session its run works in
  (`sessionId`) as soon as the run says it, so `desk.eris.helpers` tells it and a later task can
  continue it. Without `session`, tasks run as before.
* **One writer per session.** A task that continues a session another busy task or a running run
  works in is refused with that task's or run's id; two tasks of one batch on one session are
  refused unless the later waits for the earlier (`after`). A fork copies the session and never
  clashes.

### Consequences

* Good, because Claude Code and Codex go on with their own context, and every run Eris asks for is
  confined to her grants, reads included.
* Good, because the person hears what a change continues and where before saying yes.
* Bad, because a spec field and a core rule more: a provider must name the invocation it answers.
* Bad, because where nothing confines, Eris's read-only tasks wait for the person's one-time
  "run it unconfined", which they did not before.
* Bad, because a held call whose args preview was cut before its session (a prompt over 4 KB) is
  asked with the plain question.

### Confirmation

`crates/desk-core/tests/local_agents_confined.rs` (`the_desks_ask_for_an_agents_invocation_is_that_agents_run`),
`packages/runtime/src/commands.test.ts`, `system/local-agent-work.test.ts`,
`eris/delegation-session.test.ts` and `eris/ask-approvals.test.ts`; the bridge vector
`agents-ask-for-an-invocation-request.json`. By hand on a Mac: ask Eris to finish yesterday's work
in a Claude Code session with changes, answer her question, and see the run under her name.
