---
status: accepted
date: 2026-12-21
decision-makers: Team endue
---

# A spoken turn tells the brain its answer is heard

Changes ADR 0616 (Eris's character rides in the turn's context) and ADR 0827 (endue AI is her only
voice): a turn now says whether its line was spoken.

## Context and Problem Statement

A line the person says aloud goes to the brain the same way as a typed one (`brain.say`), so the
brain cannot tell that its answer will be heard. It answers as it would on screen: Markdown, a list,
a code block, a link written out. The runtime then makes the sentence readable before endue AI says
it (`speech-text.ts`): marks go, code is not read, a web address is read as its site. That keeps her
voice from reading symbols, but it cannot turn a list or a table into speech, and what is left can
be long and stiff. How does the brain know to answer as speech in the first place?

## Decision Drivers

* Every brain the desk asks answers as speech for a spoken line: endue AI, Codex, Claude Code and a
  local model.
* No new field the brain contract does not have (`specs/brain`); endue AI's server is not changed by
  this.
* A typed line is answered as before, Markdown and all.
* An app cannot change how she answers the person.

## Considered Options

* `brain.say` takes `spoken`; the core adds one fact to the turn's context.
* The runtime adds an instruction to the line's text.
* Rely on the runtime's normaliser alone (no change).

## Decision Outcome

Chosen: `brain.say` takes an optional `spoken` (`specs/bridge/v0/brain.schema.json`), and the core
adds the fact `desk.eris.spoken` to that turn's context (`TurnContext.facts`), because the context
is where every brain already reads how Eris speaks (ADR 0616) and endue AI already takes those
facts.

* The runtime marks her answer to a spoken line (`eris/spoken.ts`, `BrainTurnHooks.spoken`); the
  desk's bridge sends `spoken: true` for it and nothing for a typed line.
* The core honours it only from the person's own surfaces (the desk, the built-in Eris app), as it
  does for the person's own line (ADR 0867); from an app it is ignored.
* The fact says: the person said the line aloud and will hear the answer; answer as speech, short,
  in plain sentences, with no Markdown, lists, tables or code, and a link, a path or a number in
  words. Every request of the turn carries it: the first, the check after a change (ADR 0671) and
  the last answer when its calls run out, with tools or without.
* Codex, Claude Code and a local model read it in the background the desk writes for them, under
  how she speaks (`desk-brain-local` `context.rs`). endue AI gets it in the same `context.facts` it
  gets her persona in; how its server weighs a fact is its own.
* The runtime's normaliser stays as the safety net for whatever still comes back written.

### Consequences

* Good, because a spoken answer is short and sayable when it leaves the brain, not only after the
  desk strips it.
* Good, because one fact reaches every brain, with no change to the brain contract.
* Neutral, because a typed line after a spoken one carries nothing of it: each turn says its own.
* Bad, because endue AI's server reads facts as background, not as an order: until it does more with
  this one, its answers depend on how it weighs the desk's setup.

### Confirmation

`crates/desk-core/tests/eris_spoken.rs`: a spoken line's context carries the one fact and otherwise
the same facts as a typed line's; a typed line, `spoken: false` and an app's spoken line carry none;
a desk without its tools routed carries it too. `desk-brain-local`'s
`a_spoken_turns_prompt_asks_for_speech_and_a_typed_turns_does_not`: the prompt Claude Code and Codex
read has the line for a spoken turn only. The runtime's `spoken.brain.test.ts` and the desk's
`shell-bridge.test.ts` check the mark on its way; vectors `brain-say-spoken.json` (valid) and
`brain-say-spoken-not-a-boolean.json` (invalid) hold the spec.

## Pros and Cons of the Options

### `brain.say` takes `spoken`, the core adds a fact

* Good, because the contract every brain shares already carries how she speaks.
* Good, because the core decides who may mark a line spoken.
* Bad, because it changes the bridge spec (one optional field).

### The runtime adds an instruction to the line's text

* Good, because nothing in the spec or the core changes.
* Bad, because the instruction would be stored as the person's words in the conversation, shown in
  her history and read by every later turn as if they had said it.

### The runtime's normaliser alone

* Good, because nothing changes.
* Bad, because it can drop marks but cannot turn a list, a table or a long written answer into
  speech.

## More Information

The plan's follow-up to step 11 (her sentences read aloud, `speech-text.ts`). `eris_context.rs`
(`for_line`) adds the fact; `desk_context.rs` carries `spoken` on the line.
