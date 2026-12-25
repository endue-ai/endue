---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# What runs later stays as it is, wherever it is

Amends [ADR 0926](0926-a-confined-program-changes-nothing-another-program-runs-later.md) (a confined program
changes nothing another program runs later), [ADR 0892](0892-a-conversation-works-in-one-folder-the-person-gives-it.md)
(work in a folder) and [ADR 0590](0590-terminal-runs-local-agents-and-native-apps-run-confined.md) (what each
agent program gets).

## Context and Problem Statement

A confined program writes a folder whose files other programs run later, outside any confinement. Those files stay
as they are, but the lists of them were kept by where they usually are. How does the rule hold wherever they are:
the state file an agent program starts its MCP servers from, a repository five folders down, a submodule, a linked
work tree, settings that are a link into dotfiles?

## Decision Drivers

* Nothing a confined run leaves behind runs later with more than it had
* An agent program keeps working: it answers, edits and goes on with a session as before
* git keeps working: commits everywhere in the folder, new repositories, clones and work trees
* A line in the folder waits for no more than a moment

## Considered Options

For an agent program's own state: read-only in a confined run; or written, with its MCP servers put back as the
run ends.

For the repositories in a folder: look for them before each line; refuse git's hooks and settings by the ends of
their paths everywhere; or leave those deep inside to the person.

## Decision Outcome

Chosen: state is read-only, and repositories are looked for, with the ends of paths where there are too many.

* **Claude Code's state** (`~/.claude.json`, or `.claude.json` and `.config.json` in its settings folder) is read
  and never written in a confined run. Putting the servers back fails when the desk ends before the run. Measured
  with Claude Code 2.1.357 against an API of our own: a first run with no state, a run that edits and a resumed
  session answer the same without it. Kept as well: `session-env` (scripts run before a session's commands),
  `workflows`, `rules`, `local` and an organisation's settings; for Codex (0.180 measured) its administrator's
  settings, profiles, `agents`, extensions, `automations`, and the programs in its folder.
* **Repositories** are looked for at any depth before each line that may write, in the folder and in what the
  person let the line write: their `hooks`, `config`, `config.worktree` and `commondir`, those of their linked
  work trees and submodules, bare repositories, and a `.git` that is a file or a link. A line's own new repository
  is its own until the next line.
* **Past 20,000 folders or 400 repositories** the same parts are refused by the ends of their paths, everywhere:
  a line then commits, but makes no new repository there. The look takes 25 to 60 ms in this repository (1,400
  folders) and some 300 ms at the most, with eight threads.
* **Every confined program, not only a line.** Before a run of Claude Code or Codex, and before a program an agent,
  an MCP server or a routine starts, repositories are looked for in each folder it may write. The home folder and
  what holds it are not looked through: there the ends of paths decide. So they do for a program that stays, an MCP
  server or a native app, since repositories come and go while it runs: it commits, and makes no new one.
* **Installed packages and build output** (`node_modules`, `target`, `.build`, `.venv`, `Pods`, `DerivedData`) are
  not looked into: the next build runs what is in them as it is, and package managers write git settings there.
* **A kept path stays where it is**, with every folder above it and every link on the way: moving a folder that
  holds one, or putting a file in place of a link, is refused.

### Consequences

* Good, because the rule no longer depends on where a repository or a settings file is.
* Good, because one function (`desk_confine`'s `paths::above`) holds the way to every denied and kept path.
* Bad, because a line cannot move or remove a folder with a repository in it; it asks the person.
* Bad, because an agent program forgets what it would have noted in its state during a confined run (a tip shown,
  a folder trusted).

### Confirmation

`crates/desk-core/tests/work_confined_git.rs` and `confine_runs_macos.rs` run real programs under the sandbox;
`crates/desk-core/src/work/repositories.rs` and `crates/desk-confine/src/paths.rs` test the odd shapes.

## More Information

`crates/desk-core/src/local_agents/needs.rs`, `crates/desk-core/src/work/policy.rs`,
`crates/desk-core/src/work/repositories.rs`, `crates/desk-core/src/confine/`, `crates/desk-confine/src/profile.rs`.
