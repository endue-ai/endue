# examples/app-hello-window

The smallest app that says how its window opens (ADR 0226). Its manifest's `window` block asks for a
page of 480 × 360 px the first time, never smaller than 320 × 240, in an OS window of its own. The
same page runs on the canvas: nothing in its code tells the two apart.

## Run it

```bash
just example app-hello-window                        # out of the canvas, as its manifest says
DESK_APP_WINDOWS=off just example app-hello-window   # on the canvas
```

Out, Window > Move to endue docks it; on the canvas, the palette's "Pop out window" moves it out. Either
move loads the page again and the count stays, because it lives in app state.

## Files

| File | Purpose |
| --- | --- |
| `app.json` | The manifest (specs/app v0): one surface with `window.size`, `minSize` and `opens` |
| `ui/index.html` | The entry page; its import map points `@endue-ai/app-sdk` at `/_desk/app-sdk.js` |
| `ui/main.js` | `defineUiApp(app)`: connects the app to the desk |
| `ui/app.js` | The app's `mount`: its page's size, a counter in state, a bridge call |
| `ui/style.css` | The app's own styles |
| `tests/app.test.js` | Its test on the SDK's test host, in a jsdom page |

## Check it

```bash
cargo run -p desk-cli -- app validate examples/app-hello-window
cargo run -p desk-cli -- app test examples/app-hello-window
just build-shell   # then, the same page in both windows of the real desk:
just test-app-e2e --spec e2e/specs/app-opens-out.spec.ts --spec e2e/specs/app-opens-canvas.spec.ts
```

See `docs/apps/authoring.md`, "How an app's window opens".
