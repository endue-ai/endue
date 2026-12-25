# apps/usage

`endue.usage`, Usage (ADR 0537): what the local agent programs (Claude Code, Codex) used, account by
account, and how much of each limit is left. It reads what the desk already counts (#863, #864) through
read-only commands, and keeps only what its notices told. No network, no files, no processes.

Each limit window is a ring: the used part, a tick where an even pace would be by now, the countdown to
its reset (by the second in its last five minutes), the burn rate over the last 30 minutes and a forecast
(reached at a time, lasts until the reset, or not enough activity to tell). A stale window is hollow.
Every number names its source and age on focus. The history adds up the tokens of today, 7 or 30 days by
program, model or project, as a stacked bar, a day-by-hour grid and a sortable table of sessions.

Money is off (`endue.usage.money`). On, a price is an estimate at API prices of the table's date;
`ui/prices.json` ships empty and `endue.usage.prices` is the person's own table, which wins. The strip
(`show-strip`, or `endue.usage.strip`) is a further window of Usage, floated and pinned above the others.
Notices (ADR 0538): once per window period at `warn-at` (80, 95) and when the pace reaches a window
within `warn-ahead` minutes, naming the account with room. Runs a limit stopped show their reset.

| Permission | Why |
| --- | --- |
| `cmd:invoke` `desk.agents.*` (eight ids) | Accounts, usage, limits, the reporter's plan, runs, programs; the reporter on a press |
| `cmd:invoke` `desk.apps.open` · `desk.windows.*` (five ids) | The strip: open, float, pin, size and close it |
| `events:subscribe` (two names) | `agents.usage.changed`, `agents.limits.changed`: it never polls |
| `ui:notify` | The notices; the app's own store keeps what was told |

| Command | What it does |
| --- | --- |
| `open` · `show-strip` | Open the window; show or hide the strip |
| `left` · `summary` | For agents, read-only: each window's forecast and `room` (`minutes`: who `lasts`); usage rows |

| Files | Purpose |
| --- | --- |
| `source.js` · `app.js` · `board.js` | What it reads, its state, and the accounts by program |
| `spans.js` · `pace.js` · `history.js` · `money.js` | Spans, burn and forecast, the history's sums, prices |
| `words.js` · `dom.js` · `charts.js` · `motion.js` · `tip.js` | Words, nodes, SVG charts, easing and the countdown, tooltips |
| `view.js` · `view-history.js` · `view-table.js` · `states.js` · `reporter.js` | The limits, the history, the sessions' table, the other states, the reporter's card |
| `strip.js` · `strip-view.js` · `commands.js` · `start.js` | The strip, the agents' commands, and how the page starts |
| `told.js` · `room.js` · `notices.js` · `stopped.js` | What is new to tell, room, the notices, runs a limit stopped |

`pnpm exec vitest run apps/usage` · `cargo run -p desk-cli -- app validate apps/usage`
