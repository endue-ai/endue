---
status: accepted
date: 2026-12-21
decision-makers: Team endue
---

# The desk counts how often the final words change a spoken line, before a line goes without them

Amends [ADR 0611](0611-she-answers-within-a-second-of-the-last-word.md) (she answers within a
second of the last word), and issue 1651's `QUICK_FINAL_MS`.

## Context and Problem Statement

When a spoken line ends, the on-device recogniser still owes its final words. Since issue 1651 a
line with words so far waits for them at most `QUICK_FINAL_MS` (300 ms): the words that stood
through the pause that ended the line are usually the line, and the final ones mostly add
punctuation and capitals. That wait comes before anything else in the turn, so it can add 300 ms
to every spoken turn.

A line could go on the words that stood, and be sent again when the final words differ. But
before a line reaches the brain, the desk's own answerers may already act on it (a "yes" to an
approval, "stop everything", "stop task 2"). A line sent to the brain may run a tool. Neither
waits, and `brain.stop` ends a turn but undoes nothing. Holding them until the final words come
needs a hold in the core for a turn's tool runs, and answerers that tell what a line is apart from
doing it. Nobody knows yet how often the final words change what was said, so nobody knows what
going early would save, or what it would risk.

## Decision Drivers

* Nothing acts on words the person did not say
* The numbers come first: how often the final words change a line, on this computer
* The person can see them

## Considered Options

* Count how often the final words change what stood, and keep the wait
* Go on the words that stood, and send the line again when the final words differ
* Go on the words that stood while this computer's final words rarely change them
* A shorter fixed wait

## Decision Outcome

Chosen option: "count how often the final words change what stood, and keep the wait". It is the
only option that acts on nothing unsaid today. The count it keeps is the number a later change
needs.

* `final-words.ts` compares the final words with the words that stood when the line closed. Case,
  punctuation and spacing are ignored (`sameWords`, after NFKC). A final with no words, after
  words that stood, counts as a change.
* The ear (`ear-capture.ts`) keeps the comparison when the line's first final words come after it
  closed. This includes final words that came after the line went on without them. Final words
  heard before the close, or a line with no words standing, compare nothing. The ears that leave
  her words or a cut-in's words out (`pastHer`, `past`) pass the comparison through.
* The turn's times carry it (`Measured.final`), and Eris's log keeps it with them (`latency.ts`,
  the last 20 spoken turns, on this computer only). Settings › Eris voice › Response time shows
  how many of those lines the final words changed.
* The wait stays as it was: `QUICK_FINAL_MS` with words so far, `FINAL_WORDS_MS` with none.

A line may go without waiting once these hold. Until then the rule is only written down:

1. Over at least 10 kept lines, at most one in twenty had its final words change it.
2. Whatever the line would set off waits until its final words come or `QUICK_FINAL_MS` passes:
   the desk's own answerers, the brain's tool runs and her first sentence. When the final words
   differ, the early request is dropped and the final words go instead. The hold belongs in the
   core, as one mechanism, which a turn started before the decision model answers needs too (the
   seventh step of the same plan).
3. A brain that runs tools on its own side, where the desk cannot hold them (Codex, Claude Code),
   never goes early.

### Consequences

* Good, because nothing acts on words the person did not say. Every turn still waits as it did.
* Good, because how often the final words change a line is known per computer, and the person can
  see it.
* Bad, because no turn is faster yet: the up to 300 ms wait stays until the hold exists.
* Neutral, because the log keeps one more field per turn, `"same"` or `"changed"`. It is never the
  words.

## Pros and Cons of the Options

### Go on the words that stood, and send the line again when the final words differ

* Good, because no turn waits for its final words.
* Bad, because the desk's answerers and the brain's tools may act on the first line before the
  second is sent, and nothing takes that back.

### Go on the words that stood while this computer's final words rarely change them

* Good, because it saves the wait where the recogniser is reliable.
* Bad, because without a hold, the one line in twenty whose final words differ is already acting.
  It is the later step, once the hold exists.

### A shorter fixed wait

* Good, because it is one number.
* Bad, because no measurement says which number. It would cut off the final words of a slow
  recogniser everywhere, and still wait for a fast one.

## More Information

The plan's sixth step: "Start on interim words". The count stays on this computer, in the log
Settings reads, and is never sent.
