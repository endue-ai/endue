---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Claude Code stays running for a conversation, over its stream-json input

## Context and Problem Statement

With the person's Claude Code as Eris's brain (ADR 0109), each answer was one `claude -p` run with
the turn's tools in the system prompt and the whole conversation on stdin. An errand of 20 calls
started the program 21 times and sent the transcript 21 times (#1111, ED-13 of #1094). How does
the second step start as fast as the first, without giving the program anything ADR 0109 keeps
from it?

## Decision Drivers

* Same guarantees as ADR 0109: no tools, no MCP, no hooks or skills, nothing saved, no prompts
* A crash or a lost process never loses a turn: the brain's state stays the record
* Nothing outlives the conversation or the desk

## Considered Options

* Keep one run per answer
* Claude Code's own sessions (`--resume`), which keep session files
* One `claude -p --input-format stream-json --output-format stream-json` process per conversation

## Decision Outcome

Chosen option: "one process per conversation", because it removes the start-up and the
re-reading of the transcript at every step, and keeps no files.

* **Flags.** ADR 0109's (`--tools ""`, `--strict-mcp-config`, `--safe-mode`,
  `--disable-slash-commands`, `--no-session-persistence`, `--permission-mode dontAsk`, the system
  prompt and `--json-schema`) plus `--input-format stream-json --output-format stream-json
  --verbose`. Each message is one `user` line; its answer is the next `result` line.
* **Reuse.** A process is reused when its arguments (the turn's tools, the schema, the model) are
  the same and the conversation it has read, its own answers included, is the start of the one
  asked about; it is then sent only what follows, with the desk's own lines for this request. Any
  other request starts a new process with the whole transcript. At most two live at once.
* **Crash.** A process that ends before it answers is started again once with the whole
  transcript, the results so far included, so the turn goes on.
* **End.** A process ends after 10 minutes without a message (`with_idle`), when a third one needs
  its place, and when the brain is dropped as the desk quits: stdin closes, then it is stopped. The
  brain contract has no Stop, so a stopped turn's process waits for the next line or its idle time.
* **Pictures.** A step with a picture runs once the old way, with only `Read` (ADR 0466).
* **Codex** has no streaming input and keeps one run per answer.
* **Confinement** (ADR 0670). Claude Code and Codex, run for the brain, start outside the sandbox
  of ADR 0505, as the person's own programs, not under a fixed minimal profile. A profile they could
  run under would hold the person's keychain (Claude Code keeps its sign-in there and refreshes it),
  writes to their own folders in the home (`~/.claude`, `~/.claude.json`, `~/.codex`) and every host
  their makers use for the model, sign-in and updates, which change without notice: little narrower
  than unconfined, and a sign-in that breaks whenever a host or folder moves. What keeps them from
  acting is in their arguments: Claude Code runs with no tools (only `Read` for a turn with
  pictures, ADR 0466), no MCP, no hooks or skills and nothing saved; Codex with its own read-only
  sandbox. They read the conversation on stdin and print an answer; the desk runs each tool call the
  answer names, through the gate, as the agent's.
* **Cut results.** A result past 16,000 bytes says how many bytes were left out and to call again
  for less or for the next part (ED-14 names the arguments per command).

### Measurement

In a Linux container, Claude Code 2.1.345 with no sign-in (so every answer is its immediate
sign-in error, and the time is the program's own, not a model's): one run per answer took a median
of 250 ms (208 to 394 ms, 10 runs); in a kept process the first answer took 127 ms and each later
one a median of 10 ms (8 to 20 ms, 10 steps). An errand of 20 calls saves about 20 × 240 ms of
start-up there, before counting the transcript each run re-read. The errand set's time per step
with a signed-in Claude Code, before and after (`just eval-eris claude` on main and on this
change), is still to be recorded here.

### Consequences

* Good, because later steps cost what the model takes, not a program start and a re-read.
* Good, because a crash costs one restart and nothing of the turn.
* Bad, because a process holds memory for up to 10 minutes after the last line.
* Bad, because a turn whose tools change (the desk changed between lines) starts a new process.
