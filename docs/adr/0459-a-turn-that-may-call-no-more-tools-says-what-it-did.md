---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

# A turn that may call no more tools says what it did

Amends ADR 0089, which ends a turn after 12 tool calls with `TOO_MANY_LINE`.

## Context and Problem Statement

A person's log holds four turns that ended as `too_many_steps`: an ordinary errand can need more than
twelve calls. Eris then says that she went back and forth too many times, and not what she has already
changed. How many calls may a turn make, and how does it end when it may make no more?

## Decision Drivers

* An ordinary errand is finished
* A brain that gets nowhere still ends by itself
* The person knows what was done and what was not

## Considered Options

* Only a higher limit
* A higher limit, and at it one more question to the brain with no tools
* At the limit, an error as the last call's result, and the tools still offered

## Decision Outcome

Chosen option: "a higher limit, and at it one more question to the brain with no tools", because an answer
in words is the only end that says what the calls did, and a brain without tools cannot go on calling them.

* **A turn makes at most 50 calls** (`MAX_STEPS`), four times the old limit. An errand past it is better
  given to a worker (ADR 0445).
* **The same call that fails three times in a row is the last** (`MAX_SAME_FAILURES`): the same tool with
  the same arguments, a call the person did not approve included. A call that works may be made again and
  again: "next slide" is one.
* **Then the brain is asked once more**, in a new turn on the same session that offers no tools. Its message
  says so and repeats the person's line. What it answers is the turn's answer, kept as any other.
* **`TOO_MANY_LINE` stays** for a brain that calls a tool all the same, says nothing or cannot be reached.
  The turn then ends as `too_many_steps`, and never runs again from its start.

Stop ends the turn at every call and during the last answer, as before.

### Consequences

* Good, because a long errand ends with its work done, or with words about it.
* Bad, because a brain that goes wrong in a new way each time now makes up to 50 calls. The person sees each
  hand-off and can stop it.
* Bad, because a brain on this computer reads every result of the turn again at each call, up to 16 kB
  each: a turn of many long results can outgrow a small model before it reaches the limit.

## More Information

`crates/desk-core/src/conversation/attempt.rs` and `eris_lines.rs`; tests in
`crates/desk-core/tests/eris_loop.rs`.
