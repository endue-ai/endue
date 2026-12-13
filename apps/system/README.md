# endue.system

The computer itself (ADR 0465, ADR 0470, ADR 0660): its volume, mute, sound output, what plays,
light or dark mode, input source and power on one page, and the same controls as agent commands,
so "turn it down", "dark mode", "lock the screen" and "restart" said to Eris do what they say. Built in and autoloaded; it holds `system:read`,
`system:control` on every group and `ui:notify`, and nothing else.

## Commands

| Command | system.* | Tier for an agent |
| --- | --- | --- |
| `endue.system.state` | `state` | reads only, no card |
| `endue.system.volume` / `mute` / `appearance` | `set` | no card; a notice says what changed, with Undo |
| `endue.system.output` / `input-source` | `set` | no card; a notice says what changed, with Undo |
| `endue.system.restore` | `set` | the Undo: puts back what a change moved (`undo` of the five) |
| `endue.system.play-pause` / `next` / `previous` | `act` | no card; an agent's notice offers the key back |
| `endue.system.keyboard-backlight` / `night-shift` / `true-tone` / `low-power` | none | answers `{ unsupported, pane }` (ADR 0660, 0661) |
| `endue.system.sleep-display` / `lock` / `sleep` | `act` | no card when the person's line asked for it, else waits |
| `endue.system.screenshot` | `act` | no card |
| `endue.system.restart` / `shut-down` / `log-out` | `act` | irreversible: waits every time, at every approval level |

An act names the invocation it runs for (`invocationId`), so the core gives it the agent's tier
(`crates/desk-core/src/core_system.rs`, `system_asked.rs`). The card of a restart, shut down or log
out names the unsaved buffers and the running agent runs it would end (`apps/permissions/ui/ends.js`).
`endue.system.open` opens the page. Restart, shut down and log out on the page ask for a second press.

## Testing

`pnpm exec vitest run apps/system/`: `commands.test.ts` (each command's system.* call, the notice
and its Undo), `devices.test.ts` (output, input source, media keys), `page.test.ts`,
`manifest.test.ts`, `messages.test.ts`, `theme.test.ts`. The tiers:
`cargo test -p desk-core --test system_agent --test system_devices`.
