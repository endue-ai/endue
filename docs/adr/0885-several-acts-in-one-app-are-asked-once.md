---
status: accepted
date: 2026-12-21
decision-makers: Team endue
---

# Several acts in one app are asked once, and the Finder is offered closing its windows

Changes [ADR 0476](0476-eris-moves-other-apps-windows-by-id.md) (closing a window asks
at every call) and [ADR 0495](0495-eris-finds-commands-in-any-desk-language.md) (a lone wide character
says nothing to the ranking).

## Context and Problem Statement

On a signed-in Mac the person asked Eris to quit the Finder. Quit was not among the turn's tools, so
she tried Cmd+Option+W (one card, then cancelled because another app came to the front while it
waited), listed the windows and closed them one by one: ten cards for nine windows, and the turn ran
for 53 minutes. The Finder has no Quit anyway: a Mac keeps it running. Lines such as "사파리 앱 꺼 줘"
named no quit tool at all, because the ranking read "꺼" and "줘" alone as nothing. How does a request
that takes several acts in one app ask the person once, without letting anything else through?

## Decision Drivers

* One request, one card, when the person can see every step up front.
* Nothing the card did not list, and nothing in another app, slips through on it.
* A key press goes where the person approved it: another app in front asks again.
* An app that cannot quit says so plainly and offers what can be done.

## Considered Options

* A plan: the agent lists the steps of one app, the person approves them once, and each listed step
  then runs with no card of its own (`computer.plan`).
* Close asks once per request for its app ("Allow for this task" on close).
* Several windows in one `computer.windows.act` call.

## Decision Outcome

Chosen: a plan, because it covers what the other two cover (one card for nine closes) and also a
mixed sequence (typing, then a chord), while the card still shows every step before anything runs.

* `computer.plan` (bridge v0) takes an app's pid and up to 32 steps: a window and its act (not
  frame), chords, or text. The core checks each step belongs to that app, asks one card
  (`computer.plan`, asked once, no allowance and no "for this conversation") whose text lists the
  steps in the desk's language, and keeps the plan for the agent and the request it was asked in.
* In the act pipeline, an act of that agent in that request and that app whose actions are all steps
  not taken yet needs no card; it takes them. Anything else asks as before: a step not listed, a
  step taken twice, an act in another app, a key press or typing when another app is in front (the
  frontmost app is the act's app), an act that would borrow the person's pointer or keys (ADR 0830).
* The plan ends when its steps are taken, when one of its acts fails, when the request ends, at the
  stop, or when the conversation changes.
* Quitting an app a Mac keeps running (the Finder, the Dock and the system's own interface) asks no
  quit card. An agent's quit asks one plan card: "Finder 앱은 종료할 수 없어요. 대신 창 9개를 닫을게요: …",
  then closes the open windows of the normal layer (the desktop the Finder draws is not one) and
  answers what it closed; a window the person closed meanwhile is skipped. With none open, or for a
  caller that is not an agent, it answers `unsupported` and says why.
* `endue.computer.plan` offers the plan to agents. Quit's and plan's spoken names, and two lone wide
  characters side by side pairing across a space ("앱 꺼 줘" reads "앱꺼", "꺼줘"; "보여 줘" stays
  "보여", so the ranking measure of `errands_offered.rs` is unchanged), name quit for lines that ask
  to quit in the six languages.

### Consequences

* Good, because "quit Finder" with nine windows takes one tool call and one card instead of eleven
  calls and ten cards (the local mock), and every listed line in six languages names quit.
* Good, because the plan never widens what the person saw: an unlisted act, another app, a second
  use of one step or a changed front asks again.
* Bad, because a plan cannot list a click or a frame: their targets are only known when they run, so
  they still ask one at a time.
* Bad, because the list of apps a Mac keeps running is fixed in the core; another such app quits as
  before (its own refusal is the answer).

### Confirmation

`crates/desk-core/tests/computer/plan.rs` plays each rule through a turn on the fake computer;
`crates/desk-core/tests/errands_quit.rs` checks the quit tool is named for eleven lines on a desk with
every built-in app; `apps/computer/tests/plan.test.ts` checks the tool's steps.

## Pros and Cons of the Options

### A plan

* Good, because it covers several windows and mixed sequences with one card that lists them.
* Bad, because it is one more call before the acts, which the model has to choose.

### Close asks once per request for its app

* Good, because nothing new is asked of the model.
* Bad, because the card for the first close would cover closes the person never saw listed.

### Several windows in one call

* Good, because one call.
* Bad, because it covers windows only.

## More Information

The live turn: Eris's log of 2026-12-21 (twelve tool calls, ten cards). The measure of the lines:
`errands_quit.rs`. The card's words: `crates/desk-core/src/computer/plan_words.rs`.
