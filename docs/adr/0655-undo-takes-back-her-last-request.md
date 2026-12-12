---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Undo takes back her last request as one step, and says what cannot be undone

## Context and Problem Statement

The desk keeps one undo stack (ADR 0077), and only file changes of one action group (ADR 0247). One
request to Eris ("tidy my windows and go dark") runs several commands, each its own entry, so Mod+Z
or her `desk.undo` tool takes back one of them; a hands-free "되돌려" presses Mod+Z in the front app;
a sent mail or a click has no inverse and nobody says so; the halt (ADR 0620) undoes nothing and does
not say what could be. How does "방금 한 거 되돌려" take back her whole last request (#1316, JV-19)?

## Decision Drivers

* One request of the person's, one step back, whoever presses or says undo
* What cannot be undone is said plainly, by name, never skipped silently
* Never undo over the person's own later change to the same thing
* Works without a brain, like "stop everything"; data stays on this computer, in memory

## Considered Options

* The core keeps her acts per request and groups their stack entries; brain.undo and brain.acts
* The runtime keeps her acts from the turn card's tool steps and calls cmd.undo once per entry
* Batch commands: the brain calls one "do all of these" command whose entry is one step

## Decision Outcome

Chosen option: "the core keeps her acts per request", because only the core sees every invocation
with its turn, the command's `undo`, `readOnly` and `irreversible`, and the stack itself.

* **Her acts.** A command answered ok inside one of her turns is an act of one request: her tool
  call (`agent:eris`), the person's own short-path pick in her turn (ADR 0472), a routine run's call
  (named after the routine). `can`: its entry is on the stack. `cannot`: irreversible, has a risk, or
  a computer act with no inverse (`endue.computer.click`, `type`, `keys`, `drag`, `do`, `quit`).
  `nothing`: anything else (open, show). Read-only commands are not acts. The last 20 requests, 64
  acts each, in memory; the line is never logged. A protocol run (JV-06, ADR 0622) makes one request
  per step that acted; the runtime keeps which of her newest requests one run made (those new since it
  began, each named after one of its steps) and asks for them as one (#1395).
* **One group.** Her entries carry `group` (unique per request) and `request` (the person's line).
  Entries with one caller and group that carry a request are one step for cmd.undo and cmd.redo,
  as file operations are (ADR 0247 widened); a redone entry keeps its group and request.
* **brain.undo.** Takes her newest request that still has an act to undo, or one that cannot be
  undone she has not told yet; a second undo goes further back. Its entries are undone newest first
  wherever they sit, unless a later entry of another caller or request touches the same path or the
  same command: then nothing is undone and `after` names it. The answer names `done`, `kept` (what
  cannot be undone) and the inverse invocations; `redo` does the newest undone request again.
  `requests: n` takes her newest n requests as one, newest first, stopping at the first that `after`
  or an error stops; with `redo` they are done again oldest first. The runtime sends it for a
  protocol run while that run's requests are still her newest, and "방금 뭐 했어?" then lists the
  run's acts under its phrase. A run with a request of the person's between its steps stays steps.
* **brain.acts.** Her last requests, newest first, each act with `can`, `cannot`, `nothing` or
  `undone`; a request a halt stopped is `stopped`, so the halt's line names what can be undone.
* **Words.** "되돌려", "undo that", "다시 해", "redo", "방금 뭐 했어?" (six languages) are desk
  actions on the talk line and in her voice turn, brain or not. Hands-free, the core sends "되돌려"
  to her when her act is newer than the session's last command and at most 10 minutes old;
  otherwise the session presses Mod+Z as before. `desk-handsfree` is unchanged.

### Consequences

* Good, because one undo takes back a whole request, and redo puts it all back.
* Good, because a sent mail or a click is named as kept instead of passing silently.
* Good, because the person's later change of the same thing is never overwritten.
* Bad, because an inverse of a command runs when its provider answers: inverses of one group are
  started newest first but may finish in another order.
* Bad, because her acts are lost on quit, as the stack is; turn ids are per conversation, so two
  turns with one id at once (a routine's and the person's) would share a request.
* Bad, because "cannot" is only as good as the manifests: a lasting change with no inverse and no
  `irreversible` reads as `nothing`.

## More Information

`crates/desk-core/src/core_acts.rs` (her acts), `core_acts_undo.rs` (brain.undo, brain.acts),
`core_undo.rs` (groups), `core_voice.rs` (hands-free), `packages/runtime/src/eris/undo.ts`.
Her approval question (ADR 0621) ends with "It can't be undone." for a held call the desk cannot
take back: a held command (an irreversible one, which names no undo), a spawn, a fetch, a web act,
a click, typing, keys, a drag, a verb, a quit and a restart; a tier 3 call already says so with the
number (`packages/runtime/src/eris/ask-words.ts`).
