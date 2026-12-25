# endue.system

The computer itself (ADR 0465, ADR 0470, ADR 0660, ADR 0931): its volume, mute, sound output, microphone,
what plays, light or dark mode, input source and power on one page, and the same controls as agent
commands, so "turn it down", "dark mode", "lock the screen" and "restart" said to Eris do what they say.
Built in and autoloaded; it holds `system:read`, `system:control` on every group, `ui:notify` and `cmd:invoke` on
`desk.shortcuts.*`, and nothing else.

## Commands

| Command | system.* | Tier for an agent |
| --- | --- | --- |
| `endue.system.state` | `state` | reads only, no card |
| `endue.system.volume` / `mute` / `appearance` | `set` | no card; a notice says what changed, with Undo |
| `endue.system.output` / `microphone` / `mic-volume` / `input-source` | `set` | no card; a notice says what changed, with Undo |
| `endue.system.restore` | `set` | the Undo: puts back what a change moved (`undo` of the seven) |
| `endue.system.play-pause` / `next` / `previous` | `act` | no card; an agent's notice offers the key back |
| `endue.system.keyboard-backlight` / `night-shift` / `true-tone` / `low-power` | none | the person's shortcut for it, in its own tier, else `{ unsupported, pane, link }` (ADR 0660, 0661, 0900) |
| `endue.system.sleep-display` / `lock` / `sleep` | `act` | no card when the person's line asked for it, else waits |
| `endue.system.screenshot` | `act` | no card; the whole screen or a `region` in screen points (ADR 0900) |
| `endue.system.record` | `act` | a movie of 1 to 15 s; no card when the person's line asked for one, else waits |
| `endue.system.restart` / `shut-down` / `log-out` | `act` | irreversible: waits every time, at every approval level |

An act names the invocation it runs for (`invocationId`), so the core gives it the agent's tier
(`crates/desk-core/src/core_system.rs`, `system_asked.rs`). The card of a restart, shut down or log
out names the unsaved buffers and the running agent runs it would end (`apps/permissions/ui/ends.js`).
`endue.system.open` opens the page. Restart, shut down and log out on the page ask for a second press.

## Testing

`pnpm exec vitest run apps/system/`: `commands.test.ts` (each command's system.* call, the notice
and its Undo), `devices.test.ts` (output, microphone, input source, media keys), `standin.test.ts`, `page.test.ts`,
`manifest.test.ts`, `messages.test.ts`, `theme.test.ts`. The tiers:
`cargo test -p desk-core --test system_agent --test system_devices`.
