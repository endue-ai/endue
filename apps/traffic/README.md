# apps/traffic

`endue.traffic`, Traffic (ADR 0449): where this computer's programs connect to, whose each is, and how
much goes each way. Off until opened (`autoload`). It looks, and blocks nothing. macOS and Linux.

While its window shows it looks every two seconds (`endue.traffic.interval`, 1 to 30). Out of sight it
looks at nothing, unless its host is `watching`: then every 15 seconds. It says from when to when it was
not looking. Who owns a process is `@endue-ai/owners`' answer (ADR 0412).

Only an address outside is a destination; this computer and your network are two counts. The journal is
`~/.endue/traffic/journal/<UTC hour>.jsonl`: a line for each minute, owner and destination, up to 20 MiB
and `endue.traffic.keep` hours (24; 1 to 168). An hour that goes, goes to the Trash.

With `endue.traffic.lookup-names` on, the reader also runs without its numeric flag for the addresses
that have no name yet, and the system asks the DNS server. An agent cannot change that, nor `keep`.

| Permission | Why |
| --- | --- |
| `proc:spawn` (five programs by path) | `nettop` or `ss` for the connections, `ps` for the processes |
| `cmd:invoke` (two ids) | What the desk started: `desk.agents.runs`, `endue.terminal.sessions` |
| `fs:read` · `fs:write` (`~/.endue/traffic`) | The journal |

| Command | What it does |
| --- | --- |
| `connections` · `destinations` | For agents, read-only: what is connected now, and what the journal holds |
| `clear` | The journal goes to the Trash |

| Files | Purpose |
| --- | --- |
| `readers.js` · `nettop.js` · `ss.js` · `zones.js` · `names.js` | What the system lists, where an address is, its name |
| `look.js` · `run.js` · `sources.js` · `sampler.js` · `model.js` | One look, when it is taken, and what it is beside the last |
| `journal.js` · `journal-lines.js` · `journal-files.js` | The journal, its lines and its files |
| `app.js` · `commands.js` · `words.js` · `page.js` | State, commands, words and the window |

`pnpm exec vitest run apps/traffic` · `cargo run -p desk-cli -- app validate apps/traffic`
