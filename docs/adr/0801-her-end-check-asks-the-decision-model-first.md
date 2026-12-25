---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# Her end check asks the decision model first

Amends [ADR 0671](0671-before-she-says-done-eris-checks-each-part.md) (before she says done, Eris
checks each part). Fourth phase of making Eris decide as the person speaks, after
[ADR 0800](0800-the-desk-reads-a-line-while-the-person-says-it.md).

## Context and Problem Statement

Once a call of her turn changes something, her words are held until she calls the check; a brain
that answers without checking is asked once more, in the same session with the same tools, to
check each part (ADR 0671). That is a whole turn of the brain: a few seconds on endue AI, 5 to 13 s
on a local agent (measured on 12-17), even when what she did is plainly all the person asked
("장보기 노트에 우유 넣어 줘", one append that answered done). The decision model can read the
line, the commands the turn ran and her answer in well under a second.

## Decision Drivers

* Her answer to a request she plainly did comes without a second brain turn
* A request with a part left, a failed command or a doubt is still checked by the brain
* One call, and only where the quick path asks the model

## Considered Options

* Keep asking the brain every time
* Ask the decision model first, one question with the work as context, and skip the brain's check
  only on a sure yes
* Skip the check for lines the decision model held light (`depth`, ADR 0799)

## Decision Outcome

Chosen option: "ask the decision model first", because it keeps the check for every request the
model has any doubt about and costs one decision where it would have cost a brain turn.

* `desk-intent`: `met_request(line, steps, answer)` asks one question, `met` (`yes`: every part
  done, the commands it needs ran without failing and the answer says so; `no`: a part not done, a
  command failed or not run, or the answer says something is left, needs the person or went
  wrong). The `context` names the turn's last 20 commands in order, each done or failed, then her
  answer, at most 2,000 characters (ADR 0798). `met(decision)` reads it.
* `desk-core`: when the check is due, the loop asks `Tools::met` first. The core asks only for the
  person's own line (brain.say from the runtime) and only where the quick path would ask the model
  (`quick_asker`: signed in, endue AI's brain, a scored language). At `MET_SURE` (0.9) or more her
  held words go as she said them and the turn ends; otherwise the brain is asked to check, as
  before. The time is the turn's `met` part; the log keeps how sure it was and how long it took,
  never the line or the answer.
* Depth is not used to skip the check: a light request can still miss its one part.
* 0.9 is a first figure until the scoring run records `met`.

### Consequences

* Good, because a request she plainly did is answered a whole brain turn sooner.
* Good, because the brain's check stays for everything the model doubts, and for agents' runs.
* Bad, because a wrong sure yes lets her words go unchecked, as a brain that checked on its own
  might; the commands' own failures are in the context, so a failed command is a clear no.
* Bad, because a request that is checked anyway waits up to one more decision first (at most
  600 ms, usually far less than the check itself).
* Neutral: until thresholds are scored (ADR 0798) the model is not asked and every check runs.

### Confirmation

`crates/desk-core/tests/eris_check_met.rs`: a request the model is sure was met ends without the
check turn, her first words said, and the model was asked once with the commands and her answer as
context; one it is not sure of is checked once, as before. `crates/desk-core/tests/eris_check.rs`
still passes. `crates/desk-intent/tests/met.rs` checks the question, the context's limit and the
reading.
