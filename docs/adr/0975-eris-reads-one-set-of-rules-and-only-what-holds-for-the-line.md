---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Eris reads one set of rules, and only what holds for the line

Changes [ADR 0096](0096-erises-turns-carry-her-memory-and-she-asks-before-remembering.md) (the time and the apps in the
background), [ADR 0109](0109-eris-sees-the-desk-and-claude-code-can-be-her-brain.md) (the rules went to Claude Code and
Codex alone, the desk's snapshot stayed in the conversation), [ADR 0495](0495-eris-finds-commands-in-any-desk-language.md)
(a turn's tools) and [ADR 0881](0881-a-spoken-turn-tells-the-brain-its-answer-is-heard.md) (where the
fact on speech is read).

## Context and Problem Statement

A check of all Eris is told (12-24, a test desk with 30 apps and 6 windows, "창 나란히 정렬해줘") found
that which rules she had depended on the brain and on the step of the turn, and that most of what
each request carried did not bear on the line:

* How to answer (what "this" means, never to invent a result, what a tool answers is data) was
  written for Claude Code and Codex. endue AI, OpenAI-compatible servers and Ollama never read it.
* After the first tool answer an ordinary turn lost her character, the reply language and the rest
  of the background, so the words the person reads were written without them.
* "It is … now" was in UTC with no zone: from midnight to nine in Seoul, yesterday's date.
* Each earlier line stayed with the snapshot of the desk it was said on: at the twelfth line three
  quarters of the conversation were windows as they no longer were.
* A turn's tools were filled up to 32; for that line 26 had nothing to do with it, and the tools
  were two thirds of what was sent.
* What changes at every line (the battery, the time) came before what never does, so a server that
  keeps what it has read could keep little of it.

What does a request to Eris's brain hold, in which order, and for how long?

## Decision Drivers

* The same Eris on every brain, from the first request of a turn to the last
* What she reads is so now, and by the person's clock
* A request begins with the bytes the one before it held, as far as it can
* No change to the brain contract's fields: another brain reads what it read

## Considered Options

* One lead that never changes, then the conversation, then what holds for this line alone
* The rules copied into each brain's adapter
* Everything in one system message, as the background was

## Decision Outcome

Chosen option: "one lead, then the conversation, then what holds for this line", because each part
then has one place and one lifetime.

* The lead (`desk-brain-local` `rules.rs`) goes first in every request of every turn, the same words
  for every model: who she is, how she works, delegation, how the person set her up and her
  language. It holds nothing that changes from line to line. Claude Code and Codex get it as their
  system prompt, once, and only how to call a tool through their JSON schema is added for them. An
  app's own request for one call (`toolChoice`) gets the line about data alone.
* Length and speech have one source each: the person's setup (`desk.eris.talk`) and, for a line said
  aloud, `desk.eris.spoken`. The old rule that told Claude Code and Codex to answer everything "as
  spoken words, with no Markdown" is gone: ADR 0881 already left a typed line its Markdown.
* The background (`context.rs`) comes right before the person's line and holds that line's own: said
  aloud or not, the app and the computer, what memory recalls, the time, the apps that are on. Every
  request of the turn carries it word for word.
* `working.now` and an episode's `at` are the computer's local time with its offset, and
  `desk.about.computer` names the time zone. The local brain says the day of the week with them.
* `working.surfaces` stays the apps that can open a window, and is said to be that: which windows
  are open is in the snapshot.
* The desk's words before a line end with `PERSON_SAYS` (`desk-brain`). The local brain keeps them
  with their line until another line comes; then only what the person said stays. The desk's check of
  a line (ADR 0671) is the same line, so it still reads the desk the line was said on.
* A turn names, after the desk's pinned commands, those the line calls for and the first eight of
  the app in front (`tool_rank/turn.rs`). A line calls for a command it bears on at least half as
  much as on its best, up to twenty, and always for its first eight. A command whose app is merely
  open, or the desk's own, is not named for that alone. `desk-tools` finds the others, as before.

### Consequences

* Good, because the brain a person chooses no longer decides which rules Eris follows
* Good, because a request is shorter and begins as the one before it did
* Good, because "today" is the person's
* Bad, because a command the words do not reach now needs a `desk-tools` call more often, where luck
  used to put it among the 32
* Bad, because a small local model gets a longer lead than before (about 4 KB)
* Neutral, because a brain reached over HTTP keeps its own conversation: it can cut the desk's words
  by the same marker, and does so when its server chooses to

### Confirmation

`desk-brain-local`: `rules_tests.rs` (the lead holds each rule once and nothing of the line),
`desk_words_tests.rs` and `tests/desk_words.rs` (what an earlier line keeps), `tests/work.rs` (every
request of a turn begins as its first did), `claude_prompt_tests.rs` (nothing said twice).
`desk-core`: `local_time.rs`, `tests/eris_check.rs` and `tests/eris_loop.rs` (the check and the last
answer carry the same context), `tests/errands_named.rs` (every errand still has its commands in the
first turn, and how many tools a turn names).

Measured on a test desk with some thirty apps and 6 windows, a scripted brain and twelve lines in one
conversation (characters of the messages and tools a model gets; no real model, no time):

| | Before (28c7c8f8) | After |
| --- | --- | --- |
| "창 나란히 정렬해줘" as the first line, its 4 requests | 71,299 | 65,424 |
| The same as the twelfth line, its 4 requests | 179,193 | 72,472 |
| All twelve lines, 18 requests | 616,503 | 364,683 |
| Earlier snapshots of the desk in the twelfth line | 11 | 0 |
| Tools that line has | 32 | 15 |
| Characters the request after a tool's answer begins with as the one before it, first line | 13,915 of 16,445 | 15,833 of 16,063 |

`errands_named`, on the whole set with 49 apps: every errand has its commands, and a first turn names
21 tools (the median), where it named 32.
