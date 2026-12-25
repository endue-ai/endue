---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A line that begins opens the connections it will be asked on

Amends [ADR 0981](0981-a-turns-requests-go-on-one-connection.md), where a line after a longer quiet still opened a
connection, and [ADR 0800](0800-the-desk-reads-a-line-while-the-person-says-it.md), where `brain.foresee` took a line's
words alone.

## Context and Problem Statement

A connection to endue AI is kept for about two minutes for the brain and for four for the decision model. The first
request after that opens a new one, which is 0.3 of its 0.5 s from Seoul (ADR 0981). For the decision model that is
half of the 600 ms a line waits for it: after a quiet its answer is mostly late, and the line goes to the brain, which
takes over four seconds. The first line of a day pays the most, and it is the one a person judges her speed by.

Saying or typing a line takes the person a second or more, and the desk does nothing meanwhile. How does it use that
time without telling anybody what was not said yet?

## Decision Drivers

* Nothing of a typed line leaves the computer before Enter, and of a spoken one only what ADR 0800 lets go
* Nothing is sent while nobody asks for anything
* Nobody waits for it, and where it fails the line is as fast as before

## Considered Options

* Say that a line begins, and have whom it will be asked of open a connection
* One connection held open for as long as the desk runs
* Read a typed line while it is written, as a spoken one is
* Ask `brain.status` when the talk line opens

## Decision Outcome

Chosen option: "say that a line begins". A connection held open works while nobody asks for anything (ADR 0981).
Reading a typed line early would send words the person may still take back. `brain.status` starts the programs of Codex
and Claude Code, and whoever asks it waits for them.

* **`brain.foresee` without `text`** says that a line begins. The core answers at once (`asked: false`) and has Eris's
  brain and the decision model each open a connection, on a thread of their own.
* **When.** The person starts a spoken line (her name, a click, her shortcut), before her ear is open. The first words
  come of one she kept listening for, or of the line after an answer, unless a line began within the minute. The talk
  line opens. The island's field takes the keys (`{ "act": "type" }` from the shell). A line of hands-free use that
  nobody asked her to hear says nothing of itself: a television would have the desk call endue AI all day.
* **The brain** (`Brain::ready`). One that is asked over a network lists its models, at most once a minute. The first
  turn needs that list anyway, and the connection it came on serves the next request. Codex, Claude Code and Ollama
  open nothing.
* **The list itself** is never asked for while nobody is signed in, and one that was refused is not asked for again by
  the turn that follows within the minute. A turn asked for it at every count of what still fits, six times in one that
  was answered at once, before Codex or Claude Code got the line.
* **The decision model** (`Decide::ready`), where the quick path or a step would ask it now and at least one language
  is scored. A HEAD to the relay, with no token. The relay answers its POST alone, so the HEAD is refused, and the
  refusal leaves the connection open all the same. It goes out also while a connection is kept: when the other end is
  gone without a word, the HEAD finds out, and the question opens a new one.

### Consequences

* Good, because the first answer after a quiet comes about 0.3 s sooner. The first line after the desk starts does not
  wait for the list of models either.
* Good, because the decision model's answer comes in time after a quiet of any length, where the person took half a
  second over the line.
* Bad, because endue AI learns that a line began, also where none is sent: when, from which address and, by the brain's
  list, whose. Before, it learned that with the line.
* Bad, because a talk line that is opened and closed costs two small requests.
* Neutral: the 0.3 s are reckoned from ADR 0981's measurements, not taken on a whole turn.

### Confirmation

`crates/desk-core/tests/line_begins.rs` (both readied and neither asked, nobody waiting, who is left alone),
`crates/desk-platform/tests/decisions_ready.rs` (the question on the HEAD's connection, its headers, a connection closed
or lost), `crates/desk-brain-local/tests/ready.rs` (the list once a minute, signed out, refused, gone),
`crates/desk-brain-endue/src/tls_tests.rs` (a request on the list's connection),
`packages/runtime/src/eris/talk.foresee.test.ts` (when a spoken line begins), `shell/typed-line.test.ts` and
`eris/hud-typed.test.ts` (the talk line and the island).
