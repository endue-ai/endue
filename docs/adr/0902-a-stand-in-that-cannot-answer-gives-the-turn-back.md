---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# A brain that cannot stand in gives the turn back

Amends [ADR 0405](0405-eris-answers-from-endue-ai-then-codex-then-claude-code.md) and
[ADR 0884](0884-eris-runs-the-desks-tools-on-endue-ais-models.md) (what happens to a turn whose
brain cannot answer).

## Context and Problem Statement

A person who has just installed the desk is often signed out of everything: endue, Codex and Claude
Code. Their first line to Eris ended with "Something went wrong on my side", or half a minute later
with "Check your connection". endue AI had said that nobody is signed in, so the turn went to Codex,
which was installed and answers `--version`; Codex then failed because nobody is signed in to it
either, or the turn went on to Claude Code, which failed the same way, and the turn ended with the
last program's failure. The desk has a line for this ("Sign in to endue") and a card with the button,
but shows them only when no brain stood in. What does a turn say when the brain that stands in cannot
answer?

## Decision Drivers

* The person hears about the brain they chose and what brings it back, not about one they did not.
* A dropped connection still passes by itself: the desk asks again before it gives up (FT-01).
* No turn starts a program again and again that can only answer that nobody is signed in.

## Considered Options

* A brain that cannot stand in gives the turn back to the one it stood in for.
* Ask each program about its login (`codex login status`) before handing it a turn.
* Give the failure of the last brain asked a better line.

## Decision Outcome

Chosen: a brain that cannot stand in gives the turn back.

* **Who speaks.** The brains after the chosen one are asked in the desk's order, and the first that
  answers ends the turn. One that is out of reach, or fails before it said or did anything, says
  nothing. When none answers, the turn is the chosen brain's again, and its line and reason end it.
  A limit is the exception: what a program says of its own limit is still said, since it tells when
  the limit ends.
* **When it ends.** What only the person can fix (signed out, plan, model, credits) is said at once.
  Anything that may pass (offline, a server that fails) is waited for with a doubling wait, for
  `give_up` by the clock. If the chosen brain is one the person must fix and a brain after it only
  lost its connection, the turn waits: someone signed out of endue who talks with Codex keeps their
  turn through a dropped connection.
* **Signed out is a reason of its own.** Codex and Claude Code say when nobody is signed in, and
  desk-brain-local turns that into `Unavailable::CodexSignedOut` and `ClaudeSignedOut`. A person who
  chose one of them hears how to sign in to it, in the desk's six languages.
* **Not asked twice.** A program that said nobody is signed in is not asked again in that turn, nor
  by any turn for 30 seconds, the time what `--version` said is already kept.
* **`brain.ask` follows the same rules** as a turn of hers.

### Consequences

* Good, because a new person's first line is answered with the one step that helps, at once.
* Good, because "you're back online" and "another brain answers" are said only when one does.
* Neutral, because the desk's log now holds both facts: who was asked in the chosen brain's place,
  and why it could not answer.
* Bad, because the first turn after 30 seconds starts the signed-out program once more, about a
  second, and `brain.status` names it as answering until then.

### Confirmation

`crates/desk-core/tests/eris_stand_ins.rs`: signed in nowhere, she says at once what fixes the brain
chosen; how to sign in to a chosen program, in each language; a stand-in signed out, refusing, at
its limit, out of reach for a moment or for good; the wait kept by the clock with slow brains; a turn
stopped meanwhile; turns side by side; the log. `tests/brain_ask_fallback.rs`: the same rules for
`brain.ask`.
`crates/desk-brain-local/tests/signed_out.rs`: each program signed out, asked once, and answering
again once someone signs in.

## Pros and Cons of the Options

### Ask each program about its login first

* Good, because no turn would be handed to a program that cannot answer.
* Bad, because a key or a provider of the person's own answers without a login, so the check would
  leave out people whose Codex works today; and it starts one more program for every turn.

### A better line for the last brain's failure

* Good, because it is the smallest change.
* Bad, because the person would be told to sign in to a program they did not choose, last in a chain
  they never see.

## More Information

The order itself is unchanged: the chosen brain, the work brain, the person's order, then endue AI,
Codex, Claude Code and the local model ([ADR 0712](0712-erises-brains-are-connections-with-a-work-brain-and-a-way-back.md)).
