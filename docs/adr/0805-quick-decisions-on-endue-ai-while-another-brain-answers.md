---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# Quick decisions on endue AI while another brain answers

Amends [ADR 0462](0462-a-line-for-eris-takes-the-cheapest-path-first.md) (a line for Eris takes
the cheapest path first), step two's rule that a brain other than endue AI's skips the decision
model. Follows the four phases of making Eris decide as the person speaks
([ADR 0798](0798-a-decision-reaches-the-desk-within-six-tenths-of-a-second.md) to
[ADR 0801](0801-her-end-check-asks-the-decision-model-first.md)).

## Context and Problem Statement

Eris's loop runs on the desk whatever brain answers: tools, permissions, approvals, the check
(ADR 0089). Only step three of the quick path, one call to endue AI's decision model, is endue
AI's, and step two skips it when the talk brain is not endue AI's (ADR 0462: "on another brain,
only the grammar is fast"). A person whose talk brain is on this computer, Codex, Claude Code or a
connection waits for a whole turn of that brain, seconds on a local model, for "turn the wifi off
for a bit", and gets none of the line read while it is said (ADR 0800) or the words-alone turn
without tools (ADR 0799).

The rule kept everything on the brain the person chose. A person who chose a brain on this
computer for its answers may still want a short command read at once, and endue AI already sees
nothing else: the decision model is given the line and the names of the ordinary apps running
(ADR 0462), never the screen, files or tool results. A small model on this computer was weighed
before and set aside: a download most people would not have, judging less well
([ADR 0730](0730-the-decision-model-shapes-the-turn-and-her-ear-hears-on-the-device-first.md)).

## Decision Drivers

* A person on another brain can have plain commands run at once
* Nothing more than the line and the names of running apps leaves the computer for it, and only
  when the person says so
* "Only on this computer" (`brain.local-only`, ADR 0712) keeps meaning nothing leaves

## Considered Options

* Keep the rule: another brain, no decision model
* A setting, off by default, that lets step three be asked while another brain answers
* A small decision model on this computer

## Decision Outcome

Chosen option: "a setting, off by default", because it gives a person on another brain the same
quick path with the same data leaving, only by their own choice, and needs no download.

* **The setting.** `brain.endue-decisions` (the desk's own setting, boolean, unset is off). On,
  desk-intent's `Facts` carries `endue_decisions` and step two's `OtherBrain` rule holds only when
  neither the brain is endue AI's nor the person allows it. Every other rule stands: signed in,
  online, the notice acknowledged, no files handed over, at most 500 characters, a scored language.
* **Only on this computer wins.** Under `brain.local-only` the core reads the setting as off, and
  Settings › Brain shows it off and held.
* **What leaves the computer.** What step three sends on endue AI's brain: the line, its questions
  and the names of the ordinary apps running; the line read while it is said (ADR 0800) is the same
  request. Her end check's question (ADR 0801) carries the commands a turn ran and her answer, so
  it stays with endue AI's brain alone: on another brain the brain checks, as before.
* **What it changes in the turn.** A sure pick runs as the person's own act with no turn of the
  brain. A line the model is sure needs words alone offers the brain no tools (ADR 0799), so a
  local model answers a smaller prompt.
* **Who sets it.** Only the person, in Settings › Brain beside "Only on this computer", the hint
  saying what leaves the computer. It is no agent command and no declared preference, so Eris
  cannot turn it on by words, and `brain.revert` does not touch it.

### Consequences

* Good, because a person on a brain of their own gets plain commands run within a second.
* Good, because the default and "Only on this computer" keep every line on the computer.
* Bad, because with the setting on, short lines go to endue AI even though the person chose
  another brain for their answers; the hint says so and it is their choice.
* Bad, because it needs an endue sign-in and the internet; off either, the line goes to the brain
  as before.
* Neutral: until thresholds are scored (ADR 0798) step three is not asked on any brain.

### Confirmation

`crates/desk-intent/tests/rules.rs`: another brain asks the model only when the person lets it,
and every other rule still holds. `crates/desk-core/tests/quick_beside.rs`: on another brain a
line asks no model by default, a sure pick runs without the brain once the setting is on and the
request carries the line and its questions alone, and under `brain.local-only` no model is asked.
`crates/desk-core/tests/eris_check_met.rs`: on another brain the end check is not asked of the
model. `packages/runtime/src/settings-ui/brain.test.ts`: Settings › Brain sets the switch and
holds it off under "Only on this computer".
