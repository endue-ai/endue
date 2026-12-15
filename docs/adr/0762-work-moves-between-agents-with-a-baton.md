---
status: accepted
date: 2026-12-15
decision-makers: Team endue
---

# Work moves between Eris's agents with a baton

Builds on [ADR 0761](0761-eris-hands-work-on-in-the-session-that-holds-it.md) (Eris hands work on in
the session that holds it) and amends how `desk.eris.delegate` gives a task what its prerequisites
answered. Epic #1491, issue #1488.

## Context and Problem Statement

Eris splits work across agents: Codex designs, Claude Code builds, an endue AI agent reviews. A task
that waits for another (`after`) was given the earlier tasks' whole replies as JSON, nothing else.
The next agent did not learn which session the earlier one worked in, which files it changed, what it
decided and why, or what it left; the person could not add a word before the work moved on. How does
one agent's work reach the next as one piece, so that two programs read as one agent?

## Decision Drivers

* The next agent starts from what the earlier one knew: what it did, decided and left, the files it
  changed, the session and folder it worked in, the memory notes it used
* Taken from the program's own files, never from what an agent says about itself
* The person can add to it in words, and may ask to hear it before it is passed
* Bounded: the baton fits in the task's 8,000 characters with room for the task

## Considered Options

* A baton built when the prerequisites end, kept on the task's row (chosen)
* A shared ledger every agent reads and writes
* The whole earlier transcript as the next task's context

## Decision Outcome

Chosen option: "a baton built when the prerequisites end", because it needs no new store or
protocol: the row already carries the task's text and session (ADR 0761), the program's transcript
(`agents.transcript`) holds the rest, and a short card reads the same to the agent and to the person.
A shared ledger (the composite-agent option) waits for its own decision; whole transcripts overrun the
task's length and the agent's context.

* **A hand-off is asked for.** A task another one waits for gets one paragraph after its own task:
  end the answer with at most three lines, `Done:`, `Decided:` (with why) and `Left:`.
* **The baton** (`eris/baton.ts`) holds, per ended prerequisite: its agent and task id; its hand-off
  lines, else the end of its answer (600 characters); and for a Claude Code or Codex run in the core,
  read from the session's transcript (last run only, 200 turns): the session's id, title, folder and
  branch, the files its tools changed (Claude Code's Edit, Write, MultiEdit and NotebookEdit; Codex's
  `apply_patch`; at most 20, said from the folder), and the Claude Code memory notes it read or wrote
  (`.claude/…/memory/*.md`, at most 10). A local task that waits gets the baton in place of the
  replies; a task for an endue AI agent keeps the replies, as before.
* **The person adds in words.** `desk.eris.baton` (new, Eris and the palette only) adds one line
  (at most 300 characters, five per task) to a task that has not started; the lines go at the end of
  the baton as "The person adds".
* **Hold before passing** (`desk.eris.baton-hold`, off by default, Settings › General). On, Eris says
  the baton is ready and waits for a yes in words (ADR 0621), tier 2; lines added while it waits go
  along; no, or stopping the task, ends the task as stopped without a run.
* **Kept.** The row keeps `baton` (at most 8,000 characters) and `added`, and now also `session`,
  `fork` and `sessionId` (ADR 0761), across a restart (`BrainDelegationTask`). Run again keeps the
  person's lines and builds the baton anew.

### Consequences

* Good, because the next program knows where the work is and what changed without reading the whole
  earlier session, and the person sees and steers what moves.
* Good, because the files and notes come from the program's transcript, so an agent cannot claim
  changes it did not make.
* Bad, because an agent that ignores the hand-off request is passed only the end of its answer.
* Bad, because changes made outside the tools named (a shell command that writes) are not listed;
  the next agent reads the folder for those.
* Bad, because with the hold on, every step between agents waits for the person.

### Confirmation

`eris/baton.test.ts`, `eris/delegation-baton.test.ts`, `eris/delegation-store.test.ts` (Run again
builds a baton) and `settings-ui/declared.test.ts` (the hold is a General row). By hand on a Mac: ask
Eris to have Codex plan a change and Claude Code build it after, with the hold on; add a line when she
says the baton is ready, then read the Claude Code session's first prompt.
