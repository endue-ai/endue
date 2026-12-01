---
status: accepted
date: 2026-11-21
decision-makers: Team endue
---

# An agent runs unasked only what an app offers agents, and never the person's answers

## Context and Problem Statement

ADR 0268 let an agent run every command an installed app registers without a question. An app
registers two kinds of commands: those it offers agents as tools (`agent: true`, ADR 0088), and those
written for the person's own hand, a palette row or a button. The second kind was never meant for an
agent: it often acts on whatever its args name, under the app's own grants, and only the person's
hand made it safe. And the permissions app's commands carry the person's answer to an approval
(ADR 0078, ADR 0100), so a caller that runs them answers for the person. Which commands may an agent
run without being asked, and which never?

## Decision Drivers

* The install is the person's yes to what an app offers agents, not to every button it has
* A question for a command offered to agents teaches the person only to press Allow (ADR 0268)
* An approval is the person's; the caller that waits for one never gives it
* What sends, publishes or rewrites still waits for the person each time (ADR 0078)

## Considered Options

* Keep ADR 0268 as it was, and rely on authors to mark `irreversible`
* No question for a command marked `agent`; the usual question for the rest; the person's answers
  never
* A question for every app command again (ADR 0072)

## Decision Outcome

Chosen option: "no question for a command marked `agent`; the usual question for the rest; the
person's answers never", because it keeps ADR 0268's ease for the tools agents are offered (the
only commands `desk-tools` lists to them), asks once per session for anything else an agent reaches
for, and keeps every approval the person's to give.

* `Core::installed_command` passes an agent's `cmd.invoke` without a grant or a prompt only when the
  command is registered `agent` and its provider is an installed app. Any other app command
  asks the person for `cmd:invoke` of that id, remembered for the session (ADR 0072).
* An agent is refused, asked or not, every command of an app whose manifest declares
  `perm:manage`: the one that asks the person and carries their answers.
* Command handlers learn who runs them (`ctx.commands.on(name, (args, from) => ...)`), and the
  permissions app's approve, deny and stop refuse `agent:` and `mcp:` callers.
* Prompt and approval ids carry 64 random bits after their number.
* Built-in commands that send, publish, rewrite history or start what a file describes are
  `irreversible`: Browser's go, Mail's send and rsvp, Chat's edit, Git's commit, pull, checkout and
  restore-patch, Git Studio's commit, pull, branch and switch, Docker's shell, up, compose-start and
  compose-restart, Docker Studio's compose. `apps/permissions/tests/held-commands.test.ts` keeps
  the list.

### Consequences

* Good, because an agent reaches an app's grants unasked only through what the app offered it
* Good, because an approval is settled by the person alone, whoever else holds a grant
* Good, because "Allow for this task" on Browser's go covers the rest of an errand's pages, so one
  card stands for a whole browsing errand
* Bad, because a command an app forgot to mark `agent` asks once per session when an agent uses it
* Bad, because an author still marks what cannot be undone `irreversible`; the test above holds the
  built-in ones

## More Information

Narrows ADR 0268; ADR 0433 extends it to what a manifest names and to runs made for another caller. `crates/desk-core/src/agents.rs`, `crates/desk-core/src/unguessable.rs`,
`crates/desk-core/tests/agent_commands.rs`, `packages/app-sdk/src/commands.ts`,
`apps/permissions/ui/runs.js`.

ADR 0367 reached the same decision on main while this one waited on its branch; both stand, and
this page keeps the hardening's own record of it.
