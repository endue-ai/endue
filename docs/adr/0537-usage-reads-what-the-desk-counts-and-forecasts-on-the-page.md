---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Usage reads what the desk counts and forecasts each limit on the page

Builds on ADR 0535 (local agent usage counted from session files), ADR 0536 (limits read where each
program states them, and the reporter), ADR 0531 (a further window the app floats), ADR 0013 (injected
time) and ADR 0260 (every built-in app declares what it uses).

## Context and Problem Statement

The desk now counts every local agent account's tokens (`desk.agents.usage`) and reads its limit windows
(`desk.agents.limits`), and says when either changes. Nothing shows them. A person who works with several
Claude Code and Codex accounts runs each program's own usage command and does the arithmetic of pace
against reset time in their head. Usage (`endue.usage`) is the window for that. Where do its numbers
come from, how does it say whether a limit will last, and how does it stay out of the way at rest?

## Decision Drivers

* The desk counts once: the app reads the core's answers and keeps nothing of its own
* No polling: a change event or the person's press is the only reason to ask the core again
* Every number says where it came from and how old it is; a guess is labelled a guess
* No `net:*`, `proc:*` or `fs:*` permission, and no change to `specs/`
* Holds at 360px, in six languages, by keyboard, under reduced motion and forced colours

## Considered Options

* Read with the core's read-only commands and listen for `agents.usage.changed` and `agents.limits.changed`
* Poll the commands on a timer
* Read the programs' files from the app with `fs:read`

## Decision Outcome

Chosen option: "read with the read-only commands and listen". The core already parses the files under
the person's grants and caches the counts (ADR 0535); a second reader in the app would count twice and
need `fs:read` on every program's folder. Polling would wake the core for nothing most of the time.

* **What it asks for.** `cmd:invoke` of `desk.agents.accounts`, `.usage`, `.limits` and `.reporter`, the
  reporter's install and remove (run only from the person's press on its card, with the text they
  reviewed), and the five desk commands the strip needs; `events:subscribe` of the two change events. A
  refusal is asked about once; refused again, the page says so and offers Ask again.
* **When it reads.** At start, on a change event, and when the person changes the span or grouping. A
  change that arrives while the window is hidden marks it dirty; it reads once when shown again. The
  countdown is the page's own: once a minute, once a second in the last five minutes, and not while
  hidden.
* **Pace.** The burn rate is the rise of a window's used percent over the last 30 minutes of its readings
  (the samples the core keeps and the current one), in percent an hour. Readings less than ten minutes
  apart are not enough: the forecast says "Not enough activity to tell". Otherwise the window is reached
  at `now + (100 − used) / burn` when that is before its reset, and lasts until the reset when not. The
  tick marks an even pace: the share of the window's time gone.
* **Honesty.** A window the core marks stale is drawn hollow with its sentence; a window past its reset
  says so and waits for the program's next report, never showing 0 percent. A program that records no
  limits shows tokens and "This program does not record its limits here".
* **Money.** Off by default. On, a price is an estimate at API prices of the table's date, computed in
  whole units of 10⁻¹² of the currency. `ui/prices.json` ships empty: the repository keeps no price list
  that would go stale; the person's own table (`endue.usage.prices`) is used when it is there. A total
  that mixes a model the table lacks shows tokens alone.
* **The strip.** The contract asked for a second, `floating` surface. The desk gives an app one frame,
  so the strip follows ADR 0531: a further window of Usage (`desk.apps.open { another: true }`) that the
  main page floats, pins and sizes to its rows, told over a `BroadcastChannel` that it is the strip. The
  manifest therefore declares one surface and no `ui:surface`.
* **For agents.** `endue.usage.left` (each window's use, reset, burn rate and forecast) and
  `endue.usage.summary` (the core's rows for a span and grouping), both `readOnly`. Fleet and Eris read
  limits through these, so one place says what is left.

### Consequences

* Good: one count, one cache, no polling; the page costs nothing while hidden.
* Good: the forecast is a pure function of the core's readings and the clock, tested at a fixed clock.
* Neutral: until the person adds a price table, money on shows "≈" nowhere; this is labelled, not hidden.
* Bad: the strip's window is placed by the desk like any other the first time; a later change can let
  the desk open a floating second surface, and the strip would move to it without changing its page.

## Validation

`pnpm exec vitest run apps/usage` (the forecast at the fixture clock, the recording bridge, no polling
over ten minutes, money, history totals, 20 accounts and 5,000 sessions, the strip and the reporter's
card), `node scripts/e2e.mjs test usage` (360px in both schemes under reduced motion and forced colours)
and `cargo test -p desk-core --test builtin_declarations`.
