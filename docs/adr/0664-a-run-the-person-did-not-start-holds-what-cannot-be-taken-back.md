---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A run the person did not start holds what cannot be taken back

Amends [ADR 0496](0496-endue-ask-gives-the-desk-loop-a-line.md) (how a `brain.run` turn's approvals
are decided) and [ADR 0500](0500-routines-run-on-this-computer-and-nobody-approves-for-an-empty-chair.md)
(what counts as standing configuration). Keeps how a held call is answered from
[ADR 0621](0621-eris-asks-for-approvals-and-the-person-answers-in-words.md).

## Context and Problem Statement

The epic's rule is that nobody approves for a person who is not there (#1094). A routine's run kept
it: while the person is away, a call that cannot be taken back is held even when their approval
level or an always grant would let it through. `endue ask` (`brain.run`, ED-16) is a run that may
start with nobody there too, from a scheduled job or another agent, but only its Prompter was kept
out: an always grant the person once gave the agent let the same call run in such a turn with no
question. And an agent could resume a routine the person had paused with `desk.routines.pause`
(`paused: false`), whose risk is `local`, so Eris's level let it through, although resuming starts
unattended runs again just as adding one does (#1327, ED-33).

## Decision Drivers

* Nobody approves for a person who is not there, for every kind of run the person did not start
* A grant given in one conversation is not a yes for a turn nobody watches
* One way to answer: what waits is asked by Eris and answered in words (ADR 0621)
* Pausing stays cheap; only what starts runs again needs the person

## Considered Options

* Hold a `brain.run` call only while the person is away, as a routine's
* Ask the person for every call of a `brain.run` turn that cannot be taken back, whatever grants exist
* Refuse such calls in a `brain.run` turn

## Decision Outcome

Chosen option: "ask for every such call", because the core cannot tell whether the person started
an `endue ask` line: a terminal and a scheduled job look the same on the socket, so presence says
nothing about who asked.

* **brain.run.** A call of a `brain.run` turn that needs approval (an irreversible one, ADR 0078) is
  never let through unasked: no always grant, approval level or line the turn says counts. It waits
  as `perm.approval`, which Eris asks and the person answers in words (ADR 0621); the turn says
  `waiting` meanwhile and the call runs once the person answers yes. With nobody to answer it stays
  denied, as before. An answer the person gives within the turn (`task`) still covers the turn.
* **Resuming a routine** is standing configuration: an agent's `desk.routines.pause` with `paused`
  anything but `true` is never let through by the approval level or a grant, as `desk.routines.add`
  and `.change` are not. Pausing stays a local act; the person resuming one is their own act.

### Consequences

* Good, because a scheduled `endue ask` and a routine both stop at what cannot be taken back until
  the person says yes, and both are answered the same way.
* Good, because an agent cannot quietly restart an errand the person stopped.
* Bad, because a person running `endue ask` by hand for an agent they gave an always grant is asked
  each time; `--wait` and exit code 3 tell a script that it waits.

### Confirmation

`crates/desk-core/tests/brain_run.rs`
(`a_run_holds_what_cannot_be_taken_back_even_under_an_always_grant`) and
`crates/desk-core/tests/routines_core.rs` (`an_agent_resuming_a_routine_waits_for_the_person`).

## More Information

Issue #1327 (ED-33), epic #1094. `crates/desk-core/src/approval_level.rs` (`pass_unasked`) and
`crates/desk-core/src/core_routines_gate.rs` (`standing`).
