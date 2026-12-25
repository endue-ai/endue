---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

# Eris asks only before what matters

Amends ADR 0078 (a card for every irreversible call, a task answer until the turn ends), ADR 0096 (a card
before Eris remembers), ADR 0123 and ADR 0375 (task answers until the turn ends).

## Context and Problem Statement

Under ADR 0078 every irreversible call of an agent waits for a card. In one person's 50 minutes with the
desk, Eris raised 18 cards: 13 for Terminal runs, each answered "Allow once" because a run's command line
narrowed to nothing a task answer could keep, 3 for a local agent's work, and one to put a greeting to
endue AI. A task answer ended with the turn, so the next message asked again. The person could not get
work done.
How does the desk ask less without letting an agent do what the person did not mean to allow?

## Decision Drivers

* What sends, deletes or runs code is still the person's to allow
* What stays on the desk and can be taken back needs no card each time
* One answer goes as far as the person meant: this conversation, or from now on
* Eris cannot loosen what holds her, and her level lets no other agent through

## Considered Options

* Keep a card for every call and offer task answers in more places
* Let the card allow a whole app's commands from now on
* An approval level for Eris, with each held command saying what it risks, plus answers that last

## Decision Outcome

Chosen option: "an approval level for Eris", because it removes the cards for what cannot hurt and keeps
them, with answers that last, for what can.

* **Risk.** A command marked `irreversible` says what it risks with `risk`: `local` (a change that stays on
  the desk and the app can take back, such as a commit, a branch switch or a calendar save), `send` (leaves
  the desk: mail, chat, push, a request), `destructive` (deletes or overwrites what cannot be had back) or
  `runs` (runs a program or code the command does not fix: Terminal, Docker, a local agent). `risk` needs
  `irreversible`. A command with no `risk`, and every MCP server's command, waits as before.
  `desk.endue.ask` is `local`: a question to endue AI changes nothing.
* **Level.** `desk.eris.approvals`, in Settings › General: `important` (the default) holds what sends,
  destroys or runs, and lets through `local` commands, facts she remembers (memory keeps versions) and
  fetches that only read (GET, HEAD); file writes, spawns, acts on web pages and computer input still wait.
  `every` is ADR 0078's card for each call; `never` holds nothing. A call let through is logged `allowed`
  with reason `level`. Agents cannot set it (`desk.settings.set` refuses it, as it refuses `desk.roles`).
  The runtime writes it to the core as its own `eris.approvals`, which the core reads; no value is
  `important`. Every other agent is at `every`.
* **Always.** For any agent, the card offers "Always allow" when the call narrows to one thing the agent's
  allowlist does not cap: its command, or for a Terminal run the program it starts (`git`, never "any
  program"). The answer keeps an `always` grant marked `approves`; a later call that grant names exactly
  runs without a card, logged as approved `always`, until the person revokes it in the list of grants. A
  grant a permission prompt made carries no `approves` and lets no held call through.
* **Conversation.** "Allow for this task" becomes "Allow for this conversation": it lasts until another
  conversation opens, not until the turn ends. A Terminal run narrows to its program, so it is offered there.

### Consequences

* Good, because the session above would have raised a card for the first run of each program, and none
  for asking endue AI.
* Good, because built-in apps' `risk` is checked: every irreversible command says one, and what sends or
  runs is never `local` (`apps/permissions/tests/held-commands.test.ts`).
* Bad, because `important` trusts an app's `risk`. A community app could mark a destructive command
  `local`; it could already leave it unmarked or offer it to agents (ADR 0432), so this trusts the app no
  further than before.
* Bad, because "Always allow" for `git` covers every `git` command line, `push --force` too.
* Bad, because an answer now lasts for every later turn of the conversation, not one turn.
* A desk that held no level before is at `important` after this: Eris asks less from the first start.

## More Information

`crates/desk-core/src/approval_level.rs`, `approvals.rs`, `approval_action.rs`; `specs/app/v0`
(`commands[].risk`), `specs/bridge/v0/perm.schema.json` (`always`, `approves`); the Permissions app's card;
`packages/runtime/src/core/defaults.ts`. `docs/ko/desk-structure.md` (the permission overlay paragraph) and
`docs/apps/authoring.md` say how often agents ask.
