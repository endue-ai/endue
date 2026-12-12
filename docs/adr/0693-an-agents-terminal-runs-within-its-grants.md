---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A terminal an agent opens runs within its grants, and an agent types only into its own

## Context and Problem Statement

ADR 0590 confines the program a Terminal `run` starts for an agent, and ADR 0692 confines what an
app starts while it serves an agent's command. Epic #1094 requires that no process an agent starts
runs with more than its grants. The Terminal's `new`, `split` and `restart` start a shell, and
`send` types into one. A shell is a program that runs anything typed into it. So a shell opened
for an agent has to run within the agent's grants, and an agent's typing has to reach only such a
shell. The person's own terminals stay theirs and unconfined (ADR 0590).

Two gaps were left after ADR 0692. A `restart` of a running program ends the program and starts
the next one when its exit arrives, after the command was answered, so that program ran as the
app's own. And `send` typed into any session, the person's included. Its approval (ADR 0078) can
pass without a card under an approval level or an earlier "always" or "for this task" answer.

## Decision Drivers

* A program started for an agent reaches only what the agent was granted
* What the person types, and the terminals they open, are unchanged (ADR 0590)
* The answer does not depend on which other agent's call happens to be in flight
* A refusal says why, and what the agent can do instead

## Considered Options

* `send` into the person's terminal asks the person each time, on a card of its own
* `send` goes only to a terminal started for the same agent; any other is refused with a reason
* `send` is withdrawn from agents

## Decision Outcome

Chosen: `send` goes only to a terminal started for the same agent. Asking each time would add a
second card next to the approval card that `send` already shows. It would also leave the person's
unconfined shell one "yes" away from an agent. Withdrawing `send` would take away an agent's way to
drive an interactive program it started itself.

* **Who a session is for.** `new`, `split`, `restart` and `run` from an agent (the caller, or the
  agent a call was made on behalf of, as the core's pending invocation names it) pass that
  invocation to `proc.spawn` themselves. They do not rely on the SDK's newest one (ADR 0692), so
  with two agents' calls in flight each terminal is confined to the agent that asked for it. The
  core confines the program to that agent's grants, or asks on the "Run it unconfined?" card where
  nothing confines (ADR 0691). The Terminal remembers which agent the running program was started
  for (`createOwners` in `apps/terminal/ui/agent.js`).
* **A restart for an agent.** When the program is running, the restart ends it and waits, within
  the agent's call, for its exit, then starts the next one for the same invocation. If the program
  has not ended after five seconds, the call fails ("did not end") and nothing starts again when
  it ends later.
* **The person's launches.** Enter on an ended terminal, a reload or a restart the person asks for
  starts their program as before. The terminal is theirs from then on, even if an agent opened it.
  After a reload no terminal is an agent's (the app keeps no owner).
* **`send`.** From an agent, an MCP server or a routine, `send` types only into a terminal whose
  running program was started for that same agent. Into any other it fails with the reason: the
  agent did not open it, or the person started it again as theirs, and it can open its own with
  `endue.terminal.new`. Since ED-44 (ADR 0692) a terminal an MCP server or a routine opens runs
  confined to its grants through the SDK, but the Terminal records no owner for it, so they still
  type into none. From the person, the desk or an app acting for itself, `send` is unchanged.
  `send` still waits for the person's approval (ADR 0078).

### Consequences

* Good, because every shell an agent opens or restarts, and everything it types, runs within the
  agent's grants.
* Good, because the person's terminals, and what they type, are as before.
* Bad, because Eris can no longer type into a terminal the person opened. She opens her own, or
  runs one program with `run`.
* Bad, because the person approves a `send` the Terminal then refuses: the core does not know
  which session is whose. The tool's description states the rule, so an agent knows it up front.
* Bad, because an agent's terminals become the person's after a reload, so the agent opens a new
  one to type into.
* Bad, because a restart for an agent of a program that ignores the end signal fails after five
  seconds.

### Confirmation

`apps/terminal/tests/agent-sessions.test.ts`:
* an agent's `new`, `split` and `restart` name its invocation in `proc.spawn`, and the person's do not;
* `send` from the agent into its own terminal types;
* `send` into the person's terminal, another agent's terminal or one the person restarted is
  refused with the reason, and so is an MCP server's;
* a restart that gave up starts nothing later.

## More Information

Amends [ADR 0088](0088-apps-offer-agents-their-commands-as-tools.md) (`endue.terminal.send`) and
[ADR 0590](0590-terminal-runs-local-agents-and-native-apps-run-confined.md); builds on
[ADR 0692](0692-an-apps-program-for-an-agents-command-runs-within-its-grants.md) and
[ADR 0691](0691-where-nothing-confines-an-agents-program-waits-for-the-person.md). Issue #1335, epic
#1094.
