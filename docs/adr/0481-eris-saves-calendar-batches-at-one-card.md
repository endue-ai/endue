---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris saves calendar and reminder changes as one batch at one card

## Context and Problem Statement

`desk_sys::calendar` only read the system calendar, and the built-in connectors `desk.calendar` and
`desk.reminders` only brought its items in, so "move my three o'clock to four" and "remind me
tomorrow to call the bank" were out of reach (#1094, ED-10, #1105). A write to the system calendar
reaches the person's other devices and, for an event with guests, the guests' inboxes. How do
agents change it without a card per event, and without a change that tells other people slipping
through unseen?

## Decision Drivers

* One approval for one request, however many events it moves (ADR 0388's batch)
* The card names where the change lands: the calendar and its account
* What deletes, or what tells someone else, is seen by the person every time
* Undo where the store can really take it back, and nowhere else

## Considered Options

* A bridge method `calendar.save` under a new permission
* One command per change (`add`, `move`, `delete`) on each connector
* One command per connector that saves a batch, registered and answered by the core

## Decision Outcome

Chosen option: "one batch command per connector", because a connector's actions are commands
(`specs/bridge` `ConnectorResource.actions`), a batch is one card, and no spec for the args is
needed beyond the receipt's two new values.

* **Commands.** While a built-in has its instance, the core registers `desk.calendar.save
  { calendar, changes: [{ do: add|update|delete, ... }] }` and `desk.reminders.save { list,
  changes: [{ do: add|update|complete|delete, ... }] }` (offered to agents, `irreversible`, no
  `risk`), and `desk.calendar.undo`/`desk.reminders.undo` for the undo stack, and lists the saves as
  the connectors' `actions`. A disconnect takes them away. The core answers them itself on a thread,
  as it answers an endue app's actions (ADR 0409). A calendar is named by its id or title; an event
  by its item id, `<eventId>@<start>` for an occurrence (Calendar's `system:...#<id>` is accepted),
  with `span` `this`, `following` or `all`.
* **The batch.** desk-sys saves a batch whole or not at all (EventKit: every change with
  `commit: NO`, then one commit, a reset on any failure). The OS is asked at the first write when it
  never was; a calendar that takes no changes is `permission_denied`.
* **The card.** Before the call waits, the core fills `calendarTitle`, `account` (the EventKit
  source) and `tells` (the other attendees of the events changed) into the args the card shows,
  over anything the caller sent. Eris's save needs no scope prompt; it waits for its card at
  `every` and `important`.
* **Every time.** A batch that deletes, or whose `tells` is not empty, waits whatever the level, an
  always grant or a conversation answer: it offers neither answer (`Action::every_time`).
* **Undo.** The core keeps the inverse batch: a moved event moves back, an added one goes, a
  deleted single event or reminder comes back (with a new id), a completion is reopened. An agent's
  save leaves a receipt, `perm.approval.done` with `change: calendar-saved` or `reminders-saved`,
  which `perm.undoApproval` takes back; the person's own save goes on the desk's undo stack through
  `<connector>.undo`. A change that reaches a series (`following`, `all`) or deletes one occurrence
  of a repeating event has no Undo: no batch puts it back as it was.
* **Calendar.** `endue.calendar.add`, `.update` and `.delete` on a system calendar keep pending
  changes for it, and `.save { calendar }` with its title or `desk.calendar:<id>` sends them to
  `desk.calendar.save` made for the agent that asked, so the person sees the core's one card.

### Consequences

* Good, because "move my three o'clock" is one call and one card, and the card says which calendar
  of which account changes.
* Good, because nothing that deletes or reaches a guest runs on a level or a standing grant.
* Bad, because a level of `never` still shows cards for deletions; that is the point, but it can
  surprise.
* Bad, because a series change cannot be undone from the desk; the system app's own history is the
  way back.
* Bad, because Calendar does not yet draw a system event's pending change on the grid; the agent's
  answer and the card carry it.
* Windows and Linux stay read `unsupported`; creating or deleting calendars is out.

## More Information

`crates/desk-core/src/calendar_writes.rs` (and `calendar_writes/`), `core_builtins.rs`,
`approval_action.rs`, `approval_level.rs`, `approval_versions.rs`; `crates/desk-sys/src/calendar/`;
`specs/bridge/v0/perm.schema.json` (`ApprovalChange`); `apps/calendar/ui/layer-edits.js`; the errand
`calendar-move-three`. Follows ADR 0388 (batches), 0464 (levels), 0078 (approvals).
