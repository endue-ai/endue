---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# A turn stays within its model's window: stated windows, cut answers, digests and folded turns

## Context and Problem Statement

ADR 0459 recorded a cost: a brain on this computer reads every result of the turn again at each
call, up to 16 kB each (and Ollama's results were not cut at all), so a turn of many long results
can outgrow a small model before it reaches the 50-call limit. Nothing shortened an old result,
and nothing folded an old conversation (#1113, ED-14 of #1094). How does an errand with many long
results end by finishing, and not by outgrowing its model?

## Decision Drivers

* The core only knows what a brain tells it: the brain contract is the one way between them
* The person's line and the newest result are what the next step rests on: never shortened
* Memory's episodes (ADR 0096) stay the record; only what the model reads is shortened
* No tokenizer per model in the desk

## Considered Options

* Keep 16 kB per result and the 50-call limit (ADR 0459)
* Cut harder in the core only, the same for every brain
* Each brain states its window; the core caps answers by it, and the brain that keeps the
  conversation digests old results and folds old turns

## Decision Outcome

Chosen option: each brain states its window, because only the brain knows its model, and only
the brain that keeps the conversation can change what the model rereads.

* **The contract.** `SessionCapabilities.window` (`specs/brain/v0`, optional, at least 1,024): how
  many tokens one call to the brain's model holds, what it is sent and its answer together.
  Absent, the brain does not say. The local brain states the smaller of the model's context
  length (Ollama's `/api/show`) and the `num_ctx` it sends with every request
  (`LocalBrainOptions::with_window`, 8,192 by default); Claude Code and Codex state 200,000.
* **The core** (`conversation/window.rs`) caps each command answer at an eighth of half the
  window, at 3 bytes a token: at least 2,000 and at most 16,000 bytes (16,000 without a window).
  An answer past the cap is cut at the last line end within it (JSON laid out on lines first)
  and ends with a line saying how many bytes were left out and how to read them; a command whose
  arguments hold an integer `from`, `offset`, `skip` or `start` is named with that argument.
* **The local brain** (`desk-brain-local/src/window.rs`) sends at most three quarters of the
  window. Past that, the oldest tool results but the newest go, one at a time, as digests: the
  command, its arguments, whether it worked, its first three lines, and "Call it again to read it
  in full". The person's line is never touched. After a turn ends, a kept conversation past half
  the window is folded: the model writes a short summary of the turns before the last, without
  tools, and it stands in for them as one line of the person's and the model's "Noted.". A model
  that cannot write it leaves the conversation as it was. endue AI keeps its own conversation;
  it only states its window.

### Consequences

* Good, because a turn on a small model keeps every result it reads within the window: the
  fixture turn of `tests/window.rs` on a 2,048-token window sends at most 4,608 bytes at its
  last call, against 6,000 bytes of results alone before.
* Good, because a cut answer says how much is left and how to get it, so the model can page on
  instead of guessing.
* Bad, because a digested result is read again by calling it again; an errand that needs many
  old results at once makes more calls.
* Bad, because folding asks the model once more after a long turn, on this computer.
* Bad, because the estimate of 3 bytes a token is coarse: it errs on the safe side for English and
  Korean and may waste a little of a large window.
* Neutral, because digesting changes earlier messages, so a kept Claude Code process (ADR 0486)
  starts again from the transcript the first time it happens in a turn.

### Measurement

| Run | Where | Result |
| --- | --- | --- |
| Fixture turn, 4 results of 1.8 kB, 2,048-token window | this container (`tests/window.rs`) | last call within 4,608 bytes; results 1 to 3 digested as needed, result 4 and the person's line whole |
| One answer of 24,000 bytes, 4,096-token window | this container (`tests/eris_window.rs`) | cut at a line end at 2,000 bytes or less, with the bytes left named |
| Errand set, one small model on Ollama, before and after | still to be recorded | this container cannot download Ollama or a model; run `just eval-eris local:<model>` with a small model on `main` before and after this change |

## More Information

* Amended by ADR 1008: Eris's brain on Ollama asks for a window of 32,768 tokens, and of 65,536 on a computer
  with 32 GB of memory or more, since her first request alone is some 22,000
* ADR 0459: the 50-call limit and the cost this answers
* ADR 0466: pictures, which are lifted out of an answer before it is cut
* ADR 0486: the kept Claude Code process
* Tests: `crates/desk-core/tests/eris_window.rs`, `crates/desk-brain-local/tests/window.rs`
