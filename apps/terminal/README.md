# apps/terminal

`endue.terminal`, the desk's terminal (Emacs's `term`, VS Code's integrated terminal), in the community
folder format and on the public SDK only. Each terminal runs the person's shell in a pseudo-terminal
the core starts with `proc.spawn` (`pty`), types with `proc.write`, follows with `proc.output` and
`proc.exit`, and sizes with `proc.resize`. Several terminals share one surface as tabs, each a desk
buffer (`desk.buffers.open`), so `Mod+B` and `Mod+W` work on them. The requirements are in
`docs/ko/terminal-requirements.md`; xterm.js vendored: ADR 0037; notifications: ADR 0113; event commands and OSC 52: ADR 0258.

| Permission | Why |
| --- | --- |
| `proc:spawn` (zsh, bash, fish, sh, pwsh, powershell, cmd; `pty`) | Start the shell in a PTY, type into it, resize it, signal it; another program (`*`) is asked for once (`perm.request`) |
| `ui:notify` | Programs' notifications (OSC 9, 777, 99), the bell, long commands and error exits from a tab nobody looks at |
| `shell:open` (http, https, mailto) | OSC 8 hyperlinks and URLs in the text, on Mod+click |
| `cmd:invoke` (`*`) | One desk buffer per terminal (`desk.buffers.open`, `.update`, `.close`), renamed when the shell sets a title and told what runs in it (`desk.processes`, ADR 1005); the commands `endue.terminal.event-commands` names (ADR 0258, 0260) |

| Command | What it does |
| --- | --- |
| `endue.terminal.new { cwd? }` (`Mod+Shift+T`), `.focus { session?, process? }` (`` Control+` ``), `.close`, `.next`, `.previous`, `.tabs { query, limit }` | New starts in the folder the tab on screen is in (OSC 7) or `cwd`; `.close` sends a hang-up, asking over the pane first when a program runs (ADR 1005); `.focus` with `process` picks the tab whose program `proc.spawn` named so (ADR 0541); `.focus`, `.new`, `.next` and `.previous` bring the window forward; `.tabs` is the palette's Terminals group (`paletteProviders`), whose Enter runs `.focus` |
| `endue.terminal.clear`, `.interrupt`, `.restart`, `.find { session?, text? }`, `.rename { session?, title }` | Clear; send `int`; start the program again; search the scrollback; name the tab. Close and restart protect running work, with one confirmation for `force: true` (ADR 0381) |
| `endue.terminal.split { direction, session? }` (⌘\\ · ⌃⌘\\, elsewhere `Control+Alt+\\` · `+Shift`), `.focus-pane { direction }` (`Mod+Shift+Arrow` in a terminal, its own keys: ADR 0783) | A shell beside the pane, right or down, in its folder and tab; the focus to the pane beside. `.close` closes a pane, a tab's last one the tab; the layout and folders come back after a restart (`store` key `layout`, each window its own, ADR 0249) |
| `endue.terminal.run { command, args?, cwd?, title? }` | A program of its own in a new terminal, without a shell; answers `{ session, procId }`. A shell with arguments is refused |
| `endue.terminal.sessions`, `.output { session?, chars? }`, `.send { session?, text, enter? }` (`ui/agent.js`) | Agents' tools (ADR 0088); `.sessions` answers each running program's `pid`, which `endue.owners` joins (ADR 0412); `.run` and `.send` wait for the person's approval of an agent's every call |

| File | Purpose |
| --- | --- |
| `ui/sessions.js` · `launch.js` · `pipe.js` · `names.js` · `snapshot.js` · `restore.js` · `spawn.js` · `types.js` · `palette.js` | Sessions, proc.* calls (one at a time, in order) and events, OSC, buffers and tab names (zsh, zsh 2), commands, the reload snapshot and the restart, the palette's answers (no DOM) |
| `ui/layout.js` · `panes.js` · `keep.js` | A tab's split layout (split, close, focus by direction, divider ratios, boxes), the tabs of panes, the layout kept in the store (no DOM) |
| `ui/notices.js` · `osc.js` · `hooks.js` · `flood.js` | OSC 9, 777, 99, 7, 133 and 633 read; notices rate limited, de-duplicated, unread per tab; the desk's `desk.notify.open` shows the tab; the bell, notices, long commands and exits run the commands `event-commands` names, floods held back alike |
| `ui/shell.js` · `keys.js` · `theme.js` · `output.js` | The default shell and the settings; which keys go to the shell, desk, clipboard or search; the theme from `--desk-*` tokens; output decoding |
| `ui/fit.js` · `ime.js` · `paste.js` · `drops.js` · `links.js` · `search.js` | When to refit; IME text sent once; the multi-line paste question; drops (ADR 0119: `desk/paths` typed shell-quoted for the session's shell, text through the paste guard, a tab's OSC 7 folder dragged out as `desk/paths`, link only); links through `shell.open`; search state (no DOM) |
| `ui/view.js` · `wire.js` · `clipboard.js` · `split-view.js` · `strip.js` · `tabs.js` · `searchbar.js` · `menu.js` · `notes.js` · `main.js` · `style.css` | xterm.js per session (its OSC handlers, title, bell and X10 mouse reports as bytes: `wire.js`; OSC 52 copies: `clipboard.js`), a tab's panes and dividers, tabs (badges, rename, drag to reorder or out), search bar, right-click menu, the exit banner; the entry; the look from tokens |
| `ui/vendor/` | xterm.js 6 with the fit, unicode11, search and web-links addons (MIT), copied by `just vendor-terminal` |

Escape and Control chords (and ⌥← ⌥→ on macOS, a word) are the shell's; the desk's own (`keys.js`, `endue.terminal.keys-to-desk`) reach the desk. Copy `Mod+C` over a selection (`Control+Shift+C`), paste `Mod+V` (`Control+Shift+V`), search `Mod+F` (`Control+Shift+F`). Programs copy with OSC 52 (`program-copy`; never read) and push and pop the title (CSI 22/23 t). Settings: `endue.terminal.*`, applied live.

```bash
pnpm exec vitest run apps/terminal
cargo run -p desk-cli -- app validate apps/terminal
```
