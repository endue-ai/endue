---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A model on this computer reads what the person says of themself, once it has passed an exam

Amends ADR 0487: the window of Eris's brain on Ollama.

## Context and Problem Statement

Eris keeps a fact when she is asked to. What the person says in passing ("나 이제 커피 끊었어, 카페 추천할 때 차 종류
많은 데로") leaves a turn in her record and no fact, a fact told twice stays twice, and one that is no longer
so stays too. Only a model can tell what a line says that lasts, and it would read every line, every day. One
on this computer costs no credits and sends nothing away. But those that fit beside a person's programs make
things up: from "open Firefox and find a florist" they learn that the person uses Firefox. What may such a
model write into her memory, and which one may?

## Decision Drivers

* No line leaves the computer for the upkeep of the memory
* A fact that is not so is worse than one not learned, and a fact of the person's that is gone is as bad
* The same in the desk's six languages
* A computer with 16 GB is no worse off, and the model is out of the memory when it is done

## Considered Options

* A model on this computer that answers small questions, checked by code, and only after an exam
* The same model, given the day and the memory to write anew
* endue AI's models
* Whatever model the person has, with undo for what it got wrong

## Decision Outcome

Chosen: small questions, checks and an exam, because each answer can be held against the words it came from
and no model has to be trusted beforehand. `crates/desk-tidy` asks and checks; ADR 1007 says when it runs and
what is kept.

* **Three questions**, each answered as JSON by a schema, at temperature 0 and without thinking first. What
  in this one line is true of the person and lasts (`learn`)? Does the line say this note, and does it go on
  for months (`holds`), asked of each note alone? How does a new note go with an old one: the same, in its
  place, or both (`meet`), asked in both orders, and only two like answers count? The reason comes before the
  verdict in every answer, and the examples are in the line's own language: small models copy those more than
  they follow the rules.
* **Checks by code.** What is quoted, pasted, dictated for somebody else ("Email Dana: …") or names a password
  is never read. A note has to rest on words that stand in the line, in the line's script, with no "today" and
  no name the line does not have (`grounds.rs`), no number but those it says in digits or in words, each read
  whole (`numbers.rs`), and no "don't" told as a wish (`wants.rs`). Before two notes are compared by their
  words the model says whose each one is, and where it names two people both stay, whatever it says next:
  "Junho has a nut allergy" never takes the place of "I have a nut allergy" (`whose.rs`).
* **An exam.** 165 made-up lines and 95 pairs of notes in the six languages. A model passes in a language
  where at most one question in twenty teaches what is not so, one in twenty loses what was said, one in
  twenty has no answer, and half of the facts are found. One that did not pass writes nothing. The exam is
  taken again when the model's files or the questions change (`mark()`).
* **One question of Ollama** (`desk_brain_local::OllamaOnce`), in a window of 8,192 tokens. A flag ends it
  within 50 ms and closes the connection, so that Ollama stops as well. The model leaves the memory after the
  last question, unless somebody else had it there. Ollama's engine on Apple silicon (MLX) keeps every
  question it was asked, so a model that takes half as much again as at first is loaded anew.
* **Eris's own brain on Ollama** asks for 32,768 tokens instead of 8,192, and for 65,536 from 32 GB of
  memory on: her first request with her rules and the desk's tools is some 22,000.

The models, on an M4 Max with 64 GB and Ollama 0.40.25: the facts found of 84, the lines of 165 that taught
what is not so or is of no use, and the pairs of 95 told right and lost.

| Model | Passes in | Facts | Not so | Pairs right, lost | Memory | Whole exam |
| --- | --- | --- | --- | --- | --- | --- |
| gemma4:12b-it-qat | all six | 84 | 1 | 95, 0 | 10 GB | 886 s |
| gemma4:12b | all six | 84 | 0 | 95, 0 | 7.7 to 20.9 GB | 561 s |
| gemma4:e4b-it-qat | all but en | 77 | 1 | 90, 1 | 7 GB | 198 s |
| gemma4:e4b | all six | 78 | 1 | 91, 0 | 9.3 to 14.4 GB | 107 s |

The one line is the same for the three: asked why the Wi-Fi at home drops, they note that there is one, or
that it drops. Three more took an earlier exam of 98 lines, 45 facts and 50 pairs and failed: granite4.2:8b in
ko and ja (1 not so, 2 lost), qwen3.5:9b in ko (4 not so) and qwen3.5:4b in all six (7 not so).

These lines were there while the questions and the checks were written. Another 70 lines and 39 pairs were
made when both were done and asked once. gemma4:12b-it-qat found 35 of the 37 facts in them and told all
pairs right, gemma4:e4b 34 with 1 lost, gemma4:e4b-it-qat 29 with 1 lost, and no note was untrue of anybody.
That is how they do on words nobody had seen. Three faults of the checks came out by it (a number said in
words, a reason beside a "don't", German told as English) and were mended, and the set is part of the exam
since.

The desk names these four, in this order, each from the memory on where it has room beside a person's
programs: 24 GB for the first, 48 for the second, 16 for the third, 24 for the last. The two `-it-qat` ones
kept their size at work, the other two grew.

### Consequences

* Good, because a line costs nothing and stays on the computer, and what a note rests on can be shown.
* Good, because another model needs no release: whatever Ollama holds may take the exam.
* Bad, because a computer with 16 GB has a model for five of the six languages: the one that fits fails in
  English.
* Bad, because a model that passes still misses some of what is said, and one that fails is told to the
  person as no use here.
* Bad, because the exam takes some minutes of the computer before the first line is read.
* Bad, because the lines are made up, and a person's own are not.

### Confirmation

`cargo test -p desk-tidy -p desk-brain-local -p desk-brain-endue`: the checks with the answers models really
gave, the exam's own marks, a stopped question, a model somebody else uses and one that grows. The numbers
come again with `cargo run --release -p desk-tidy --example score -- MODEL`.

## Pros and Cons of the Options

### The day and the memory written anew by one request

* Good, because it is one question instead of hundreds.
* Bad, because a small model leaves out what it does not repeat: what is gone nobody sees.

### endue AI's models

* Good, because they are better readers.
* Bad, because every line the person says would be sent a second time, each day, for credits.

### Whatever model the person has, with undo

* Good, because it needs no exam.
* Bad, because the person would have to find what is not so: of 98 lines qwen3.5:4b taught seven such notes.

## More Information

The words of both sets are in `crates/desk-tidy/exam/`, with how they are marked.
