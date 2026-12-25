---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# A decision reaches the desk within six tenths of a second

Amends [ADR 0462](0462-a-line-for-eris-takes-the-cheapest-path-first.md) (a line for Eris takes the
cheapest path first). First phase of making Eris decide as the person speaks.

## Context and Problem Statement

Step three of a line's quick path asks endue AI's decision model which of the desk's choices the
line means (ADR 0462). It has never run: endue AI serves no relay yet, and `thresholds.json` holds
none, so every line goes to the brain. The desk would wait 1.2 s for an answer, longer than a
spoken reply should take to start, and the contract allows four questions about the line alone.
The next phases ask more of one call: at the line's end what the line asks, which way it goes and
how deep it is, all at once; while the person speaks whether the line is finished; and in her loop
whether the work done met the request, which needs what was done beside the line.

The provider's decision models answer in about 0.1 to 0.35 s (the median and the 95th percentile
the provider reports for the model endue AI uses).

## Decision Drivers

* An answer in time for the first words of a reply
* One call answers everything a phase needs to know about a line
* endue AI builds the relay once, for all four phases

## Considered Options

* Keep 1.2 s, four questions, the line alone
* 0.6 s at the desk, 0.5 s for the model at the relay, up to eight questions and a short context
* Call the provider from the desk with a key of its own

## Decision Outcome

Chosen option: "0.6 s at the desk, 0.5 s for the model, eight questions and a context", because
the model's own time fits in 0.5 s with room to spare, the way to the relay and back fits in the
rest, and a slower answer would only delay a brain turn that could have started.

* Contract (`specs/platform/v0/decisions.openapi.yaml`): one to eight questions; an optional
  `context`, at most 2000 characters, says what the desk did for the person's own line when a
  question checks that work, and the platform never logs it; the platform gives the model at most
  500 ms. A request without `context` is the one ADR 0462 described.
* Desk: `DECISION_WAIT` (the call) and `DEADLINE` (reading the answer) are 600 ms. A later answer
  is the `Late` reason, and the line goes to the brain as before.
* The provider's key stays with endue AI: the desk holds no key, and the account's notice and rate
  still decide whether a line is asked at all.
* Thresholds stay null until endue AI serves the relay; then a signed-in run of `score_decisions`
  writes them per language, as ADR 0462 says.

### Consequences

* Good, because a decided line can act before a brain turn would have said its first word.
* Good, because the later phases need no new relay.
* Bad, because a slow network gives up more often; each give-up costs at most 0.6 s and the brain
  answers as it does today.
* Neutral: the 600 ms is a first figure. The scoring run prints how long every example took, and
  the figure is set again from those times.

### Confirmation

`crates/desk-platform/tests/decisions.rs` checks eight questions and a context against the contract,
a ninth question and a longer context against it, and the 0.6 s wait;
`crates/desk-intent/tests/read.rs` reads an answer later than 0.6 s as `Late`.
