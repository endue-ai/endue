# endue.shortcuts

The person's macOS Shortcuts for Eris (ADR 0640). The page lists every shortcut on this Mac and
keeps the person's choice: which ones Eris and agents may run, whether each asks first or runs at
once, and the words that run one from the voice and the talk line ("불 꺼", "movie time"). HomeKit
scenes, lights and devices are reached through the shortcuts the person built in Home and Shortcuts.
Built in and autoloaded; it holds `cmd:invoke` on `desk.shortcuts.*` and nothing else.

## How it works

The choice lives in the app's own setting `chosen` (`[{ id, name, tier, phrases, control, does }]`),
which only this app can write, so no agent widens what it may run. The core reads it and registers the
commands (`crates/desk-core/src/core_shortcuts.rs`); desk-sys runs `/usr/bin/shortcuts` by identifier.
A shortcut may stand in for a setting macOS gives apps no way to change (`control`, as `night-shift`;
`does` is on, off or input): the System app runs it when that setting is asked for (ADR 0900).

| Command | What it does | Tier for an agent |
| --- | --- | --- |
| `desk.shortcuts.list` | every shortcut, with the choice for those chosen | reads only, no card |
| `desk.shortcuts.run-<id8>` | runs one chosen shortcut, optional `input` text; answers its output | `ask`: waits for the person; `now`: no card |
| `endue.shortcuts.open` | opens the page | no card |

A new choice starts at `ask`. The person's own words, or the shortcut's name with a run word, run it
at once whatever its tier, because the person said it (`core_shortcut_lines.rs`). Opening the page
brings renamed shortcuts' names up to date. Off macOS the page says there are no shortcuts here and
points to Settings > Connections > Local MCP servers (Home Assistant has one).

## Testing

`pnpm exec vitest run apps/shortcuts/`. The commands and words: `cargo test -p desk-core --test
shortcuts --test shortcuts_stand_in --test shortcut_phrases`; the runner: `cargo test -p desk-sys
--features shortcuts --test shortcuts`. By hand on a Mac: `docs/qa/shortcuts-mac.md`.
