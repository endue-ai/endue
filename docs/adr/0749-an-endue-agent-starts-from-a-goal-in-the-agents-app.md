---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# An endue agent starts from a goal in the Agents app

Continues [ADR 0748](0748-the-rest-of-an-endue-agents-sheet-opens-in-its-window.md); New agent is the
Agents app's (apps/agents, ADR 0112).

## Context and Problem Statement

endue.ai's Create page has a third way to make an agent besides finding one in the catalog and
building one from scratch: the person writes one goal, Eris drafts the agent (its role,
instructions, built-in tools, skills, connected services and autonomy) in a queue of the person's
drafts, and the person reviews the draft and approves it. endue AI offers it only behind an admin
flag: every goal path answers 404 GOAL_DEFINITION_DISABLED while it is off. How does the desk offer
it, given that a draft takes a while and may still be running when the page opens again?

## Decision Drivers

* The same three ways to start an agent as endue.ai, in the Agents app's New agent
* The mode shows only while endue AI offers it, as endue.ai's flag shows it
* A draft still waiting or running is picked up, not lost, and its result is shown once

## Considered Options

* `studio.goals.*` for any caller under studio:manage, the Agents app following a draft by reading
  it again every second and a half
* The core following drafts and telling the app as they move
* Leave goal drafts on endue.ai

## Decision Outcome

Chosen option: "`studio.goals.*`, the app following the draft", because a draft is the person's own
request on one page, as on endue.ai, and reading it again while that page shows needs nothing kept
in the core.

* **Contract.** `specs/platform/v0`: `listGoalDraftJobs`, `createGoalDraftJob` (Korean or English;
  429 GOAL_DRAFT_QUEUE_FULL or GOAL_DRAFT_RATE_LIMITED), `getGoalDraftJob`, `cancelGoalDraftJob`,
  `ackGoalDraftJob`, `getGoalDefinition` and `decideGoalDefinition` (approve or decline).
* **Bridge.** `studio-goals.schema.json`: `studio.goals.jobs` answers whether goal drafts are
  offered (the 404 reads as not) and the recent drafts; `.draft` answers the draft or why none was
  queued; `.job`, `.cancel`, `.ack`, `.definition` and `.decide`.
* **App.** `ui/goal.js` and `ui/view-goal.js`. New agent reads whether goal drafts are offered when
  it opens and shows Start with a goal only then; a draft still waiting or running is picked up.
  Draft my agent queues the goal in the person's language (Korean, else English). While it waits
  the page says how many are ahead, with Cancel; while Eris drafts, her three steps, with Stop. A
  finished draft is read and marked shown, and shows its name, description, role, instructions,
  built-in tools, skills, connected services and autonomy, with endue.ai's note that automatic runs
  start only when turned on in Studio. Approve and create agent makes it and opens it in Studio;
  Undo declines it and keeps the goal. A failed draft says why, with Try again (not past this
  week's limit) and Set up manually; a full queue or too many drafts say so.

### Consequences

* Good, because the desk starts an agent in all three of endue.ai's ways.
* Good, because the mode is not shown, and nothing is asked, while endue AI has goal drafts off.
* Bad, because a draft is followed only while New agent is open; endue.ai's watcher, which tells
  the person when a draft finishes elsewhere, has no counterpart in the desk.
* Bad, because the draft cannot be edited before it is approved; the agent is changed in Studio
  after.

### Confirmation

`crates/desk-platform/tests/goals.rs`, `crates/desk-platform/tests/contract.rs`,
`crates/desk-core/tests/studio/goals.rs`, `packages/runtime/src/bridge/studio.test.ts`,
`apps/agents/tests/goal.test.ts`, and `packages/runtime/e2e/agents.spec.ts`.
