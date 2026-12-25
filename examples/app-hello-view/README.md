# examples/app-hello-view

The smallest view app: a universal view as data in `app.json` (`specs/view/v0`, ADR 0087,
ADR 0103), no code. It lists the notes touched last, newest first, from every connected source, as
a list that switches to a timeline, and offers `example.hello-view.open`, an alias of
`desk.views.open`. `packages/create-app` with `--kind view` writes the same folder.

## Run it

```bash
just dev
```

`just dev` loads this folder as a dev app. Open it from the palette (Open Hello view) or with
`desk cmd run example.hello-view.open`; save `app.json` and the view follows.

## Files

| File | Purpose |
| --- | --- |
| `app.json` | The manifest (specs/app v0): kind `view`, the view inline, one command |
| `tests/view.test.js` | Its test on the SDK's test host: `view.save` checks the view as the desk does, and its source's query runs on items the test puts in the index |

## Check and test it

```bash
cargo run -p desk-cli -- app validate examples/app-hello-view
cargo run -p desk-cli -- app test examples/app-hello-view
```
