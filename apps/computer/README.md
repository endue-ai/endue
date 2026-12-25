# endue.computer

Eris uses your computer (ADR 0123). The app offers her computer-use tools as agent commands (ADR 0088),
which she runs in her agentic loop (ADR 0089), and holds the Computer page: what macOS allows, Stop, the
window she is kept to, the apps she may operate (found by name, with icons: `computer.apps.icons`), what
she did lately, a check of all she needs and how long acts take (ADR 0900). Off until the person opens it.

## Tools

| Command | computer.* | |
| --- | --- | --- |
| `look` / `zoom` | `ax.tree`, `screenshot` where that says too little / `screenshot` with a `crop` | the window as a line for each thing, with a number to act on it by (`list.js`, ADR 0973), drawn on a picture when one comes along; a part close up, three in a row (ADR 0898). Read only |
| `read` / `page` | `screen.text` / `page` | the words on the screen, each with its place; a whole page's text, of any browser (ADR 0898). Read only |
| `find` / `wait` / `point` | `ax.find` / `ax.find` + `point` | elements by role and title; until one shows or goes, 30 s at most; a ring round one (ADR 0635). Read only |
| `status` / `apps` / `busy` / `windows` / `verbs` | `permissions.status` / `apps.list`, `apps.installed` / `apps.usage` / `windows` / `verbs` | OS permissions and stop; running apps, or installed ones by a name in any language; those that use the most CPU and memory (ADR 0931); windows; an app's verbs. Read only |
| `steps` | the calls of the others, `choose` | up to twenty steps in one call, each by the words on the screen (`called.js`), waited for (`finder.js`) or by a number of the last look (`stands.js`), an app or a web page opened among them, then a look (ADR 0976, ADR 0986), `settled` where what they did stands (`settled.js`, ADR 0991), `doubted` the ones before the last that may have done nothing. A line that only presses something runs one with no brain (ADR 0977) |
| `click` / `drag` / `move` / `scroll` | `ax.perform` for a control, else `input.*` | by number, element or place; with held keys, a long press, points on the way (ADR 0899); a scroll in an `app` where its window stands, `to` the top or the bottom (`wheel.js`, ADR 1015). A drag takes the person's pointer, a move does while they are away |
| `control` / `menu` | `ax.perform` | open, raise, lower or choose in a control; a menu item by its names (ADR 0900) |
| `type` / `keys` / `fill` | `input.type` / `input.keys` / `ax.set` | into the field she last pressed; keys for an `app` once it is in front (`forward.js`, ADR 0985); a field's text by its element, undo `unfill` (ADR 0830) |
| `open` / `switch` / `quit` / `force-quit` / `hide` | `apps.*`, `files.open` with a file, `pages.open` with a url | a document in its app, never a program (ADR 0477); a web page in a tab of its own, in the browser named or the default one (ADR 0986); quit always asks, a forced one for the number too (ADR 0931), hide never (ADR 0662) |
| `place` / `window` / `do` / `plan` | `windows.act` / `do` / `plan` | move, size, close an app's front window on the screen, or one by its id (ADR 0476); a verb down its ladder (ADR 0475); several acts on one card (ADR 0885) |
| `phone` | `apps.*`, `screen.text`, `input.*` | the person's iPhone through iPhone Mirroring: an app by its name, many steps by the words on its screen, a way kept; paying stays theirs (ADR 0954) |
| `volumes` / `eject` / `empty-trash` | `volumes.*` / `trash.empty` | disks, eject with no card; emptying the Trash asks every time |

A place is 0 to 1000 across and down the newest picture (`pictures.js`). `seen.js` keeps what each request
was told, so an act names the control it means and the core stops it when another is there (ADR 0897).
Acts carry their invocation ID: the core applies the agent's allowlist and records the act on the runs
board. The app list in `endue.computer.apps` narrows each call (empty allows any app). Move and scroll use
no card. A verb's tier decides its card: `now` none once the app has an allowance, `confirm` and `code` one
at every call, as closing a window does. A card on one app may allow input for the turn (ADR 0375).

## Banner and stop

`ui/banner.html` is shown above every app while an agent acts (`computer.activity`), with Stop, and while
Eris watches the person (ADR 0851), with Done; the stop key is Escape held, or `endue.computer.stop-key`.

## Testing

`pnpm exec vitest run apps/computer`: a file for each tool, or module of `ui/`, over the core's answers in
`harness.ts`. `steps`, `finder`, `called` and `stands` run on the apps of `desk-fake.ts`, `phone` on `phone-fake.ts`.
