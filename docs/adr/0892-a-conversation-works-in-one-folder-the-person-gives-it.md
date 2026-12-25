---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# A conversation works in one folder the person gives it, and is asked about it once

Changes [ADR 0078](0078-agents-irreversible-actions-wait-for-approval.md) and
[ADR 0464](0464-eris-asks-only-before-what-matters.md) for one case: a program Eris runs inside the
folder, confined to it, needs no card.

## Context and Problem Statement

Eris runs a tool loop on every brain (ADR 0459, ADR 0884), but on a project she could only read a
file from its start, find names and start one program at a time, each with a card and none with its
output in hand. She could not search inside files, change a project's file or read what the project
tells agents. Codex, OpenCode and Hermes do all of that in one folder. What gives Eris the same on the
person's computer without a card per file, and without a folder grant quietly turning into the run of
the machine?

## Decision Drivers

* One question per folder, never one per file; the person sees and takes back what they gave
* What cannot be undone, leaves the folder or reaches a host still waits for the person
* The OS holds a program to the folder; where it does not, the person is asked
* The same tools on every brain, in every turn of the conversation, whatever words the line uses
* A repository's own text can say how to work there and can permit nothing

## Considered Options

* A folder per conversation, with one permission (`fs:work`) and the core's own tools (`desk.work.*`)
* Plain `fs:read`, `fs:write` and `proc:spawn` grants on the folder, with the tools apps have
* Hand every such line to Codex or Claude Code
* A new app with the tools, beside Explorer and Terminal

## Decision Outcome

Chosen option: "a folder per conversation", because the folder is what the person decides about, the
core is the one place every brain's calls pass, and a delegate the person does not have is no answer
(ADR 0884). Handing heavy work to Codex stays possible and is a later step.

* **The folder.** The person gives the conversation one folder (`work.set`), or Eris asks for one with
  `desk.work.open` and the person allows it on the usual prompt. It is kept with the conversation, so
  going on in it later goes on in the folder. A disk, the home folder or one above it, and the desk's
  own folders are refused. Routines, `brain.run` and other agents work in no folder.
* **The permission.** `fs:work { folders, access }`, for the session or, when the person says so
  (`work.set`'s `keep`), until they take it back: `read` or `edit`. It covers reading and searching every file, changing them (edit) and running
  programs confined to the folder, which with `read` change nothing in it. It is held by `agent:eris`
  alone, inside `agents.eris.allow`, shown and revoked in Permissions like any grant, and it is not
  `fs:read` or `fs:write`: nothing else of Eris's reaches the folder through it.
* **The tools.** The core provides `desk.work.*`: `open`, `read` (a line range, a folder's list, a
  picture), `search` (inside files, by regular expression), `find` (by name pattern), `edit`, `write`
  and `patch` (several files at once), `run`, `output`, `send` and `stop`. Every turn of a
  conversation with a folder offers them first, whatever the ranking (ADR 0495) or the decision model
  (ADR 0730, ADR 0799) made of the line; without one only `open` is ranked with the rest. When a
  turn opens a folder, its tools change from that result on (`ToolResultRequest.tools`).
* **Files.** Each path is resolved with its links and must stay in the folder (ADR 0437). A call
  changes all its files or none, each only while it still holds what the change was made from. What
  they held is kept in the desk's history first (ADR 0076), and what a request changed goes back with
  one undo (ADR 0655) or, from her card, with that request's own (`brain.undo`'s `turnId`), so no card
  is needed; only a change the history cannot keep waits. A file is
  written over only if this conversation read all of it and it is still as it was read; an edit or a
  patch names the text it changes, which must be there as it is now. A picture, a binary file or one
  past 10 MiB is not edited, and git's own files are git's to change.
* **Secrets.** Files that hold them by their name (`.env`, private keys, `.netrc`, cloud credentials,
  an `.npmrc` with a token) wait for a card, one a file, are left out of searches and are denied to
  programs, unless the person allows one to a program that asks for it.
