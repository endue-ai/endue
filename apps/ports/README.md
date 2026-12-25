# apps/ports

`endue.ports`, Ports (ADR 0448, 0520, 0521): every TCP port this computer listens on and who holds it,
on a radar or in a list; a stop that is reviewed first; watches that tell you once. macOS and Linux.

In sight it looks every two seconds (`endue.ports.interval`, 1 to 30): the programs `@endue-ai/owners`
reads (ADR 0412), and the runs, tabs and containers three read-only commands list. Out of sight it
looks only while a watch is on, every `endue.ports.watch-interval` seconds (15), and only while its
page is loaded. One notice per sample at most; opening it narrows the window to what it told.

A stop (a detail's Stop…, the sweep, or `stop`) opens a review and sends nothing before its Stop. A
run, tab or container stops through its owner, any other gets terminate; after `endue.ports.grace`
seconds (5) Force stop is its own press. System, other users', init and endue's own are refused.

| Permission | Why |
| --- | --- |
| `proc:spawn` (the owners' programs and `/bin/kill`, by path) | The tables and git; the signal (`TERM`, `KILL`) |
| `cmd:invoke` (eight ids) | What the desk started; its owners' stops; a terminal to start again in |
| `ui:notify` | What a watch saw |

| Command | Key | What it does |
| --- | --- | --- |
| `list` · `who` · `free` · `left` · `wait` | | For agents, read-only: listeners, a port's holder, free ports, what was left, a wait |
| `stop` | | Irreversible: the review, then the stop; answers what ended and which ports are free |
| `open` · `sweep` | | Ports, narrowed; the review of everything left behind |
| `filter-text` · `-owner` · `-project` · `-left` · `-network` | `/` `O` `P` `L` `N` | The filters |

| Files | Purpose |
| --- | --- |
| `look.js` · `run.js` · `sources.js` · `sampler.js` | One sample, its programs and source commands, when it is taken |
| `app.js` · `model.js` · `commands.js` · `keys.js` · `words.js` · `left.js` · `trouble.js` | State, rows, commands, keys, words, what did not go through |
| `kill.js` · `stop-model.js` · `stops.js` · `stop-command.js` · `sweep.js` | The signal, the review, the stop, the sweep |
| `watches.js` · `news.js` · `notices.js` · `watching.js` · `waits.js` | The watches, what changed, the notices, waits |
| `radar*.js` · `motion.js` · `marks.js` · `list.js` · `detail.js` · `*-view.js` · `page.js` | The page |

```bash
pnpm exec vitest run apps/ports
cargo run -p desk-cli -- app validate apps/ports
```
