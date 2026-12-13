---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# The decision model shapes the turn, and her ear hears on the device first

Amends [ADR 0462](0462-a-line-for-eris-takes-the-cheapest-path-first.md) (a line for Eris takes the
cheapest path first) and [ADR 0515](0515-eris-hears-and-speaks-through-endue-ai.md) (Eris hears and
speaks through endue AI).

## Context and Problem Statement

A line for Eris goes down the cheapest path first (ADR 0462): the grammar, the rules, one call to
the decision model, then the brain. When the decision model picks nothing, its answer was thrown
away, though it says which commands the line most likely needs, or that the line is plain talk.
The brain's turn then offered every command a ranking by words found (ADR 0495), up to the turn's
limit, so a needed command could miss the cut and a turn of talk carried every tool's description.
And every spoken turn's audio went to endue AI to be written down while the cloud voice was on,
though the device's own recogniser had already written it. The person asked for judgement that
costs as little as possible: on the device where it can be, and quick tool choice where a model is
asked. Most desks have no small local model that judges well, so the decision model stays the
step between the rules and the brain.

## Decision Drivers

* No new model call: use the answer the decision model already gave
* A turn's tools are the ones its line needs, chosen before the brain is asked
* Nothing of the person's voice leaves the computer when the device heard it
* A wrong guess costs a little time, never an act: what waits for approval is unchanged

## Considered Options

* Keep the decision model's answer for the turn; hear on the device first
* A small local model as a step before the decision model
* Ask the decision model a second question for the turn's tools

## Decision Outcome

Chosen option: "keep the decision model's answer; hear on the device first", because it adds no
call and no download. A local model would be a download most people would not have, and judges
worse than the decision model; a second question would be a second call.

* `desk-intent` `hint`: from an answer that picked nothing, the commands of its likeliest actions
  (probability 0.15 or more, at most four, the chosen one first) and whether it took the line for
  talk with confidence 0.9 or more.
* `core_quick.rs` keeps the hint for the turn; `Core::offer` (now told the turn) offers those
  commands right after the pinned ones, before the ranking's, and a line plainly talk only the
  desk's own two tools (`desk-tools`, `desk-run`), with which the brain finds and runs any command.
  The hint goes when the turn ends.
* `eris/ear-capture.ts`: a spoken line's words are the device's recogniser's. endue AI writes the
  line down only when the device heard no words (a language or a voice it could not take); its
  voice still says her replies while the profile's cloud voice is on.

### Consequences

* Good, because a turn of talk is smaller and quicker, and a needed command is in the turn.
* Good, because a spoken line's audio leaves the computer only when the device heard nothing.
* Bad, because where endue AI's dictation was better than the device's, a line is now heard as the
  device heard it.
* Bad, because a line the decision model took for talk by mistake has the brain look its command up
  first.

### Confirmation

`crates/desk-intent/src/hints.rs` (tests), `crates/desk-core/tests/eris_hints.rs`,
`packages/runtime/src/eris/ear-capture.test.ts`.
