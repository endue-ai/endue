# endue.mac-windows

The Mac's own windows as live cards on the desk (ADR 0822), and any one of them kept on the desk as
a live picture that becomes the real window when pressed (ADR 0823). On macOS the OS's apps stay
outside the desk's canvas (ADR 0205); these pages make them feel inside it. Built in and autoloaded;
it holds `computer:see`, `computer:control`, `ui:notify` and `cmd:invoke` for `desk.apps.open`,
`desk.windows.body` and `desk.windows.resize`.

## How it works

Cards: `ui/windows.js` picks them from `computer.windows` (layer 0, 120×80 points or more, never the
desk's own `desk: true`); `ui/live.js` reads the list every 2 s, pictures one window every 250 ms in
turn, and a press is `computer.windows.act` `raise`. The first refused call asks the person once.
Pictures: a card's "Keep on the desk" queues the window (setting `opening`) and opens another window
of the app, which takes it and keeps it under its key (`pictures`, `ui/pictures.js`). `ui/picture.js`
keeps the picture live and, on a press, asks `desk.windows.body` (with `sight`: at 100%, in sight)
where the page is drawn, maps it to the screen with the desk's own OS window (`ui/screen.js`), and
moves the real window there (`restore`, `frame`, `raise`). A click on the desk brings it back.

| Command | What it does |
| --- | --- |
| `endue.mac-windows.open` | opens the cards page |
| `endue.mac-windows.keep` | keeps where every window on screen is, in the setting `places` |
| `endue.mac-windows.put-back` | moves each kept window back: by app and title, then by app |

## Testing

`pnpm exec vitest run apps/mac-windows/ packages/runtime/src/arrange/body.test.ts`. The raise:
`cargo test -p desk-core --test computer windows`. By hand on a Mac: press a card, see the window
over the desk, click the desk; keep a card on the desk, press its picture at another zoom, see the
real window land on the picture; keep places, move windows, put them back.
