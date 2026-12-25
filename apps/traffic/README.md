# apps/traffic

`endue.traffic`, Traffic (ADR 0449): where this computer's programs connect to, whose each is, and how
much goes each way. Off until opened (`autoload`). It looks, and blocks nothing. macOS and Linux.

In sight it looks every 2 s (`endue.traffic.interval`); out of sight every 15 s while `watching` or a
notice rule is on, else never. Owners are `@endue-ai/owners`' (ADR 0412); a destination is an address
outside. The journal, `~/.endue/traffic/journal/<UTC hour>.jsonl`, has a line a minute per owner and
destination, up to 20 MiB and `endue.traffic.keep` hours; `.lookup-names` asks DNS for names.

Places come from a database the person brings (ADR 0525): an `.mmdb` file chosen in the window, or one
of `ui/place-sources.json` downloaded after a review, kept in `~/.endue/traffic/places/`. No address is
sent anywhere to be placed; without a file, destinations are Unplaced.

The window (ADR 0526) draws a globe with WebGPU, else WebGL2, else a flat map on a 2D canvas, with its
own code: an arc from here (`endue.traffic.home`) to each destination, its list beside it, the same set;
a scrubber replays the last day. The earth is `assets/outline.txt`, written by `dev/make-outline.mjs`
from Natural Earth 5.1.2 (1:110m countries, 1:50m populated places), which is in the public domain.

Notices (ADR 0527) are off until the person turns them on (`endue.traffic.notices`, `.rules`): an owner
(a program, or the project of a run or a tab) reaching a network or country it did not reach in the last
`endue.traffic.baseline` days, a large upload, an agent-access run reaching out, a listed address. One
per owner and rule an hour, no address unless `.notice-addresses`; agents cannot change these settings.

| Permission | Why |
| --- | --- |
| `proc:spawn` (five programs by path) | `nettop` or `ss` for the connections, `ps` for the processes |
| `cmd:invoke` (`desk.agents.runs`, `endue.terminal.sessions`, `desk.apps.open`) | Owners; the window forward |
| `ui:notify` · `cmd:invoke` (`endue.ports.stop`, `desk.agents.stop`) | Notices; Stop this process (Ports' review), Stop this run |
| `fs:read` · `fs:write` (`~/.endue/traffic`) | The journal and the databases of places |
| `net:fetch` (`download.db-ip.com`) · `fs:read` (`/**`) | The download the person starts; a file they choose |
| `brain:ask` | "What is this?", after a yes each time: program, owner kind, network, country |

Commands: `connections`, `destinations` (with `run`, each one usual or new) and `show` answer agents,
read-only; `clear` trashes the journal. `ui/` holds the looks (`look.js`, `sampler.js`, `model.js`),
the journal (`journal*.js`), places (`mmdb*.js`, `places*.js`), the globe (`scene.js`, `draw*.js`),
notices (`baseline.js`, `rules.js`, `watch.js`, `notices.js`, `usual.js`, `actions.js`) and the window.

`pnpm exec vitest run apps/traffic` · `cargo run -p desk-cli -- app validate apps/traffic`
