# apps/ports

`endue.ports`, Ports (ADR 0448): every TCP port this computer listens on and who holds it, on a radar
or in a list. Off until opened (`autoload`). It shows and answers; it ends nothing. macOS and Linux.

On the radar a sector is a project, the distance from the centre is age, a mark's size is its
process's memory and its shape the owner's kind. A dashed line is what was left behind.

While its window shows it looks every two seconds (`endue.ports.interval`, 1 to 30): the programs
`@endue-ai/owners` reads (ADR 0412), and the runs, terminal tabs and containers three read-only
commands list. One that does not answer leaves its owner kind out and is asked again after 30 seconds.

| Permission | Why |
| --- | --- |
| `proc:spawn` (the owners' programs by path) | The process table, the listeners, their folders, git's work trees |
| `cmd:invoke` (three ids) | What the desk started: `desk.agents.runs`, `endue.terminal.sessions`, `endue.docker-studio.containers` |
| `ui:notify` | Declared for what Ports will say; nothing uses it yet |

| Command | Key | What it does |
| --- | --- | --- |
| `list` · `who` · `free` | | For agents, read-only: the listeners, who holds a port, the nearest free ports |
| `open` | | Ports, narrowed to a project, a run, ports, or any of the filters |
| `filter-text` · `-owner` · `-project` · `-left` · `-network` | `/` `O` `P` `L` `N` | The filters |

| Files | Purpose |
| --- | --- |
| `look.js` · `run.js` · `sources.js` · `sampler.js` | One sample, its programs and source commands, when it is taken |
| `app.js` · `model.js` · `commands.js` · `keys.js` · `words.js` | State, rows, commands, keys, what a row says |
| `radar.js` · `radar-labels.js` · `radar-keys.js` · `motion.js` | Where each mark stands and goes: no DOM |
| `radar-view.js` · `radar-paint.js` · `marks.js` · `list.js` · `detail.js` · `page.js` | The canvas and the page |

```bash
pnpm exec vitest run apps/ports
cargo run -p desk-cli -- app validate apps/ports
```
