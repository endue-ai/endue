---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

# Her calls of one answer run together, ten at a time

Changes how Eris's loop of [ADR 0089](0089-eris-runs-her-agentic-loop-on-the-desk.md) runs the tool calls of one
answer, and adds `parallelToolCalls` to the brain contract (`specs/brain/v0`).

## Context and Problem Statement

Asked to close every open window, Eris's brain answered with one call per window, about thirty in one
answer, and the desk ran them one after another, each waiting for the last: about 1.3 s each, near forty
seconds for the whole. The models behind her (Claude Code, Codex, Ollama) already give every call of an
answer at once; the local brain sent them to the desk one at a time, and the desk had only one call in
hand. How should the calls of one answer run?

## Decision Drivers

* A request that does one thing to many targets (close these windows, ask these five agents) takes
  about as long as its slowest target, not the sum
* What needs the person keeps its order and is asked one at a time: an irreversible call, one that ends
  their work, anything that is not a command
* The pointer and the keys are one: acts on them never overlap
* Calls whose order matters stay in order; a model told "they run in order" may rely on it
* The task card, her threads on the desk and her undo group still name the right call for each answer
* A brain or a desk that does not know the new field works as before

## Considered Options

* Every call of an answer at once, up to ten
* Groups: consecutive calls that only read, or that run one changing command for several targets, at
  once up to ten; any other call alone, in its place
* Keep one at a time and teach the model to batch inside one tool (a "close these windows" command)

## Decision Outcome

Chosen option: "groups", which the person asked for ("run up to ten tools at once"), with the core
keeping alone what must not overlap.

* `specs/brain/v0`: `TurnRequest.parallelToolCalls`. A brain sends every call of an answer as its own
  `tool.call` before `turn.completed` `tool_call`, takes the results in call order, answers each but the
  last with `turn.completed` `tool_call` alone, and goes on after the last. Absent, one call at a time.
  The local brain (`desk-brain-local`, `Waiting.together`) does this; brain-echo accepts the field.
* desk-core: the turn's sink keeps every pending call. `conversation/batch.rs` takes the next group
  (`Tools::together`: the same key), runs it with `Tools::run_group`, shows each step as it starts and
  ends, and sends the results back in order. `MAX_STEPS` counts every call.
* `agent_tools_group.rs`: `together_key` is `reads` for desk-tools and read-only commands, the command's
  id for a command that changes something, and none (alone) for an irreversible command, one of
  `ENDS_WORK`, a command of `endue.computer` that is not read-only, a bridge method or desk-remember.
  `run_group_as` starts the calls in order on the turn's thread, under the turn's task, each right after
  its step is shown, and waits for their answers together, at most `MOST_AT_ONCE` (10) at a time. One
  call alone (`run_as`, a brain.run turn, a quick line) goes through the same path.
* `answer_shown.rs` keeps what each answer showed by invocation, so each call's result step takes its
  own focus and gist (ADR 0760).
* The runtime ties each run of a desk command to its call: `RunSlot` hands the call id, `TurnModel.hint`
  takes it, `turn-card.callOf` names the call the desk starts now. Steps and starts come in order, so
  the light threads' newest open errand is still the run's own.
* The Claude Code and Codex prompt says what runs together and asks for all calls of one tool for many
  targets in one answer.

### Consequences

* Good, because closing thirty windows takes about three rounds of the slowest close instead of thirty.
* Good, because approvals, acts on the pointer and keys and mixed changes run exactly as before.
* Good, because an older brain without the field, or one that sends one call per answer, runs as before.
* Bad, because a model that puts two dependent calls of one command in an answer (open a window, then
  open another inside it) now gets them at once; the prompt tells it to put such a call in its next
  answer.
* Bad, because ten answers of an app's commands can arrive at once; each app answers its invocations in
  its own order already.

### Confirmation

`desk-core` test `eris_together.rs` (twelve closes run as ten, then two, start in the brain's order and
answer in call order; an irreversible call runs alone between groups), `desk-brain-local` test
`together.rs`, `answer_shown.rs` and the runtime's `turn-model.test.ts` and `task-runs.test.ts`.
