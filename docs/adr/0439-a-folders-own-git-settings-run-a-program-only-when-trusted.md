---
status: accepted
date: 2026-11-21
decision-makers: Team endue
---

# A folder's own git settings run a program only when the person trusts the folder

## Context and Problem Statement

Git and Git Studio run the git program in the folder the person opens, and read it often: a status,
a log, a diff. A folder can come with its own git settings: one copied or downloaded whole brings its
`.git/config`, and a few settings name a program git starts while it only reads (a file-system
monitor, a clean filter, a text conversion, an external diff), or when it talks to a remote (a
credential helper, an ssh command). Opening a folder is not running its code. A value given where git
reads options (a branch, a remote, a start point that begins with a dash) is read as one. Which of a
folder's settings does git follow, and when?

## Decision Drivers

* Opening or reading a repository runs nothing the folder brought with it
* A repository whose settings are the person's own (git-lfs, a credential helper) works as before
* The person is asked at most once per folder, and only when its settings start a program
* A value from a command, a menu or an agent is only ever the word it names

## Considered Options

* Refuse to open a folder whose settings start a program
* Run git with stand-ins for the folder's programs, and ask once whether to trust them

## Decision Outcome

Chosen option: "stand-ins, and ask once", because reading and changing the repository keep working
either way, and a folder the person trusts behaves exactly as git does.

* Every call carries `core.fsmonitor=false`, `safe.bareRepository=explicit` and
  `protocol.ext.allow=never`; every diff and show carries `--no-ext-diff --no-textconv`.
* Before git first runs in a folder, the runner reads its settings with their scopes
  (`git config --list --show-scope --includes`, which runs nothing). A local setting that starts a
  program and that the person's global or system settings do not hold the same way is asked about
  once (`own-settings.js`).
* Untrusted, each is replaced for every call there: an empty filter, `cat` for a text conversion,
  git's own text merge, the person's own helper or program, or git's default.
* A ref, remote, branch, tag or start point that begins with `-` is refused before git runs.
* Hooks still run on the commands that run them: they need a commit, a switch or a merge the person
  asked for, and agents' calls of those are held for the person (ADR 0432).

### Consequences

* Good, because a status or a log in a downloaded folder starts none of its programs
* Good, because settings the person has everywhere are never asked about
* Bad, because a repository with its own filter or helper asks once each time the desk starts
* Bad, because a bare repository opened directly is not read

## More Information

`apps/git/ui/run.js`, `apps/git/ui/own-settings.js`, `apps/git-studio/ui/run.js`,
`apps/git-studio/ui/own-settings.js`, `apps/git-studio/tests/own-settings.test.ts`,
`apps/git/tests/run.test.ts`.
