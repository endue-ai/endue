# apps/fleet

`desk.fleet`, the control center for agents (ADR 0100, ADR 0542, ADR 0543): a UI app with one
hidden overlay, mounted at start, that draws `view.json` with `ctx.universal.open` and keeps counting
while closed. The board reads every run (`kind: run` items): Eris's errands, other agents' commands,
apps over MCP, the brain's tasks, the local agents' runs and the sessions the person started.

**Needs you** (`attention`, the first type) lists, in order: runs waiting for an approval or an
answer, longest first; failed runs not yet seen; running runs with no activity for
`desk.fleet.quiet-after` minutes (10); finished runs not yet seen. Runs that ended before Fleet first
ran count as seen. Each card says why in one sentence and offers what answers it. The board, a list
and a timeline follow (`2`, `3`, `4`).

| Key | Command | What it does |
| --- | --- | --- |
| `j` `k` | `desk.fleet.next`, `.previous` | Move between cards |
| `Enter` | `desk.fleet.open-run` | Mark seen; show its terminal tab, its agent's screen or its detail |
| `a` | `desk.fleet.review` | `endue.permissions.review`: the approval with every one of its command and scope |
| `d` | `desk.fleet.deny` | `endue.permissions.deny` |
| `s` | `desk.fleet.stop` | `endue.permissions.cancel-run`, on a running run the desk started |
| `x` | `desk.fleet.dismiss` | Mark seen |
| — | `desk.fleet.remind` | One notice when a run's limit resets |

`desk.fleet.attention` (read-only, offered to agents, as `desk.fleet.open`) answers
`{ waiting, failed, quiet, unseen, total, changesAt? }` from the same rules; the agent bar shows
`total` (`desk.bar.fleet`). Every other command is the person's. Seen marks live in the app's store
(`seen.desk.fleet`); no item is written. `view.json` is a universal view to copy and change.

**Notices** (ADR 0543): a run entering Needs you raises one `ui.notify` (a switch per reason,
`desk.fleet.notify-*`; finishes under `notify-after` seconds and quiet runs are not told), none
while its card, agent screen or terminal tab is in view; four within ten seconds become one. They go
when the run leaves; `remind-after` tells a waiting run once more; `quiet-hours` holds them for one
summary. `desk.fleet.sound` (or `sounds` per reason) plays `ui/tones/*.wav`: sine notes written by
`node apps/fleet/tones.mjs`, nothing recorded, under the repository's licence (Apache-2.0).

```bash
pnpm exec vitest run apps/fleet
cargo run -p desk-cli -- app validate apps/fleet
node scripts/e2e.mjs test fleet.spec
```
