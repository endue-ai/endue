---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A request to Eris's brain is kept by its provider and carries pictures

Builds on [ADR 0089](0089-eris-runs-her-agentic-loop-on-the-desk.md) (the loop of answers and
tool calls), [ADR 0466](0466-eris-sees-the-pictures-she-takes.md) (a picture beside a tool's result) and
[ADR 0893](0893-long-work-stays-within-its-limits-and-its-window.md) (what a turn takes, and
what a request holds).

## Context and Problem Statement

While Eris works an app, each act is an answer of her model, and each answer reads the whole request
again: her tools, the conversation and every look before it. On a Mac with endue AI's default model the
median answer took 4.4 seconds, two thirds of a task's time. The provider can keep what it read and
read only what is new, but Anthropic's models do so only when a request asks, and the desk's never did.
endue AI's gateway passes the ask on. The same brain was blind as well: the desk took a picture for
each look and left it out of the request, for `EndueModel` never said that its model reads pictures.
And nothing in the log says how many tokens an answer read, so neither could be seen.

## Decision Drivers

* Every act costs an answer, so an answer has to read as little anew as it can.
* A provider that does not know the ask may refuse the whole request, and so may a model that reads no
  pictures.
* What the desk sends must stay the same from its beginning: one changed byte loses all after it.
* What it saved has to show in the log, without a word of the person's.

## Considered Options

* The request asks for it, with marks where the next one is still the same
* One mark at the end of the request
* A session kept at the provider, to which only the new messages are sent

## Decision Outcome

Chosen option: "The request asks for it, with marks where the next one is still the same", because it
works through the gateway as it is and survives a picture that goes with one request only.

* **The marks** (`desk-brain-local/src/prompt_cache.rs`). `cache_control` on the request has the
  provider keep all of it. Two blocks carry a mark of their own: the line about the tools, which the
  next turn may share, and the person's line, for the picture of a look leaves the next request
  (ADR 0466) and what follows it is then another text. Anthropic takes four at most.
* **Who is asked.** `OpenAiOptions::with_cache`, off for a server a person connects themselves; endue
  AI's client turns it on for `anthropic/claude-*`. The other providers there keep what they read
  unasked.
* **Pictures.** endue AI's model gets the pictures of a look when its id begins as one known to read
  them (`SEEING` in `endue_model.rs`). The gateway's list does not say which do, and a model that does
  not refuses the request, so an unknown one gets none.
* **The log.** `TurnUsage` has `cached`: how many of `input` came from the provider's cache, when it
  says so. The `brain` channel gets a debug line for each answer: the tokens read, those from the cache
  and those written. `input` still counts all of them, so a turn's limit (ADR 0893) is unchanged.

### Consequences

* Good, because from the second answer of a turn on only what is new is read at full price and speed;
  what comes from the cache costs a tenth.
* Good, because Eris on endue AI sees what no app tells: a drawing, a map, a bare icon.
* Bad, because the first request of a turn costs a quarter more for what it has kept, and that is lost
  when no second one comes within five minutes.
* Bad, because the list of models that read pictures is kept by hand until the gateway's list says it.

## More Information

Anthropic's prompt caching and OpenRouter's `cache_control` in chat completions. What a look sends is
the next decision (ADR 0973).
