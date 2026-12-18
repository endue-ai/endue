---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# A decision call outlives the desk's wait and keeps its connection

Amends [ADR 0798](0798-a-decision-reaches-the-desk-within-six-tenths-of-a-second.md) (a decision
reaches the desk within six tenths of a second).

## Context and Problem Statement

The relay now runs on endue AI's development platform, and was measured from a desk's network in
Seoul, whose requests reach the platform through a point of presence on the US west coast:

* The model's own time: 61 ms at the median, 155 ms at the 90th percentile (56 lines).
* A round trip on a warm connection, as a browser keeps one: 357 ms at the median, 452 ms at the
  90th percentile; 54 of 56 within 600 ms.
* A new connection: TCP 0.14 s, TLS done at 0.29 to 0.32 s, the first byte at 0.52 to 0.84 s.

The desk's client gave each call the desk's whole wait, 600 ms. A call that missed it was cut off
mid-answer and its connection dropped, and the desk's HTTP pool keeps an idle connection only 15 s,
so nearly every line opened a new connection and missed the wait again: scoring through the desk's
own client, all 52 examples timed out and none was decided.

An endue AI that does not serve the relay (production until its next release) answers 404, which
the desk took as a failure and asked again on every line, the person waiting each time.

## Decision Drivers

* A line's decision rides a warm connection whenever the person has spoken in the last moments
* The desk still never waits more than 600 ms before the brain hears the line
* Scoring measures what the model picks, not how far away it is

## Considered Options

* Keep one 600 ms limit for the wait and the call
* Raise the desk's wait to about a second
* Wait 600 ms, but let the call run on to its end so its connection stays warm

## Decision Outcome

Chosen option: "wait 600 ms, let the call run on", because a warm connection fits the wait with
room to spare and the desk's wait, the time before the brain hears the line, does not grow.

* `desk-intent`: `ask_within(decide, request, wait)` asks on a thread of its own and waits `wait`
  at most (`Asked::Came` or `Asked::Late`); the call runs on to its end. The quick path's step three
  and her end check (ADR 0801) ask through it with the 600 ms deadline. The line read while it is
  said (ADR 0800) already asks on a thread, and is what warms the connection before the line ends.
* `desk-platform`: a call runs up to `DECISION_HOLD` (3 s), not `DECISION_WAIT`;
  `decide_within(request, wait)` gives another limit, which scoring uses (5 s per example, each
  example's time and how many came within 600 ms printed beside the thresholds).
* A 404 from the relay reads as undecided `unserved`; the desk then asks no model for ten minutes,
  so the lines go straight to the brain, and asks again on its own after that.

### Consequences

* Good, because after the first words of a spoken line, its decision comes in about 0.36 s.
* Good, because a production endue AI without the relay costs a line nothing but the first 404 every
  ten minutes.
* Bad, because a typed line after more than 15 s of quiet still opens a new connection and usually
  goes to the brain; reading typed lines ahead, or a longer idle time, is left for later.
* Bad, because a late call keeps a thread for up to 3 s; at most one a line and one for the check.
* Neutral: the 600 ms wait, and the relay's 500 ms for the model, stay as ADR 0798 set them.

### Confirmation

`crates/desk-intent/tests/within.rs`: an answer in time comes, a late one is not waited for and its
call still ends. `crates/desk-platform/tests/decisions.rs`: a call runs past 600 ms and its answer
lands, a call given 600 ms gives up then and says so in milliseconds, and a 404 is `unserved`.
`crates/desk-core/tests/quick_line.rs`: a late answer sends the line to the brain at the deadline,
and after `unserved` the next line asks no model.
