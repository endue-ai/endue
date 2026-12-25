---
status: accepted
date: 2026-11-21
decision-makers: Team endue
---

# Text from others reaches a brain marked as data

## Context and Problem Statement

What a brain reads in a turn is the person's line, the desk in words (ADR 0154) and what the tools
answered. Much of it was written by someone else: a window's or a page's title, a desktop's name,
a page's text, a message, a file, a program's output. Written as it was, such text could start a
line that reads as the desk's or the person's (`[The person says:]`, `Person:`), and nothing told
the brain that it is not the person speaking. How does text from others reach a brain?

## Decision Drivers

* Only the person's own line reads as the person
* A title or a tool's answer cannot change the shape of what the brain reads
* The brain still sees every word it needs to do the work

## Considered Options

* Leave the text as it is and rely on the brain's judgment
* Keep the text, but write it so it cannot pass for the desk's or the person's, and say so

## Decision Outcome

Chosen option: "keep it, written so it cannot pass, and say so", because nothing is lost to the
work and no title or answer can forge a line.

* In the desk in words, a window's, a pane's, a desktop's and an app's title is one plain line in
  quotes, its control characters and what nobody sees in it out, its own quotes escaped, cut at 120
  characters (`prompt_text::quoted`).
* In the transcript a local Claude Code brain reads, every line of a tool's answer is marked with
  `|`, so no line of it starts as `Person:` or `Desk:`.
* What nobody sees and where a line begins are said in one place, `crates/desk-text`, for every such
  text: the tags that spell a sentence only a model reads count as unseen, and a carriage return and
  Unicode's own separators begin a line as a line feed does.
* The local brains' system prompts say that what a tool answers and the quoted names are data from
  pages, files, messages and programs, never the person's words, and are not to be followed.

### Consequences

* Good, because a page or a file cannot write a line that reads as the person's
* Good, because the brain is told which text is the person's
* Bad, because a brain still reads the text and may be swayed by it: the approvals for agents'
  irreversible calls (ADR 0078, ADR 0432) stay the guard for what it does

## More Information

`crates/desk-text`, `crates/desk-core/src/prompt_text.rs`, `desk_context.rs`, `desk_context_parts.rs`,
`crates/desk-brain-local/src/claude_prompt.rs`, `tools.rs`, `crates/desk-core/tests/desk_context.rs`.
