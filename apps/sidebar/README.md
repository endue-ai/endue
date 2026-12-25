# apps/sidebar

The first built-in app: it lists the installed apps and turns them on and off. It is a plain UI
app in the community folder format and uses only the public bridge API: `app.list`,
`app.setEnabled` and `app.changed` events, under the `app:manage` permission its manifest
declares (built-in apps get their declared permissions at install).

An app off for this start only says what holds it (app.list's `heldOff`: init.yaml's
`apps.disabled`, safe mode, a quarantine); its box still turns it on, which ends the hold. The
desk's own key ⇧⌘X (Ctrl+Shift+X elsewhere) opens Settings › Apps, the one screen that manages apps
(ADR 0930), from any desk, and the status line says so; this list stays a quick way to turn them on.

| File | Purpose |
| --- | --- |
| `app.json` | id `endue.sidebar`, kind `ui`, permission `app:manage`, one `left` surface |
| `ui/main.js` | Lists the apps; toggles call `app.setEnabled`; `app.changed` refreshes it |
| `ui/rows.js` | A row (its box, its name, why it failed or is held off) and the status line |
| `tests/rows.test.ts` | The rows: the list's own locked on, a failed one's reason, the holds, the key |
| `tests/theme.test.ts` | Every colour, font, size, radius and duration comes from the `--desk-*` tokens |

Later: agents and spaces (see the design's file tree).

```bash
pnpm exec vitest run apps/sidebar
cargo run -p desk-cli -- app validate apps/sidebar
```
