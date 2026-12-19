# endue.mac-windows

The Mac's own windows as live cards on the desk (ADR 0822). On macOS the OS's apps stay outside the
desk's canvas (ADR 0205); this page is the first step towards them feeling inside it. One card per
window of every other app, grouped by app in the order last used, each with a picture taken about
three times a second, one window at a time, while the page is seen. A press brings the real window in
front of the desk, its app with it, as a click on it would; a click on the desk brings the desk back.
Built in and autoloaded; it holds `computer:see`, `computer:control` and `ui:notify`.

## How it works

`ui/windows.js` picks the cards from `computer.windows` (`all`): layer 0, at least 120×80 points, on
screen or away with a title, never the desk's own (`desk: true`). `ui/live.js` reads the list every
2 s and pictures windows in turn with `computer.screenshot` (480×360 at most); a window in the Dock
is pictured once. A press is `computer.windows.act` `raise`. The first refused call asks the person
once; Screen Recording gives the pictures and titles, Accessibility the press, and the page says
which is missing with a button to System Settings.

| Command | What it does |
| --- | --- |
| `endue.mac-windows.open` | opens the page |
| `endue.mac-windows.keep` | keeps where every window on screen is, in the setting `places` |
| `endue.mac-windows.put-back` | moves each kept window back: by app and title, then by app |

## Testing

`pnpm exec vitest run apps/mac-windows/`: windows, places, live (on the SDK's test host), view
(jsdom), manifest, messages, theme. The raise itself: `cargo test -p desk-core --test computer
windows`. By hand on a Mac: open Mac Windows, press a card, see that window come over the desk; click
the desk; keep places, move windows, put them back.
