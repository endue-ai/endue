---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A conversation has a window of its own, and its earlier lines say when they were said

Changes [ADR 0893](0893-long-work-stays-within-its-limits-and-its-window.md) (when a conversation that is at
rest is made shorter, and who waits for that) and
[ADR 0975](0975-eris-reads-one-set-of-rules-and-only-what-holds-for-the-line.md) (what stays of an earlier
line).

## Context and Problem Statement

Eris's conversation goes on for weeks. `desk-brain-local` makes it shorter once it fills half of its model's
window, and endue AI's models state a window of a million tokens: on a desk in daily use the conversation held
130,000 to 220,000 tokens, and nothing of it had ever given way. The model reads all of it anew with each line,
for the tools that come before it differ from line to line, so that no provider's cache holds it. On that desk
the first answer to a line took 4.9 s and the ones after it, which find the conversation in the cache, 2.6 s
(medians); a thousand tokens read anew take about 12 ms.

Nothing in the conversation says when it was said either: Eris told of a failure that was days old as last
night's. How much of a conversation does a line need, what becomes of the rest, and how does she know what is
past?

## Decision Drivers

* A line is answered as fast in the third week as on the first day
* What the next line goes on from is there word for word
* Nobody waits for the upkeep, neither the end of a turn nor the next line
* What was so days ago is not told as so now

## Considered Options

* A window of the conversation's own, smaller than its model's, kept to between the turns
* A smaller window stated for the model
* A new conversation each day, or after a pause
* The conversation kept in the provider's cache from one line to the next

## Decision Outcome

Chosen option: "a window of the conversation's own", because what a line needs of the past does not grow with
what a model could hold, and between two turns there is time to see to it.

* **How much.** Once its turn is over a conversation is held to 64,000 tokens; to 200,000 while one of its last
  three turns worked in a folder (ADR 0892), where the next line goes on from what was just read and changed;
  or to its model's window, when that is smaller. What ADR 0893 does with the model's window is done with this
  one: past half of it older tool results go as digests, the last quarter stays word for word in whole turns,
  and notes in at most an eighth stand in for all before. Within a turn the model's own window counts, as
  before.
* **When.** `Brain::settle(session)` is new and does nothing unless a brain keeps the conversation itself. The
  core calls it on a thread of its own, once the turn has said that it is over and its session is free
  (`conversation/settle.rs`); the local brain makes no room at the end of a turn by itself any more. What the
  person says while the notes are written only adds to the end, so the notes still take the place of the
  beginning they were written on, unless a turn made that shorter meanwhile. The desk's log says what it took,
  as the part `notes`.
* **Notes.** The model writes 200 to 800 words on a talk and 600 to 1,000 on work, the more the more they stand
  in for, and says which day each thing was. When it writes none and the conversation still fits it, nothing
  changes and it is asked again after the next turn; the desk's own list stands in after three times. That list
  now keeps to the notes' share as well: the newest lines and calls, and how many are left out.
* **When it was said.** The brain keeps the time the turn's context gives (`working.now`) with each line, and
  puts it before the line once another one comes: "(Friday 2026-12-25 22:10)". It is among the desk's words of
  that line (`desk_words`), so a Claude Code process that has read the line still knows it (ADR 0486). The line
  of the turn has none, for the time now is in the background right before it. The lead says once what these
  times are for: to look again, or to say when it was. A line kept by an older desk has none, and the lead says
  that it is older than those that do.
* **The same line asked again** by the desk, to have it checked (ADR 0671), has the time of the first: it is no
  turn of its own, and the notes are written from it once. The same words said again later are another line.

### Consequences

* Good, because at most about 32,000 tokens of the conversation are read with a line, in some 0.4 s, however
  long it has gone on; it was all of it, 1.6 to 2.6 s and most of what a line cost.
* Good, because Claude Code and Codex read 120,000 bytes of a conversation at most and lost what came before
  without a word; a talk now stays below that, with notes on the rest.
* Good, because "again", "as before" and "last night" have dates to go by.
* Bad, because a request that reads the whole conversation is made once in some dozens of lines.
* Bad, because of what was said before there is a summary. The words are in the conversation's record on this
  computer, which the person can read and she cannot search yet.
* Bad, because a model on this computer that is at the notes answers the next line after them, as it did when
  the turn waited for them.
* Neutral, because a brain behind `specs/brain` on a server keeps its own conversation and sees to it itself.

### Confirmation

`crates/desk-brain-local/tests/settled.rs`: forty long lines on a model of a million tokens, work in a folder
and the talk after it, lines said while the notes are written, a turn that makes room meanwhile, a model that
writes no notes, is gone or comes back, the time before each earlier line and a conversation an older desk kept.
`src/settle_tests.rs`, `notes_tests.rs` and `desk_words_tests.rs` have the rules one by one.
`crates/desk-core/tests/eris_settle.rs`: neither the turn nor the next line waits, a turn that failed or ran
beside another asks for nothing, and the log. The desk's log shows on any computer what a line's first answer
reads (`answer read … tokens`).

## Pros and Cons of the Options

### A smaller window stated

* Good, because one number does it.
* Bad, because a long turn in a folder would lose what it read an hour ago, though the model holds it and has
  it in the cache.

### A new conversation each day

* Good, because nothing has to be written.
* Bad, because the line after midnight, or after lunch, knows nothing of the one before.

### The provider's cache

* Good, because nothing is left out.
* Bad, because it holds for five minutes, and only behind the same tools; the first line after a pause reads
  all of it anew.
