# plugins/owners

`endue.owners`, a library plugin (kind `library`, ADR 0412): who owns each process on this computer.
For every process it answers its folder, project and branch, what started it, and whether anything
still holds it. It runs nothing and has no permission of its own: the plugin that imports it runs the
readers' programs and calls the feeding commands under its own grants. macOS and Linux; any other
platform answers `unsupported`.

A consumer's page maps `"@endue-ai/owners/": "/endue.owners/lib/"` in its import map; vitest and `tsc`
resolve it at the repository root.

```js
import { join, PROGRAMS, readersFor } from "@endue-ai/owners/index.js";
const { program, env, args, parse } = readersFor(platform).listeners;
const listeners = parse(await run(program, args({ port: 3000 }), env)); // `run`: the plugin's own
const answer = join({ platform, user, at, processes, folders, listeners, projects, history });
```

| Export | What it is |
| --- | --- |
| `readersFor`, `READERS` | `processes` (`pids`), `folders` (`pids`; needed on Linux), `listeners` (`port`), `project` (one `folder`), and on macOS `tools`. Always pass `env`: in another locale dates and names come out differently. Run `tools` before the first `project`; when it says no, skip git and pass `tools: false` |
| `PROGRAMS` | Every program the readers name, by platform: the `proc:spawn` a consumer asks for |
| `join` | One owner for each process: `run`, `agent`, `terminal`, `container`, `app`, `shell`, `system` or `unknown`, the first that holds. It needs the whole process table. Runs, tabs and containers go in as `desk.agents.runs`, `endue.terminal.sessions` and `endue.docker-studio.containers` list them |
| `maskCommand`, `AGENT_PROGRAMS` | What `processes` hides in a command line; the agent programs known |

`lib/types.js` has every shape. A source that is not given leaves its owner kind out, and `sources`
names those there were. A `folder` of null could not be read; with folders read for some pids only,
pass those as `foldersOf`. `unheld` are the listeners no process in the table holds. Keep `history` and
pass it to the next `join`: it is how a process is known to be `left` by an owner that ended. The
answers are facts and codes; the words are the screen's.

```bash
pnpm exec vitest run plugins/owners   # fixtures and expected owners: tests/fixtures.ts
cargo run -p desk-cli -- plugin validate plugins/owners
```
