---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris keeps what the person corrects and finds it by meaning

Builds on ADR 0095 (memory on this computer), ADR 0096 (memory in every turn), ADR 0464 (her
approval level) and ADR 0616 (her character rides in the turn's context).

## Context and Problem Statement

Eris keeps a fact only when the brain decides on its own to call `desk-remember`; nothing tells it
to keep a correction or a preference. Past eight facts, a turn carries those memory's search finds,
and search matches words by their first letters: "의존성 추가해 줘" never finds "Prefers pnpm over
npm", and a Korean line never finds an English fact. So "아니, 그 폴더 말고 Downloads" has to be said
again next time. How does she keep what the person corrects, find it again when the next line says
the same thing in other words or another language, and let the person keep or drop a fact by
saying so, without a model to download and without the person's data leaving this computer?

## Decision Drivers

* Every brain keeps corrections the same way, as one fact in the person's words, and says so
* Recall works across Korean and English, offline, the same way every time, and reads in review
* "기억해: …" always keeps, at any approval level: the person's own line is their act
* "그거 잊어" drops the fact just kept, and nothing older by mistake
* memory.search on the bridge keeps its meaning: words, for the Memory app's search box

## Considered Options

* A rule in her character, a concept table for recall, and the person's two lines on the quick path
* A local embedding model for recall
* Leave recall to the brain: send every fact with every turn

## Decision Outcome

Chosen option: "a rule, a concept table and two lines", because it needs nothing new on the
computer, behaves the same on every run, and each part can be read and tested on its own.

* **The rule.** On a desk that keeps memory, every turn's context carries one more character fact,
  `desk.eris.memory` (`eris_persona.rs`): keep a correction or a stated preference with
  desk-remember as one short fact in the person's words, say so in a few words ("기억해 둘게요"),
  never keep a secret, and follow the facts given without asking again. At `important`, the
  default level, such a fact is kept without a card; at `every` it waits (ADR 0464, unchanged).
* **Recall.** `Memory::recall(line, kind, limit)` in desk-memory answers search's hits first, then
  the entries that name what the line names in other words. `concepts.rs` holds about thirty
  groups of Korean and English words that mean one thing to an assistant (package managers,
  folders, meetings, mail, browsers, editors, music, notifications, answer length, language...).
  A line that names a word of a group searches for the group's other words: a Latin word matched
  whole, its plural written out ("call" is not "called"); a Korean word anywhere in the line and at
  the start of a word in memory, with or without its spaces, since particles join it ("폴더를").
  No word is one Korean syllable or in two groups (a test holds both). Turns use recall past eight
  facts (`eris_context.rs`); memory.search stays a word search.
* **The person's lines.** On the quick path, before shortcuts (`eris_keep.rs`, `core_quick.rs`):
  a line that opens with "기억해" / "remember" (and their polite forms) and then a colon, comma or
  full stop keeps the rest as the person's fact, with no card and no brain turn, and she says
  "기억해 둘게요" / "I'll remember that". "그거 잊어" (그건, 방금 거, 잊어버려...) and "forget that/it"
  forget the fact kept or edited last when that was in the last 15 minutes, and she names it;
  otherwise the brain hears the line. A line without the mark ("…기억해 둬") stays the brain's,
  which keeps it under the rule.
* **Errands.** The errand format gains `before`, turns of an earlier conversation followed by
  `brain.conversations.new`, and the check `knew` (the turn's context held a fact with these
  words). `memory-correction-pnpm`, `memory-correction-folder` and `memory-keep-colon` measure a
  correction reaching the next conversation, for the scripted brain and for `just eval-eris`.

### Consequences

* Good, because a correction said once reaches the next conversation whichever brain answers.
* Good, because the person can always keep or drop a fact by saying so, even at `every`.
* Good, because recall needs no download, no GPU and no network, and gives the same facts each time.
* Bad, because the table knows only the words it holds: a preference outside every group is still
  found by its words alone, and a word with two meanings ("통화" is a call and a currency) can pull
  a fact that does not bear on the line. A wrong pull costs one fact of eight in the context.
* Bad, because "기억해, …" at the start of a line keeps even when the person meant "remember?":
  she says she kept it, and "그거 잊어" drops it.
* Bad, because the rule trusts the brain to tell a lasting preference from a one-off.

## Pros and Cons of the Options

### A local embedding model

* Good, because it finds meanings no table lists.
* Bad, because it is a model to ship or download per platform, warm up and keep in memory, for
  the few lines that pass eight facts, and its answers drift with the model.
* Left for when memory joins endue AI, which can embed on its side.

### Send every fact with every turn

* Good, because nothing is missed.
* Bad, because the context grows with every fact, on every brain, small local models first.

## More Information

`crates/desk-memory/src/concepts.rs`, `recall.rs`; `crates/desk-core/src/eris_keep.rs`,
`eris_persona.rs`, `eris_context.rs`, `core_quick.rs`, `core_memory.rs`; tests in
`crates/desk-memory/tests/recall.rs`, `crates/desk-core/tests/eris_corrections.rs` and the errands
(`docs/qa/eris-errands.md`).
