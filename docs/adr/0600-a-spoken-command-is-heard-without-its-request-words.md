---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# A spoken command is heard without its request words, and a screenshot runs without the brain

## Context and Problem Statement

The grammar (ADR 0442) hears a command only as its rule lists it. People rarely say a bare command:
they say "스크린샷 찍어 줘", "can you lock the screen", "画面をロックしてください". Each such line missed
the grammar and the quick path (ADR 0472) and waited on the brain, and a screenshot never ran
without it at all: the catalogue had no row for it, so even the bare word took a model call. How
does the grammar hear the polite forms without a rule per form, and without hearing a command in a
line that is not one?

## Decision Drivers

* The everyday ways of asking for a system command run as fast as the bare command
* No line that is not a command becomes one: dictation, a typed text and a question stay as said
* The six languages behave the same, and the rules stay plain data a test reads
* No model call for the common system acts

## Considered Options

* A rule per polite form in every language
* Fuzzy matching (edit distance) against the rules
* Soften the line: when no command matches the line as said, read it once more without request
  words (`좀`, `줘`, `please`, `bitte`, `ください`, `请`...) and keep the result only if it is a command

## Decision Outcome

Chosen option: "soften the line", because a short list of request words per language covers every
command at once, adds no rule, and never matches what the plain grammar would not match after a
person dropped the same words.

* `crates/desk-spoken/src/soften.rs` holds, per language, words dropped anywhere, words that lead
  a request and words that end one. Korean, Japanese and Chinese strip them as text (no spaces);
  the others strip whole words.
* The grammar parses the line as said first. Only if that is no command does it parse the softened
  line. A softened line that turns out to be dictation (`Type`) is discarded, so "입력 안녕 줘"
  types "안녕 줘"; a softened choice ("두 번째 줘") is kept only when the line as said meant nothing.
* New rules in all six languages for the usual names of the commands already there: screenshot,
  capture, volume, brightness, lock, light and dark mode.
* The catalogue gains `system.screenshot` (to the clipboard), so the quick path runs it.

### Consequences

* Good, because "스크린샷 찍어 줘" and "can you take a screenshot for me" run at once, with no
  network, the same way every time.
* Good, because the tiers do not change: a softened line is the same command with the same tier.
* Bad, because a request word that is also part of a command could be stripped. The line as said
  is always parsed first, so a rule that holds such a word still matches; only a polite form of
  that rule could be lost.
* Bad, because phrasings outside both the rules and the request words still go to the brain until
  the decision step (ADR 0472) is scored.

## More Information

Issue #1259. Amends ADR 0442 ("a grammar hears only what it lists") and ADR 0472 (one more row).
