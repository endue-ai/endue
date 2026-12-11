# apps/traffic

`endue.traffic`, Traffic (ADR 0449): where this computer's programs connect to, whose each is, and how
much goes each way. Off until opened (`autoload`). It looks, and blocks nothing. macOS and Linux.

In sight it looks every two seconds (`endue.traffic.interval`); out of sight never, unless `watching`.
Owners are `@endue-ai/owners`' (ADR 0412). Only an address outside is a destination. The journal is
`~/.endue/traffic/journal/<UTC hour>.jsonl`, a line a minute per owner and destination, up to 20 MiB
and `endue.traffic.keep` hours. `endue.traffic.lookup-names` on asks the DNS server for names.

Places come from a database the person brings (ADR 0525): an `.mmdb` file chosen in the window, or one
of `ui/place-sources.json` downloaded after a review, kept in `~/.endue/traffic/places/`. No address is
sent anywhere to be placed; without a file, destinations are Unplaced.

The window (ADR 0526) draws a globe with WebGPU, else WebGL2, else a flat map on a 2D canvas, with its
own code: an arc from here (`endue.traffic.home`) to each destination, its list beside it, the same set;
a scrubber replays the last day. The earth is `assets/outline.txt`, written by `dev/make-outline.mjs`
from Natural Earth 5.1.2 (1:110m countries, 1:50m populated places), which is in the public domain.

| Permission | Why |
| --- | --- |
| `proc:spawn` (five programs by path) | `nettop` or `ss` for the connections, `ps` for the processes |
| `cmd:invoke` (`desk.agents.runs`, `endue.terminal.sessions`, `desk.apps.open`) | Owners; bringing the window forward |
| `fs:read` · `fs:write` (`~/.endue/traffic`) | The journal and the databases of places |
| `net:fetch` (`download.db-ip.com`) · `fs:read` (`/**`) | The download the person starts; a file they choose |
| `brain:ask` | "What is this?", after a yes each time: program, owner kind, network, country |

Commands: `connections`, `destinations` and `show` answer agents, read-only; `clear` trashes the journal.

| Files | Purpose |
| --- | --- |
| `readers.js` · `nettop.js` · `ss.js` · `zones.js` · `names.js` | What the system lists, where an address is |
| `look.js` · `run.js` · `sources.js` · `sampler.js` · `model.js` · `live.js` | One look, its timing, what changed |
| `journal.js` · `journal-lines.js` · `journal-files.js` | The journal, its lines and its files |
| `mmdb.js` · `mmdb-blocks.js` · `places.js` · `places-files.js` · `download.js` | Places and their files |
| `view.js` · `seen.js` · `scene.js` · `geo.js` · `outline.js` · `mesh.js` · `draw*.js` · `frames.js` | The globe |
| `app.js` · `commands.js` · `words.js` · `page*.js` · `stage.js` · `list.js` · `detail.js` · … | The window |

`pnpm exec vitest run apps/traffic` · `cargo run -p desk-cli -- app validate apps/traffic`
