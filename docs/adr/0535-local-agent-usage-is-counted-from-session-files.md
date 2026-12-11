---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Local agent usage is counted from the programs' own session files, per account, incrementally

## Context and Problem Statement

A person who works with Claude Code and Codex under several accounts wants to know how many tokens
each one used, and on what (#862). Both programs write a token count per model call into the session
files the core already lists (ADR 0110), but nothing counted them, and a session did not say which
account it ran under. How does the core count usage, by account, without a credential, without the
network, and without reading gigabytes of sessions on every question (#863)?

## Decision Drivers

* Only what the program wrote on this computer: no endpoint, no credential, no keychain, no cookie
* A record counts once, whatever a resumed, compacted or forked session writes again
* No cost at rest: a session that did not change is not read again, and nothing runs on a timer
* The first question answers at once, however many sessions there are

## Considered Options

* Read every session whole on each agents.usage call
* Ask each program's own usage command or the vendors' usage endpoints
* Count incrementally in the core, keyed by each record's own id, with a derived cache

## Decision Outcome

Chosen option: "count incrementally in the core", because it is the only one that reads nothing
but the programs' own files and costs only the bytes they append.

* **Records (as of Claude Code 2.4 and Codex 0.80).** Claude Code: each `assistant` line carries the
  answer's `message.usage` (`input_tokens`, `output_tokens`, `cache_read_input_tokens`,
  `cache_creation_input_tokens`); an answer written as several lines, one per content block, and the
  lines a resumed session writes again share `message.id` and `requestId`, which name the record. A
  `<synthetic>` model is the program's own note. Sub-agents' lines say `isSidechain`, in the session's
  file or in `<session>/subagents/`. Codex: an `event_msg` of type `token_count` follows each model
  call, with that call's `info.last_token_usage` (`input_tokens` including `cached_input_tokens`,
  `output_tokens` including `reasoning_output_tokens`) and the session's running total; its time and
  total name the record, and a count whose total did not change (a limits update) adds nothing. A
  sub-agent's rollout names its parent in `session_meta.source.subagent.thread_spawn`; it is counted
  in its parent (`side`) and no longer listed as a session.
* **Accounts.** One per program and home folder. Claude Code records who it is signed in as in
  `oauthAccount` of its settings file `.claude.json`, apart from its credentials; only that object is
  kept. Codex records it only beside its tokens (`auth.json`), which is never opened, so a Codex home
  is one account labelled by its folder (`capability.account: false`); its plan comes from its limit
  records. The id is 16 hex digits of SHA-256 over program, home and identity.
* **Counting.** Files are counted most recently changed first, in 256 KiB chunks, up to the length
  a pass saw and to the last whole line. Each file keeps its offset, identity (inode, length,
  modification time), what its reader knew there, its records' ids and counts per quarter hour
  (UTC), model and project. A file that shrank or changed inode is counted afresh. The counts live in
  `<data>/agents/usage.json`. The first agents.usage or agents.accounts call starts the count on its
  own thread; after the first pass the session folders are watched, and each call also counts what
  changed. agents.usage.changed names the accounts that moved, at most every 250 ms during the first
  pass. The usage code names no network or process module; a test greps it.

### Consequences

* Good, because a question costs a stat per session file and the bytes appended since the last one.
* Good, because the counts survive a restart, and deleting the cache only costs one pass.
* Bad, because a file rewritten in place, keeping its inode and growing, would be read on from its old
  offset; the programs append to their sessions, so this is left.
* Bad, because a record two files share stays with whichever file counted it first; if that file is
  later counted afresh, the other file is not read again for it.
* Bad, because the `.claude.json` read is the whole settings file (up to 64 MiB) when it changed.
* 5,000 files and 2 GiB were not measured here; the slow-reader test holds the first-answer and
  progress behaviour on the fixtures. Measure it on a real home before relying on the first-pass time.

## More Information

Spec: `specs/bridge/v0/agents.schema.json` (`agents.accounts`, `agents.accounts.label`, `agents.usage`,
`agents.usage.changed`). Code: `crates/desk-core/src/local_agents/usage*`, `accounts.rs`,
`core_agents/usage.rs`. The runtime's read-only commands are `desk.agents.usage` and
`desk.agents.accounts`. Limits follow in #864, the Usage app in #865.
