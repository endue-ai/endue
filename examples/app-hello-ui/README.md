# examples/app-hello-ui

The smallest UI app: a sandboxed page, one bridge call (`perm.query`) and a counter kept in app
state, so it survives hot reloads.

## Run it

```bash
just dev
```

`just dev` installs this folder as a dev app. It appears on the desk; edit `ui/app.js` or
`ui/index.html` and save: only this surface reloads, within a second, and the count stays.

## Files

| File | Purpose |
| --- | --- |
| `app.json` | The manifest (specs/app v0): id, version, kind `ui`, entry, one surface |
| `ui/index.html` | The entry page; its import map points `@endue-ai/app-sdk` at `/_desk/app-sdk.js` |
| `ui/main.js` | `defineUiApp(app)`: connects the app to the desk |
| `ui/app.js` | The app's `mount`: state, a button, a bridge call; no SDK import, so tests run it |
| `ui/style.css` | The app's own styles (apps do not share the desk's CSS) |
| `tests/app.test.js` | Its test on the SDK's test host, in a jsdom page |

## Check it

```bash
cargo run -p desk-cli -- app validate examples/app-hello-ui
cargo run -p desk-cli -- app test examples/app-hello-ui
```

Copy this folder to start an app; change the `id` first. See `docs/apps/authoring.md`.
