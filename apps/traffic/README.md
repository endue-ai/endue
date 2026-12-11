# apps/traffic

`endue.traffic`, Traffic (ADR 0449): where this computer's programs connect to, whose each is, and how
much goes each way. Off until opened (`autoload`). It looks, and blocks nothing. macOS and Linux.

In sight it looks every two seconds (`endue.traffic.interval`, 1 to 30); out of sight never, unless its
host is `watching` (every 15 seconds). It says when it was not looking. Owners are `@endue-ai/owners`'
(ADR 0412). Only an address outside is a destination; this computer and your network are two counts.
The journal is `~/.endue/traffic/journal/<UTC hour>.jsonl`: a line a minute for each owner and
destination, up to 20 MiB and `endue.traffic.keep` hours (24; 1 to 168). An hour that goes, goes to the
Trash. With `endue.traffic.lookup-names` on, the system's program names addresses and asks the DNS
server. An agent cannot change that, nor `keep`.

Places come from a database the person brings (ADR 0525): an `.mmdb` file chosen in the window, or one
of `ui/place-sources.json` downloaded after a review, kept in `~/.endue/traffic/places/` and read a range
at a time. No address is sent anywhere to be placed; without a file, destinations are Unplaced.

| Permission | Why |
| --- | --- |
| `proc:spawn` (five programs by path) | `nettop` or `ss` for the connections, `ps` for the processes |
| `cmd:invoke` (two ids) | What the desk started: `desk.agents.runs`, `endue.terminal.sessions` |
| `fs:read` · `fs:write` (`~/.endue/traffic`) | The journal and the databases of places |
| `net:fetch` (`download.db-ip.com`) · `fs:read` (`/**`) | The download the person starts; a file they choose |

Commands: `connections` and `destinations` answer agents, read-only; `clear` sends the journal to the
Trash.

| Files | Purpose |
| --- | --- |
| `readers.js` · `nettop.js` · `ss.js` · `zones.js` · `names.js` | What the system lists, where an address is |
| `look.js` · `run.js` · `sources.js` · `sampler.js` · `model.js` | One look, when it is taken, what changed |
| `journal.js` · `journal-lines.js` · `journal-files.js` | The journal, its lines and its files |
| `mmdb.js` · `mmdb-blocks.js` · `places.js` · `places-files.js` · `download.js` | Places and their files |
| `app.js` · `commands.js` · `words.js` · `page.js` · `page-places.js` | State, commands, words, the window |

`pnpm exec vitest run apps/traffic` · `cargo run -p desk-cli -- app validate apps/traffic`
