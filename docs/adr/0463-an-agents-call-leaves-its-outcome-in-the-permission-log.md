---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

# An agent's call leaves its outcome in the permission log

## Context and Problem Statement

After a session with Eris, answering "what did she do, and what went wrong?" took three records and
none was complete (#1112). Episodes keep each step's command and `ok` but no arguments and no
reason (`specs/memory/v0`). The permission log keeps the gate's decision, so a call that failed
reads `allowed` or `approved` like one that worked. `desk.runs.list` keeps the reason, but only for
the latest 100 runs. Where is one record of every call of an agent, with its arguments, its outcome,
why it failed and how long it ran, that outlives the runs list and a restart, and what does it keep
of arguments and results, which can hold private text?

## Decision Drivers

* One record a person (or an agent helping them) can read with the CLI, without opening data files
* A failed call is told apart from one that worked wherever the permission log is printed
* Never a token, never the person's line; what is kept is decided here, not left to each command
* No change to a contract other tools read (`specs/memory`, `specs/bridge`)

## Considered Options

* Episodes keep arguments, results and reasons (a `MemoryStep` change in `specs/memory`)
* The runs list keeps arguments and more than 100 runs
* One more line in the permission log when an agent's call ends

## Decision Outcome

Chosen option: "one more line in the permission log", because the desk's log is already kept on
disk across restarts (two rotated files, 10 000 entries read back at start), `desk perm log` already
prints it per agent, and the gate's line and the outcome's line then sit side by side.

* **The line.** When a command an agent asked for ends, the core writes one `perm` entry: `caller`,
  `command`, `outcome` (`done`, `failed` or `cancelled`), `durationMs` (from when it passed the gate,
  so a wait for the person is not counted), `turn` (the desk's turn it was part of), `args` and,
  unless it worked, `error` (cut to 500 characters, as a run keeps its result). `failed` is `warn`;
  the rest are `info`. A call the gate refused ends `cancelled` with the refusal's words, so every
  call that started has exactly one outcome line. Calls of the person and of apps get none.
* **Arguments.** Kept, as what the agent sent: each text cut to 200 characters, a URL without its
  query and fragment, a text that carries a secret (`Bearer …`, a secret's name followed by `=` or
  `:`) masked whole, lists cut to 20 items, and fields named like secrets masked as every log entry's
  are.
* **Results.** Not kept. A result holds whatever the command read (a file, a page, a mailbox); the
  runs list keeps a short one for the session.
* **The CLI.** `desk perm log` prints an outcome as `at  caller  outcome  command  N ms  [error]`;
  with `--json` every field is there, the turn and the arguments too.

### Consequences

* Good, because one command answers what an agent did and what went wrong, across restarts.
* Good, because the record needs no contract change and no new store.
* Bad, because the log is a ring: a very busy desk loses its oldest lines past 10 000 entries over
  every channel, or past the two 4 MB files.
* Bad, because a cut argument can still hold up to 200 characters of private text the agent sent; the
  log is local and read only with `log:read`.

## More Information

* ADR 0072 (the permission log), ADR 0100 (runs), ADR 0089 (episodes).
* `desk.runs.list` reads the item index, which is kept on disk, so a restart does not clear it. Run
  ids used to start again at `run-1` each session, so a new session's runs replaced the old ones of
  the same id; they now name their session (`run-<session>-<n>`), as an item's id must be unique
  within its source.
* Issue #1112.
