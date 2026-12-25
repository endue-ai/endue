---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# Eris finds what she remembers by its meaning

Amends ADR 0619 (recall by words and a concept table), which set a local embedding model aside, and
the "no embeddings" of ADR 0095 and ADR 0096. The model comes to the computer as ADR 0882's does.

## Context and Problem Statement

A turn carries eight facts at most. Past eight, those that bear on its line are found by its words
and by a table of some thirty groups of Korean and English words. A line said in other words finds
nothing: "점심 먹을 식당 골라 줘" misses "땅콩 알레르기가 있음". Earlier turns are not searched at all: a
turn carries the newest three, so "지난번에 찾아 준 숙소" is lost after three more lines. On made-up
sets in the desk's six languages (`crates/desk-meaning/tests/recall`: 306 facts, 233 lines that mostly
say it in other words), words found a right fact for 55 of the 233 lines, and for none of the Japanese
and Chinese ones. How does Eris find what she remembers when it is said another way, without what
she remembers leaving the computer for it?

## Decision Drivers

* A line finds the fact it is about in any of the six languages, and across them
* What she remembers is read on this computer, and no turn waits for it
* A model the desk may take, small enough to stay in memory, in pure Rust on every system
* The person sees what it is and turns it off or removes it, and that holds

## Considered Options

* A small model on this computer: Bekko Embedding v1 a25m
* Another one: Bekko a8m, multilingual-e5-small, granite-embedding-97m-r2
* A longer table of words
* endue AI makes the vectors

## Decision Outcome

Chosen: Bekko Embedding v1 a25m on this computer, because it found a right fact for 196 of the 233
lines (Korean 69 of 87 where words found 21), its MIT licence and its 137 MB suit a model the desk
takes on its own, and it needs no engine.

| A right fact among eight | ko | en | de | fr | ja | zh | all | an earlier turn |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| words and the table | 21/87 | 16/42 | 11/26 | 7/26 | 0/26 | 0/26 | 55/233 | 6/22 of three |
| with a25m | 69/87 | 39/42 | 24/26 | 17/26 | 23/26 | 24/26 | 196/233 | 19/22 of two |

* **Reading.** `desk-meaning` reads the author's GGUF file (commit and SHA-256 in
  `crates/desk-voice/src/meaning.json`) in pure Rust. The layers stay in memory a byte a number, the
  table of words (104 MB) in the file, read a row at a time: 33 MB in memory, and 20 ms for a line on
  one core of a busy M4 Max. `tests/reference.jsonl` holds the ids and vectors the author's own files
  give, which it is checked against.
* **Facts.** `Memory::recall` puts the first two hits by words first (a name, a number), then the
  closest in meaning, from 0.15 on, then the other hits by words. A lower bound found one line more
  of the 233; with this one a line about none of them carries six facts instead of eight.
  `memory.search` stays a search of words.
* **Earlier turns.** Besides the newest three, a turn carries up to two older ones that bear on its
  line (`Memory::earlier`), from 0.3 on, 200 letters of what was asked and 400 of the answer. A higher
  bound lost turns, and with this one a line about none of them carries one, not two. What was asked
  in the same words more than once goes once, as it went last.
* **When it reads.** Each of the newest 10,000 facts and turns once, on a thread of its own, at rest as
  long as at work, five seconds after the start and as each is kept. A line that comes before goes by
  words. The vectors lie in the memory folder's index, not in the files that are synced; one goes with
  its entry, and never stands for a text or a model it was not made from.
* **How it comes.** The desk takes it on its own (ADR 0882's rules), but only once she remembers more
  than 8 facts or 30 turns: before that a turn carries most of it anyway. Turn off, Remove and Stop
  are a no that holds. What a lost connection leaves is gone on from, and removed with a no. Settings ›
  Advanced › Memories by meaning says what it is and what it does, and shows its licences.
* **What leaves the computer.** Nothing by the model. The brain that answers gets what a turn carries
  as before; new is that up to two older turns go too, and Settings says so.

### Consequences

* Good, because she finds a fact said in other words, or in another language (a Korean fact for 37 of
  42 English lines).
* Good, because the same vectors can tell which facts say one thing, for tidying them later.
* Bad, because the desk downloads 137 MB on its own, and keeps 33 MB in memory while it is on.
* Bad, because the endue desk now has the arithmetic of a model of its own to keep right.
* Bad, because a line that needs a step of thought still misses ("산책 시킬 시간이야?" and the dog's
  name), and French is found less well than the others.
* The sets are made up, and one person's memory will differ. `cargo run -p desk-meaning --release
  --example measure -- model.gguf` measures them again.

### Confirmation

`crates/desk-meaning/tests`, `crates/desk-memory/tests/meaning.rs`,
`crates/desk-core/tests/eris_meaning.rs`, `crates/desk-voice/src/meaning_tests.rs`,
`desktop/desk/shell/src/pinned_model.rs`, `packages/runtime/src/eris/meaning-model.test.ts` and
`settings-ui/eris-kept-model.test.ts`.

## Pros and Cons of the Options

### Another model

* Bekko a8m: three times as fast and 119 MB, but 190 of 233, and 14 of 22 earlier turns.
* multilingual-e5-small (MIT): 182 of 233, 470 MB, and its scores lie so close together that no least
  score tells a line about nothing apart.
* granite-embedding-97m-r2 (Apache-2.0): 200 of 233, but 390 MB, and fewer of the earlier turns.

### A longer table of words

* Good, because nothing is downloaded and each answer can be read in review.
* Bad, because every language needs its own, and nobody writes down every way to say a thing.

### endue AI makes the vectors

* Good, because the computer does nothing.
* Bad, because everything she remembers would leave it, also with a brain that runs on it.

## More Information

`crates/desk-meaning/NOTICE` has the licences and where the model comes from. The way of comparing the
models is `crates/desk-meaning/tests/recall/compare.py`.
