---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Usage tells once before a limit runs out, and names where there is room

Builds on ADR 0537 (Usage reads what the desk counts and forecasts on the page), ADR 0536 (limits read
where each program states them; a run's `limit`), ADR 0179 (an unmounted app hears no event) and ADR
0470 (a notice's action button).

## Context and Problem Statement

Usage shows each limit window and whether it will last at the current pace, but only to a person who
looks. A limit is still found out when a run stops halfway; the person then checks each program for one
with room, and the stopped run sits among the failed ones with no reason. Eris and agents can read every
window through `endue.usage.left`, but have to work out for themselves which account has room. How does
Usage tell the person ahead of time without nagging, and tell agents where there is room without
deciding for them?

## Decision Drivers

* Once each: a notice per window per threshold per window period, never repeated after a restart
* It only listens: no timer and no network; nothing is told from a guess
* Advice, not control: nothing switches an account, refuses work or reruns a run
* No change to `specs/`: `ui.notify`, the app's own store and settings, and #864's `limit`

## Considered Options

* Compute notices on the page from each change event, and keep what was told in the app's store
* A timer on the page that checks the forecast every few minutes
* Notices computed in the core, next to the limits

## Decision Outcome

Chosen option: "on the page, from each change event". The page already holds the gauges and their
arithmetic (ADR 0537); the change events come whenever a program reports, which is when a window can
move. A timer would wake the page for nothing, and the core has no catalog sentences or person's settings
for Usage.

* **What is told.** A window crossing a threshold of `endue.usage.warn-at` (`[80, 95]`), a window the
  current pace reaches within `endue.usage.warn-ahead` minutes (30; 0 turns it off) and before its reset,
  and, with `endue.usage.notice-reset` on (off), a window that was above the lowest threshold and has
  reset. A stale window tells nothing, and a window without enough readings has no forecast to tell.
  Several in one change become one notice that lists them.
* **Once each.** A window's period is its `resetsAt`; a later one is a new period, and so is the core
  marking it stale by reset. What was told is kept in the app's store under `notices`, written only when
  something was told or a reminder changed, so a restart tells nothing twice and what changed while the
  app was not mounted is told at its next start.
* **Where there is room.** A threshold or forecast notice ends with the account that has the lowest
  used percent in its tightest fresh window, among programs `desk.agents.list` answers with `canRun`,
  leaving out the accounts the notice is about; with none it says so.
* **For agents.** `endue.usage.left` gains `room`: accounts ordered by the minutes until their tightest
  window is reached at its pace (one that reaches none before its reset first, a full one last, then by
  percent), and with `{ minutes }` each says whether it `lasts` that long by the forecast's arithmetic.
  An account with too few readings to tell a pace is not reached by any forecast, so it lasts.
* **A stopped run.** A run of `desk.agents.runs` with `limit` is listed in Usage and on its Agents card as
  "Stopped by its limit; resets at 18:00". "Tell me when it resets" is a mark the person sets, kept in
  the store; the notice comes at the first change event at or after the reset. Nothing is rerun.
* **Quiet.** One `ui.notify` per change at most, level `warning` (`info` for resets and reminders), with
  no action button: there is nothing to run. The desk's notification settings apply to it like any
  other, and `endue.usage.notices` turns them all off. With `endue.usage.notice-detail` on (off), a
  notice also names the session that used the most in the last 30 minutes, by title and folder.

### Consequences

* Good: no timer and no network; an hour with no change event makes no bridge call.
* Good: agents get the same answer the person's notice gives, and still choose for themselves.
* Neutral: a reminder waits for a change event after the reset; an idle desk tells it late. Overturn:
  one timer for the reset time.
* Bad: an app the runtime has unmounted hears nothing (ADR 0179); what it missed is told at its next
  start, not when it happened.

## Validation

`pnpm exec vitest run apps/usage apps/agents` (thresholds once per period, the forecast only before the
reset, two windows in one notice, the room among programs that can run, resets only when asked, nothing
for an hour when off or without events, en and ko sentences with no session or folder unless asked,
`room` and `lasts`, a stopped run and its reminder, the Agents card), `node scripts/e2e.mjs test usage`
(a stopped run's row at 360px in both schemes) and `cargo test -p desk-core --test builtin_declarations`.
