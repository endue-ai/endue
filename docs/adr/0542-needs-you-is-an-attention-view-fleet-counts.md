---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Needs you is an attention view, and Fleet counts it

Builds on ADR 0087 and 0102 (universal views), ADR 0100 (Fleet), ADR 0540 (what a run says) and
ADR 0541 (sessions people start themselves).

## Context and Problem Statement

Fleet (#867) was a policy app whose one command opened a kanban of every run. A card showed a title
and a state; the element drew no action buttons, so a click or Enter ran the first action, Approve,
and nothing said why a run needed the person. Issue #870 asks for "Needs you": what waits for the
person first, by how long, then what failed or finished while they were away and what has gone
quiet, each with its reason in one sentence and the actions that answer it, worked through from the
keyboard, with a number on the agent bar that always equals the list.

## Decision Drivers

* One model: the list, `desk.fleet.attention` and the bar's number come from the same rules
* Views stay data a person can copy (ADR 0087): no Fleet-only element
* Approving always goes through the approval's review; seeing a card never writes an item
* 500 runs cost a few drawn rows

## Considered Options

* A new universal type `attention` with ordered rules, templated lines and conditional actions
* A Fleet-only page that sorts and draws the runs itself
* Keep the kanban and add a "needs you" column

## Decision Outcome

Chosen option: "a new universal type". Any view can now say what needs the person, and Fleet's board
stays a view file.

* **Spec** (`specs/view/v0/universal.schema.json`, all optional). `UniversalType` gains `attention`.
  `options.rules` are `{ id, where, since?, after?, counts? }`: an entry is drawn under the first rule
  that keeps it, a rule's entries oldest `since` first; `after` (minutes or `{params.x}`) must have
  passed since it; `counts: false` rules are drawn under a line and are not counted. `fields` are an
  entry's lines (`value` a template, `when` conditions, `valueMessage`); `actions` gain `when`,
  `titleMessage` and `seen`; `keys` bind view keys to commands; `seen: true` keeps per-view marks;
  `emptyMessage`. Templates gain `|since` ("12 minutes") and `{a@b}` (field `b` of the entries whose
  ids `a` holds). Conditions read the rule that kept an entry as `rule` and its mark as `seen`.
* **Element.** `attention` draws cards with their lines and one button per offered action; an
  action's `key` runs it on the card in focus, view keys run their commands, a text field keeps its
  keys. One timer waits for the next change of a relative text, none while hidden. Lists of 100 or
  more are windowed (8 rows of overscan).
* **SDK.** Marks live in the drawing app's store under `seen.<view id>` (1000 at most, gone entries
  dropped); no `data.*` or `agent.*` call. A run's new fields (ADR 0540, 0541) travel with its entry.
* **Fleet** becomes a UI app with one hidden overlay, mounted at start, drawing `view.json` with
  `ctx.universal.open`, so it can count while closed. Rules: `waiting` (approval and answer together,
  by `updatedAt`), `failed` and `done` not seen and ended since Fleet first ran (`params.since`, set
  once in its store, so its first day is not a wall of cards), `quiet` (running, no activity for
  `desk.fleet.quiet-after` minutes, 10 by default), then `running` uncounted. `desk.fleet.attention`
  (read-only, offered to agents) answers `{ waiting, failed, quiet, unseen, total, changesAt? }`.
  Every other `desk.fleet.*` command is the person's. Review runs the new
  `endue.permissions.review { approval }`, which shows that approval with every waiting one of the
  same command and scope; the board no longer offers Approve. Stop is offered only on a running run
  the desk started.
* **Agent bar.** A Fleet control comes first, hidden while Fleet is off, opening the board and
  showing the total above zero. The shell hears no item changes, so Fleet pushes: its page counts on
  every change it draws and runs `desk.bar.fleet` when the numbers change; the bar asks
  `desk.fleet.attention` itself when Fleet registers and at `changesAt`. `desk.apps.open` opens a UI
  app whose every surface starts hidden by its own `<id>.open`.

### Consequences

* Good: the board, the count and Eris's read of it are one computation; any app can draw an
  attention view; the old kanban view still validates and draws.
* Good: no item is written for a mark; marks are the person's, per app.
* Bad: one more resting page (Fleet's overlay) at start; `just perf-app` must hold.
* Bad: the bar's number depends on Fleet's page running; a Fleet that crashed leaves the last count
  until it registers again.
* Neutral: Eris's own waiting count (ADR 0502) is still computed apart; it should read
  `desk.fleet.attention` next.

## More Information

Issue #870. Changes `specs/view/v0`; regenerated `crates/desk-bridge/src/generated.rs` and
`packages/bridge/src/generated.ts`.

Amended by [ADR 0969](0969-the-work-map-takes-fleets-place-on-the-agent-bar.md): the Fleet app and its number on the
agent bar are gone. The `attention` view type, marks, keys and `endue.permissions.review` stay.
