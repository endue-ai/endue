# examples/app-hello-answer

The smallest page that answers: a savings plan in the design system's answer parts (ADR 0895). Its
sentence, numbers and chart follow a slider and a stepper at once, and the person's plan survives a
reload in app state. [docs/design/answers.md](../../docs/design/answers.md) says which part shows what
and how they go together.

## Run it

```bash
DESK_DEV_APPS=$PWD/examples/app-hello-answer just dev
```

It appears on the desk as "Savings plan". Move the slider: the numbers and the bars move with it.

## Files

| File | Purpose |
| --- | --- |
| `app.json` | The manifest: kind `ui`, one surface, no permission |
| `ui/index.html` | Every part's markup, to copy: a lead, controls, numbers, a chart, options, ticks |
| `ui/app.js` | The numbers: what follows the controls, and the plan kept in app state |
| `ui/main.js` | The entry: `@endue-ai/ui` for `<desk-universal-view>` and `<desk-icon>`, then the SDK |
| `ui/style.css` | The page's own layout: its width and the room around it, nothing of a part's look |
| `tests/app.test.js` | Its test on the SDK's test host, in a jsdom page |

## Check it

```bash
cargo run -p desk-cli -- app validate examples/app-hello-answer
cargo run -p desk-cli -- app test examples/app-hello-answer
```

Copy this folder to start a dashboard, a calculator or a report; change the `id` first.