* **Programs.** `run` takes a command line, for the shell, in the folder. It answers the exit code,
  what was printed (kept whole; `output` reads on in it or finds the lines a pattern matches) and
  which files changed. The code of a pipe is its last program's, so an answer also says when one
  before it failed (`npm test | tail`). One that is not over in its time goes on; `send` types into
  one with a terminal and `stop` ends one. Programs end with the folder, its permission, the
  conversation, a halt (ADR 0620) and the desk. On macOS a
  program is confined (ADR 0505): it reads the system, the installed tools and the folder, writes in
  the folder (edit), `/tmp` and a temporary folder of the conversation's, never git's hooks or
  settings, and reaches no host and no local port. It gets none of the desk's variables that name a
  secret. Where nothing confines it (ADR 0691) it needs `edit`, and each program waits until the
  person lets it for the conversation.
* **What waits.** Whatever the approval level, a command waits every time when it deletes more than
  files named one by one, throws away changes git has not kept, sends, publishes or deploys, takes the
  administrator's rights or changes the computer. At `every`, each program waits until it is let for
  the conversation. The person's own rules come before all of that (`desk.eris.work-rules`: `allow npm
  test; ask docker; deny git push`): what they allow asks nothing, also outside the folder. Her
  question (ADR 0621) names the command, why it waits and what Eris says it is for
  (`PermApprovalData.work`), and shows all of a command too long to say. What waits every time takes
  the number on screen; a host, a file elsewhere or a program not confined takes a yes.
* **Past the folder.** An answer says what the confinement refused and what to ask for, also when the
  program hid it (`ls ~/Documents | head` ends well). `outside` then names hosts, files elsewhere to
  read or change, or no confinement at all, on one card. Hosts and files can be let for the
  conversation; no confinement is let once, for that command. A line that waits and would then fail
  confined (it sends, takes other rights or changes the computer) is turned back with what to ask
  for first, so the person is asked once.
* **On screen.** A chip by the line names the folder and what she may do there, and gives, changes or
  ends it. Her card shows her steps under the folder's row: each program with what it prints and Stop,
  and once she is done the files that changed, with their Undo (`work.run`, `work.files`).
* **The repository's instructions.** `AGENTS.md`, else `CLAUDE.md`, from the repository's root down to
  the folder, 32 KiB in all, go with each turn as the folder's text (`TurnContext.work`), said to be
  how to work there and never the person's word; one deeper in is named when a file beside it is read.

### Consequences

* Good, because work in a folder is one question, and every edit in it can be undone.
* Good, because a program that would write or connect elsewhere is stopped by the OS, not by a prompt
  the model could talk its way past.
* Good, because every brain gets the same tools, and the person needs no other agent.
* Bad, because what a confined program deletes or overwrites in the folder is not in the history; the
  rules for destructive commands and the folder's own git are what stand there until checkpoints do.
* Bad, because reading what a command line does is a table of programs: one it does not know runs
  confined without a card.
* Bad, because a tool that starts a sandbox of its own (`swift build`) fails inside this one until
  its own is turned off, as the answer then says.
* Bad, because Linux and Windows ask for each program until they confine.
* Bad, because a turn in a folder carries about ten more tools.

### Confirmation

`crates/desk-work` tests reading, searching, editing, patches and the command rules on their own;
`crates/desk-core/tests/work_*.rs` plays the folder, its question, the tools, the refusals and undo
through turns with a scripted brain; `crates/desk-confine/tests/macos_work.rs` and
`crates/desk-core/tests/work_confined.rs` run programs on macOS and show a write, a connection and a
secret outside refused.

## Pros and Cons of the Options

### Plain grants on the folder

* Good, because nothing new is learned.
* Bad, because it takes three grants, says nothing of confinement, and lends the folder to every other
  command of Eris's.

### Hand every line to a local agent

* Good, because those agents exist and are good at it.
* Bad, because most people have none, its steps and undo are not the desk's, and Eris would still be
  unable to look at a file.

### An app with the tools

* Good, because the format is the community's.
* Bad, because an app cannot hold the conversation's folder, the turn's context or the confinement;
  the core would have to lend it all three.

## More Information

Ideas come from Codex (`apply_patch`'s patch format, the workspace sandbox, asking to go past it;
Apache-2.0), OpenCode (long outputs kept in a file; MIT) and Hermes (no write to a file not read;
MIT). The code is the desk's own. Limits, compaction and kept outputs for long work are
[ADR 0893](0893-long-work-stays-within-its-limits-and-its-window.md).
