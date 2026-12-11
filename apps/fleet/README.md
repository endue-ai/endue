# apps/fleet

`desk.fleet`, the control center for agents (ADR 0100, ADR 0542): a UI app with one hidden overlay,
mounted at start, that draws `view.json` with `ctx.universal.open` and keeps counting while closed.
The board reads every run (`kind: run` items, `specs/item/v0`): Eris's errands, other agents'
commands, apps over MCP, the brain directory's tasks, the local agents' runs and the sessions the
person started themselves.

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
`total` beside Fleet (`desk.bar.fleet`). Every other command is the person's. Seen marks live in the
app's store (`seen.desk.fleet`); no item is written. `view.json` is a universal view a person can copy
into `~/.desk/views/` and change.

```bash
pnpm exec vitest run apps/fleet
cargo run -p desk-cli -- app validate apps/fleet
node scripts/e2e.mjs test fleet.spec
```
