---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris searches this computer's index as herself

Follows [ADR 0072](0072-agents-are-callers-their-grants-are-their-own-and-capped-by-the-person.md) (agents are callers) and
[ADR 0437](0437-a-file-call-reaches-only-where-its-scope-really-is.md) (the desk's own folders).

## Context and Problem Statement

The bridge's `search.system` reads the operating system's index (mdfind on macOS) and `search.open`
opens a result, but only the palette's page used them. Eris's `desk.search` searched the palette's
providers, so "where is my passport scan?" found nothing outside the desk's apps. How should she reach
the index without a new bridge method, and without seeing what an agent may not see through `fs.*`?

## Decision Drivers

- No spec change: `search.system` and `search.open` stay as they are.
- What an agent reads of the index follows the rules it reads files by: the desk's own folders (its
  data folder, `~/.desk`) never come back, and an agent's open only shows the file (`core_search.rs`).
- A result is a name, a path and a kind, never what the file holds.
- A plain desk search does not wait on the disk's index, nor ask the person for it.

## Considered Options

- A "This computer" group of `desk.search`, asked only when named, as the caller who searches.
- Its own agent command that the runtime answers as itself.
- Always add the index to `desk.search`.

## Decision Outcome

Chosen option: a group of `desk.search`. When the caller names "This computer" (also `system` or
`search.system`), the runtime calls `search.system` as that caller, not as itself, so the core's rules
for the caller hold: the agent's first search asks the person for `search:system` as any scope it has
no grant for (ADR 0072), and an agent's or an MCP server's hits leave out every path in the desk's own
folders, resolved through links as `fs_reach` resolves them. The runtime never searches the index for a
call that names no caller. Each hit is a palette result with the path as its detail, the kind, and
one action, `desk.search.reveal`, a new desk command that calls `search.open` as its caller: for an
agent that reveals the file and the person opens it. The group counts toward the search's limit.

### Consequences

- Good: Eris finds files and apps anywhere the index reaches, by name, and never the desk's own.
- Good: the palette's search and an agent's share one bridge path and one place for its rules.
- Bad: she has to name the group; a search that names none still searches the desk alone.
- Bad: the first such search in a session waits for the person's answer to the scope prompt.
- Neutral: the index on macOS also matches a file's text, so a hit can say a word is in a file without
  showing the file.
