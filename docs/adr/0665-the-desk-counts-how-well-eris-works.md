---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# The desk counts how well Eris works, on this computer

## Context and Problem Statement

Nobody can tell whether Eris reaches her goal as a personal assistant (#1319, JV-22 of epic #1289).
JV-02b measures her delay only; the errand set runs on a scripted brain, and a real brain only by
hand (`docs/qa/eris-errands.md`). Whether she hears her name, finishes what she is asked, says the
right things first at the right moments and is answered in words is felt, not measured. Where are
the counts kept, which counts, what targets, and who adds them?

## Decision Drivers

* Data stays on this computer for now: no telemetry; an endue AI integration comes later.
* Small: a year of use must not grow a store without bound.
* One API every lane calls when its feature lands (first sound, undo, quiet, timing, approvals,
  final checks), so the counts are added where things happen, not reconstructed later.
* The person sees them and can stop them; a by-hand run on a real brain writes the same numbers.

## Considered Options

* Counts in the runtime's shell storage, one record a local day, through one counter API.
* Counts in the core, a new bridge namespace (`metrics.*`) with its own file.
* An event log of every wake, turn and answer, reduced when read.

## Decision Outcome

Chosen option: the runtime's shell storage, because every event the first counts need already
reaches the runtime (her name, a turn's end, a hands-free mark, the feed's answers), the core's
`store.*` keeps it with no spec change, and a day's counts are a handful of numbers where a log
grows with use.

* **Kept** under the shell storage key `eris-metrics`: `{ version: 1, days: { YYYY-MM-DD:
  { counts, ms } } }`. Counts are whole numbers by name; a time goes into a 50 ms bucket (the last,
  200, holds 10 s and over), so days add up and a percentile reads the buckets to within 25 ms.
  Days older than 90 are dropped when the tally is read. What does not fit is left out.
* **Names** live in `packages/runtime/src/metrics/targets.json`, read by the runtime and by
  `scripts/eval-eris.mjs`: `wake.heard`, `wake.missed` (the person says so in words), `wake.false`
  (a wake by her name whose line heard no words), `request.done`, `request.failed`,
  `request.stopped` (a turn's end; a hands-free command's done or problem mark), `request.undone`,
  `feed.said`, `feed.taken`, `feed.dismissed`, `feed.quieted`, `timing.note`, `approval.words`,
  `approval.number`, `check.done`, `check.gap`, and the time `first-sound`.
* **The API** is `countMetric(ctx, name, n)` and `timeMetric(ctx, name, ms)`
  (`metrics/count.ts`), at the local day of `ctx.wall()`. It never throws and counts nothing
  while `desk.eris.metrics` is false (on by default); what was counted stays. This PR counts
  wakes, false wakes, missed calls, requests and what came of the feed's items (told aloud or on
  her card, taken, dismissed, quieted: the feed's own per-source counts, ADR 0629, feed the same
  names); first sound (JV-02b), undone (JV-19), timing notes (JV-11b), approvals (JV-17) and final
  checks (JV-26) are counted by those lanes when they land.
* **Targets**, each over the last 7 and 30 days: first sound p50 at most 1 s and p90 at most
  1.5 s; missed calls at most 5% of calls (heard plus missed); at most 1 false wake a day she
  listened; at least 85% of requests done (of done, failed and stopped); at most 5% of done ones
  undone; at least 25% of what she brought up taken and at most 30% dismissed or quieted; at most
  1 timing note a week of the days she spoke first; at least 80% of approvals answered in words;
  at most 10% of final checks finding a gap. A measure with nothing to measure has no value and is
  neither met nor missed.
* **Shown** in Settings › Eris voice › How Eris is doing, read through `desk.eris.metrics.read`
  (not offered to agents yet: an agent command needs its words in all six languages, ADR 0495;
  a follow-up). Erase counts (`desk.eris.metrics.erase`) asks once more first.
  "오늘 어땠어?", typed or said, gets at most three sentences about today on the desk, without a
  brain.
* **By hand** `just eval-eris <brain>` adds `metrics` to its report in the same day shape (its
  requests done, failed and stopped); it never writes into the desk's own store. The run judges
  its share done against the errand set's own recorded target (#1341), so it prints no second one.

### Consequences

* Good, because each lane adds one line where its event happens, and the page and the summary
  follow from the names file.
* Good, because the store stays small (a day is tens of numbers) and nothing leaves the computer.
* Bad, because an event that happens only in the core must reach the runtime before it is counted.
* Bad, because the targets are first guesses; they change in this file and in `targets.json`
  together once real days are counted.
