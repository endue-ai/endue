---
status: accepted
date: 2026-12-05
decision-makers: Team endue
---

# A heard line takes the deterministic path first, and a table decides what it waits for

## Context and Problem Statement

A person who cannot use their hands is to operate the whole Mac by voice through Eris (#967). Eris can
already use the computer (ADR 0120, ADR 0123), but every step goes through a model and every act of
hers waits on a card. "Scroll down" should not wait a second for a model, and a person without hands
cannot answer a card per step. What reads a heard line, when does a model see it, how are apps whose
ways differ reached, and which acts still wait for the person?

## Decision Drivers

* A command runs as fast as the person can say it, and the same way every time
* Apps differ: "back" is one thing in a browser and another in Finder
* Approval only where it matters: what leaves the computer or cannot be undone
* No model decides whether its own act is safe (ADR 0432)
* Testable without a microphone, a Mac or a model

## Considered Options

* Every line to Eris, who calls her tools
* A small local model that maps a line to a command
* A grammar of commands read without a model, app connectors with a ladder of deterministic paths,
  and Eris only for what the grammar does not cover

## Decision Outcome

Chosen option: "a grammar, connectors and Eris last", because a rule that matches costs no model
call, cannot answer differently tomorrow, and can be tested as plain data.

* **The grammar** (`crates/desk-spoken`). Rules are literal words around at most one slot (an app,
  a number, free words), in Korean and English, for the same commands. A rule without a slot wins.
  A line no rule covers, or one that addresses Eris, goes to her. While a line is still being said,
  it runs early only when it is a command no longer line can change; "stop" always is.
* **Connectors.** One declarative YAML file per app maps a verb ("back", "tab.new", "send") to
  paths, tried from the most direct: the app's API, a menu bar item, a screen element, a shortcut.
  An app without a connector gets the general ladder (the shortcuts most Mac apps share). Past the
  last path the line goes to Eris, whose tools are the same deterministic acts.
* **Tiers.** Every command and verb has one: run now; confirm with a spoken yes; confirm with the
  number on screen. A table in the crate decides. A connector may raise a shared verb's tier, never
  lower it, and what the table does not know confirms. The answer is read by the router and never
  reaches a model.
* **Modes.** Dictation hears only its end and "stop" as commands; resting hears only the wake word
  and "stop"; during a call only lines that begin with her name are heard.
* **What the person sees** is one line and a mark, not the steps.

### Consequences

* Good, because the common acts need no network, no model and no approval, and are unit tested.
* Good, because a new app is a file, not code, and a path a model once found can be kept as one.
* Bad, because a grammar hears only what it lists: a phrasing outside it costs a model call until
  the phrase is learned.
* Bad, because two rule tables must stay in step; a test compares them.
* Bad, because the tiers narrow ADR 0123's "every act of an agent waits" once the core applies them
  to Eris. That change, its risk (an agent misled by text on screen acts unasked within the first
  tier) and its guards belong to the ADR of the task that wires the core; this crate only classifies.

## More Information

Issue #967. Not here: capture and recognition (ADR 0406), the drivers behind each path
(desk-computer), the bridge, the overlay for numbers and the grid, memory, any UI.
