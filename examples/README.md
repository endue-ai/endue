# examples

The smallest working examples. Each one runs with a single command; people writing their first app and
AI agents both start by copying from here.

| Example | Shows |
| --- | --- |
| `app-hello-ui/` | The smallest UI app (sandboxed iframe) |
| `app-hello-answer/` | The smallest page that answers: the design system's answer parts, whose sentence, numbers and chart follow a slider (ADR 0895) |
| `app-hello-window/` | The smallest app that says how its window opens: on the canvas and in an OS window of its own (ADR 0226) |
| `app-hello-wasm/` | The smallest logic app (Wasm) |
| `app-hello-connector/` | The smallest connector (Wasm): markdown files in a folder as `note` items |
| `app-hello-view/` | The smallest view app: a view as data, and a command that opens it |
| `app-hello-universal/` | The smallest universal view: a board in a YAML file as a kanban, list, timeline and calendar |
| `app-hello-mcp/` | The smallest tool app (MCP, inside the VM) |
| `app-hello-theme/` | The smallest theme with a font and a backdrop (no code, only values) |
| `app-native-wgpu/` | The smallest native app: a Rust program that draws a wgpu scene into its window (#59) |
| `brain-echo/` | The smallest implementation of `specs/brain`, for tests and learning |

Status: `app-hello-ui` and `app-hello-view` run with `just dev`, `app-hello-theme` with
`DESK_DEV_APPS=$PWD/examples/app-hello-theme just dev` (`app-hello-universal` and
`app-hello-answer` likewise),
`app-hello-window` with `just example app-hello-window` (out of the canvas) and
`DESK_APP_WINDOWS=off just example app-hello-window` (on it),
`app-native-wgpu` with `just example app-native-wgpu` (macOS), `brain-echo` with
`just brain-echo` and `app-hello-connector` with
`cargo test -p desk-app-host --test hello_connector`; `app-hello-mcp` is a folder only. Each
app example carries a test that `cargo run -p desk-cli -- app test examples/<folder>` runs (all
but `app-hello-mcp`).
