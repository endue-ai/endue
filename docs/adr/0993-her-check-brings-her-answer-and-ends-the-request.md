---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# Her check brings her answer, and ends the request when no part is missing

Amends [ADR 0671](0671-before-she-says-done-eris-checks-each-part.md) (after the check she answers once more) and
[ADR 0991](0991-her-closing-words-come-with-the-last-act.md) (the argument's name, and its switch). Beside
[ADR 0801](0801-her-end-check-asks-the-decision-model-first.md), which spares the check where the decision model is
sure.

## Context and Problem Statement

Once she did what a request asks, Eris's brain was asked for three more answers: words that had to wait for her check
and were thrown away, the check the desk then asked for, and those words again. In the log of a Mac she never checked
on her own in the five requests that changed something, and this end took 5.5 to 14 seconds of each, where the acts take
some 10 milliseconds. The check is worth having: it catches the part she forgot. How does it cost one answer instead of
three?

## Decision Drivers

* One answer of the brain after the last act
* She never says that something is done which is not, and a part she forgot is still caught
* What she says is written once she has read what every act answered
* A brain that does not follow costs what it did

## Considered Options

* Her answer comes with the check, as an argument, and what she did tells her that it may
* The words she answers first are said, and the check runs after them
* No check of a request with one act
* A smaller model makes the check

## Decision Outcome

Chosen option: "her answer comes with the check", because she writes both from the same results, which are all in by
then. Words said before the check tell of what nobody looked at yet. Leaving the check out is right only where something
else looks: the decision model (ADR 0801), or the window (ADR 0991). A smaller model would have to be given the whole
request with every result, and she would still have to answer.

* **The argument.** For a turn on the person's own line the core offers `desk.eris.check` with `thenSay`
  (`conversation/closing.rs`): her answer to the person. It is the core's own, and the runtime gets the parts alone. The
  words of ADR 0991 come in the same argument now, which was `finalAnswer`: a brain is given a tool's arguments in the
  order of their names, and may write them so, and its words belong after the parts and the steps they tell of.
* **What she did tells her that it may.** The last result of an answer that changed something carries `whenDone`: call
  the check alone, with each part, its evidence and her answer. She reads it once for each such answer, until she
  checks, and not with a call that failed.
* **When the words are said.** The check is the only call of its answer, and it finds no part missing. The turn is then
  over. The brain's conversation keeps the check, its answer and the words (`Brain::end_turn`).
* **A part that is missing** keeps them back once: she does it, and checks again. From the second time on her words are
  said, because they name what could not be done.
* **In any doubt they are not.** The check failed, was given no part or came beside another call: she reads that they
  were not said, and the turn goes on as it did.
* **Where the decision model judges the turn** she is not told. A sure yes costs less than a check. Where it is not sure
  the desk asks her to check, and her answer comes with that.
* **For every brain whose conversation the desk keeps**, and without a measurement first: endue AI's models, Ollama,
  servers of OpenAI's kind, and Claude Code and Codex, which ADR 0991 left out for want of a conversation here. They
  have one: a program that is kept running reads of the end with the next line. ADR 0991 waits for a measurement because
  its words are written before the act is seen. Here the desk says nothing that she did not check.
  `DESK_ENDUE_CLOSING` takes `check`, `on` (with her last act too) and `off` now. `specs/brain` has no such message, and
  such a brain goes on as before.

### Consequences

* Good, because a request that changes something costs two answers of the brain less, each 4.4 seconds in the middle on
  that log, and their tokens.
* Good, because she is led to the check: she no longer writes an answer that is thrown away.
* Bad, because she writes her words before she reads what the check answers. It only counts what she wrote herself, and
  a missing part keeps the words back.
* Bad, because her words come whole once the check is written, and not one after another as she writes them.
* Bad, because such a result is some 30 tokens longer and the check's declaration some 130, which the brain reads from
  its cache after the first answer.
* Neutral, because a request that only reads has no check, before or now.

### Confirmation

`crates/desk-core/src/conversation/closing_tests.rs` (who is offered the argument, a check that finds nothing missing, a
part missing once and twice, answers that say nothing of the parts, a check beside another call or while one still runs,
words far past the length asked for); `crates/desk-core/tests/closing_check.rs` (two answers and no asked check, what
the runtime and the brain get, words before and beside the check, a failed and an empty check, when she is told how it
ends, an act's answer that is text, a list or cut, a brain that is not asked for words, a lease that ran out, a stop,
the check turned off, a line that is not the person's); `crates/desk-core/tests/eris_check_met.rs` (the decision model
sure, unsure and not to be asked); `crates/desk-core/tests/errands_closing.rs` (every errand of the set by a brain that
ends it so); `crates/desk-brain-local/tests/claude_stream.rs` (a kept Claude Code goes on in the same process). How a
real brain follows it is still to be measured (`docs/qa/eris-errands.md`).
