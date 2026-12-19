# endue.computer

Eris uses your computer (ADR 0123). The app offers her computer-use tools as agent commands
(ADR 0088), which she runs in her agentic loop (ADR 0089), and it holds the Computer page: what macOS allows, the apps she may operate, Stop and what she did lately. Off until the person opens it.

## Tools

| Command | computer.* | |
| --- | --- | --- |
| `endue.computer.look` | `ax.tree` + `screenshot` | the focused window's elements and the screen; reads only |
| `endue.computer.find` / `point` | `ax.find` / `ax.find` + `point` | elements by role and title; a ring round one, or a frame she saw, over any app (ADR 0635); reads only; answers where they lie in their window (ADR 0792) |
| `endue.computer.status` | `permissions.status` | OS permissions, stop state and allowed apps |
| `endue.computer.apps` | `apps.list` | the running apps; reads only |
| `endue.computer.click` | `input.click`, or `ax.perform` for an element | answers where it pressed in the window (ADR 0792) |
| `endue.computer.type` / `keys` / `scroll` | `input.type` / `input.keys` / `input.scroll` | typing answers the field she last pressed |
| `endue.computer.fill` | `ax.set` | a field's text by its element, behind the person's window too; undo `unfill` (ADR 0826) |
| `endue.computer.move` / `drag` | `input.move` / `input.drag` | points on the screen |
| `endue.computer.quit` / `hide` | `apps.quit` / `apps.hide` | quit always asks; hide never (ADR 0662) |
| `endue.computer.volumes` / `eject` / `empty-trash` | `volumes.list` / `volumes.eject` / `trash.empty` | disks (reads only), eject with no card; emptying the Trash is irreversible, asked every time |
| `endue.computer.open` / `switch` | `apps.launch` or `apps.activate`; `files.open` with a file | a document in its app, never a program (ADR 0477) |
| `endue.computer.verbs` / `do` | `verbs` / `do` | an app's verbs (reads only); one verb down its ladder, as spoken (ADR 0475) |
| `endue.computer.windows` / `place` / `window` | `windows` / `windows.act` | windows and work areas (reads only); move, size, minimise, full-screen, close (ADR 0476) |

Acts carry their invocation ID so the core applies the agent's allowlist and records the action on
the runs board. The app list in `endue.computer.apps` narrows each call (empty allows any app). Move
and scroll use no approval card. A verb's tier decides its card: `now` none once the app has an
allowance, `confirm` and `code` (sending, paying, deleting) one at every call, as closing a window
does. For a card on one app, the person can approve input for the rest of the turn or until they
stop computer use or change conversations (ADR 0375).

## Banner and stop

`ui/banner.html` is shown above every app while an agent acts (`computer.activity`), with Stop; the
stop key is Escape held, or `endue.computer.stop-key`; `stop` and `resume` do the same from the palette.

## Testing

`pnpm exec vitest run apps/computer`: `tools.test.ts`, `point.test.ts` (a ring by title or frame),
`focus.test.ts` (where in another app's window a tool worked), `banner*.test.ts` (shown while she
operates, Stop), `page.test.ts` (OS status, asking, settings, the app list), `approval-card`, `manifest`.
