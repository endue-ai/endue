---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A line's language is told by its letters and the desk's own

Amends [ADR 0472](0472-a-short-line-runs-without-the-brain-through-one-catalogue.md), where a short line was Korean or
English, and [ADR 0971](0971-which-control-a-step-means-is-asked-of-the-decision-model.md), where a step was.

## Context and Problem Statement

A short line for Eris is read by the grammar first. What the grammar does not take is asked of the decision model, and
only in a language that was scored: how sure an answer must be is measured on lines of that language. The desk took
every line without Hangul for English. While nothing is scored, nothing came of it. Once English is, a Japanese,
Chinese or French line, and a Russian one too, would be asked about and run by the threshold of English.

The grammar knows the desk's six languages (ADR 0458). Read as English, "音を消して" and "coupe le son" went to the
brain all the same, which takes over four seconds.

How does the desk know which language a line is in?

## Decision Drivers

* A language nobody scored is never asked about
* Nobody waits for it, and no line leaves the computer for it
* A short English line runs at once on every desk, as before

## Considered Options

* Its letters, and the language the desk speaks
* A detector: a small model, or tables of words
* What the recogniser listens in, or the keyboard writes
* Have the decision model say it

## Decision Outcome

Chosen option: "its letters, and the language the desk speaks". A detector is weakest on the lines this is for, two or
three words with an app's English name among them. The recogniser says nothing of a typed line, and a Korean keyboard
writes English as well. The decision model would be asked before anybody knows whether it may be.

* **The letters** (`desk_spoken::languages`, which a line that only presses something was read by already, ADR 0977).
  Hangul is Korean, kana Japanese and Han alone Chinese, or first Japanese on a Japanese desk. Anything else is
  English, or first French or German on a desk that speaks it.
* **The grammar** reads a line in each of these in turn. Eris answers in the one it was read in, for which the
  catalogue's rows and a shortcut's words are now in all six.
* **The decision model** goes by the likeliest one alone (`language_of`), and is asked where that one is scored: about
  a line, about its words while they are still said, about whether a turn did all of it, and about the control a step
  means. A line with a letter that none of the six is written with is `und`, undetermined, and nothing is scored in it.

### Consequences

* Good, because a threshold holds only for lines like the ones it was measured on.
* Good, because a short command in Japanese, Chinese, French and German runs without a model, as it does in Korean and
  English.
* Bad, because an English line on a French or German desk goes to the brain where the grammar does not take it, also
  once English is scored. It may be French.
* Bad, because a Spanish or a Vietnamese line still passes for English: no letter tells them apart. It can run only the
  catalogue's rows, each with the approval it asks of anybody.

### Confirmation

`crates/desk-spoken/src/letters.rs` (each script on every desk, names in other letters, parts of syllables, no letter
at all), `crates/desk-core/tests/quick_languages.rs` (what runs and what is asked, on desks in the six languages),
`crates/desk-core/tests/computer/choose.rs` (a step), `crates/desk-intent/tests/read.rs` and `catalogue.rs` (no pick in a
language without a threshold, the rows' words).
