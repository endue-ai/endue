# apps/display

`desk.display`, where new surfaces go (like Emacs's `window.el` and `display-buffer-alist`). A `policy`
app: no code, only `contributes.display` in `app.json` (ADR 0017).

A rule is a `match` (app id with `*`, surface id, the manifest's placement; every field given must
match, an empty match matches all) and what to do: the `area` (`center`, `floating`, `left`, `right`,
`bottom`, `overlay`), a `size` (grid `columns` and `rows`, or an edge's `pixels`), `focus` (take the
keyboard focus when it opens) and `reuse` (show an open surface again instead of reopening it).

The defaults keep each manifest's placement: edges get 240, 320 and 72 px, overlays and floating
surfaces take the focus, and everything else opens as a window without taking the focus. The window
manager puts it in its slot (`crates/desk-wm/src/tiling.rs`, ADR 0040): six to the app's free area as
it is when the window opens, three by two, between the side bars and above the dock (the bottom
edge's 72 px), the next twelve cascading over them inside it. An app's rules are asked before
these, so an app can say "my notes go on the right, 360 px wide":

```json
{ "match": { "app": "example.notes" }, "area": "right", "size": { "pixels": 360 } }
```

Commands: `desk.display.focus-next` and `focus-previous` (`Control+Tab`, `Control+Shift+Tab`, like
`other-window`), and `desk.display.show { app }`, which shows an app's surface or turns the app
on. The runtime side is `packages/runtime/src/display.ts` and `src/policies/display.ts`.

Settings (ADR 0070): an app window nothing shows for `desk.display.unload-after` seconds (300; 0 never)
is unloaded, its state kept (`ui.surface.state`), and loads again when it shows. How many windows out
of sight keep a frame at all is the core's `desk.surfaces.live` (8, the most recently focused; ADR
0134), which replaced `desk.display.live-surfaces` (`packages/runtime/src/frames/`).

```bash
cargo run -p desk-cli -- app validate apps/display
```
