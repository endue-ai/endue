# apps/ports

`endue.ports`, Ports (ADR 0448, ADR 0520): every TCP port this computer listens on and who holds it, on
a radar or in a list, and a stop that is reviewed first. Off until opened (`autoload`). macOS and Linux.

On the radar a sector is a project, distance is age, size is memory and shape the owner's kind.

While its window shows it looks every two seconds (`endue.ports.interval`, 1 to 30): the programs
`@endue-ai/owners` reads (ADR 0412), and the runs, terminal tabs and containers three read-only
commands list. One that does not answer leaves its owner kind out and is asked again after 30 seconds.

A stop (a detail's Stop…, or `stop`) opens a review and sends nothing before its Stop. A run, tab or
container stops through its owner, any other gets terminate; after `endue.ports.grace` seconds (5) Force
stop is its own press. System, other users', init and endue's own processes are refused.

| Permission | Why |
| --- | --- |
| `proc:spawn` (the owners' programs and `/bin/kill`, by path) | The tables and git; the signal (`TERM`, `KILL`) |
| `cmd:invoke` (eight ids) | What the desk started; its owners' stops; a terminal to start again in |
| `ui:notify` | Declared for what Ports will say; nothing uses it yet |

| Command | Key | What it does |
| --- | --- | --- |
| `list` · `who` · `free` | | For agents, read-only: the listeners, who holds a port, the nearest free ports |
| `stop` | | Irreversible: the review, then the stop; answers what ended and which ports are free |
| `open` | | Ports, narrowed to a project, a run, ports, or any of the filters |
| `filter-text` · `-owner` · `-project` · `-left` · `-network` | `/` `O` `P` `L` `N` | The filters |

| Files | Purpose |
| --- | --- |
| `look.js` · `run.js` · `sources.js` · `sampler.js` | One sample, its programs and source commands, when it is taken |
| `app.js` · `model.js` · `commands.js` · `keys.js` · `words.js` | State, rows, commands, keys, what a row says |
| `kill.js` · `stop-model.js` · `stops.js` · `stop-command.js` | The signal, the review, the stop and its record |
| `radar*.js` · `motion.js` · `marks.js` · `list.js` · `detail.js` · `stop*-view.js` · `page.js` | The canvas and the page |

```bash
pnpm exec vitest run apps/ports
cargo run -p desk-cli -- app validate apps/ports
```
