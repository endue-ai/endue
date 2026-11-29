---
status: accepted
date: 2026-11-29
decision-makers: Team endue
---

# A process names its owner, and a plugin's read opens no window

Builds on ADR 0049 (library plugins) and ADR 0250 (screens hold the words). Amends ADR 0371 (a
read-only agent call wakes its provider in the background).

## Context and Problem Statement

Ports, Traffic and the Fleet board each need to say who started a process. That needs the system's
own process table, git, and what other plugins know: the desk's runs, Terminal's tabs, Docker
Studio's containers. If each screen worked it out alone they would disagree. And a plugin that read
another plugin's read-only command opened that plugin's window when it was closed or asleep.

## Decision Drivers

* One answer for every screen, and no permission beyond what each screen spawns and invokes
* No secret on a command line, and no process's environment, reaches a screen, a log or an agent
* Reading what another plugin knows is not a reason to show its window

## Considered Options

* A core service or a bridge method that answers owners
* A provider plugin whose commands the screens call
* A library plugin of readers and a join that runs nothing, and quiet read-only calls between plugins

## Decision Outcome

Chosen option: "a library plugin and quiet read-only calls", because the importing plugin keeps its
own narrow permissions, and the feeding commands exist already.

* `endue.owners` (`plugins/owners`): a reader is a program's full path, the locale its answer is read
  in, its arguments and `parse`; `join` is a pure function of one sample. A platform without readers
  answers `unsupported`. Secrets are masked as the process table is parsed. The join holds no state:
  the caller passes back its `history`, and a process is its pid with its start time.
* `left` is decided by `join` alone. Its init process is pid 1 and, on Linux, the person's
  `systemd --user`, which takes in what it started when a parent ends. An agent program counts as
  held by what is above it, never by itself.
* A run's `pid` is there only while its state is `running`, and a tab's only while its program runs.
* A read-only command that a plugin invokes wakes a closed or sleeping provider without showing its
  window, as an agent's call does. What the desk and the palette (the plugin that provides
  `role:palette`) invoke is the person's, and shows it as before. `mcp:` callers and commands that
  are not read-only are unchanged.

### Consequences

* Good, because one set of fixtures with expected owners tests every screen that reads owners.
* Good, because a screen that refreshes every two seconds never brings another window forward.
* Bad, because a read-only command that also shows something shows nothing when a plugin other than
  the palette invokes it while its provider is closed or asleep, even from a click (Terminal's
  `find` without a text). Such a caller has to open the window itself.
* Bad, because masking knows four forms: an option's value, a `NAME=value`, a URL's user info and a
  credential header. ps drops the quotes, so a header hides every word up to the next option or URL,
  and any other secret with a space in it is hidden only up to the space.
* Bad, because programs in `/usr/bin` and `/bin` count as the person's: people run them themselves.

## More Information

[Issue #848](https://github.com/endue-ai/endue/issues/848), part of
[#847](https://github.com/endue-ai/endue/issues/847); `plugins/owners/README.md`.
