# endue CLI

The public `desk-cli` crate builds `endue` and its compatibility command `desk` from the same implementation and release. Both accept the existing `desk` commands and share their socket protocol, overrides and exit codes. The `desk` entry point stays available throughout the current major release line (ADR 0333).

## Installation

Desktop packages include both commands in their own `cli` directory. On macOS use the installed app's `Contents/Resources/cli`. A Debian installation uses `/usr/lib/endue-desk/cli`. On Windows use `cli` inside the installed app directory. Run the packaged executable directly at any time.

On macOS and Linux run the packaged `cli/activate` to link both commands into `~/.local/bin`, or pass your preferred bin directory and put it on PATH. On Windows run the packaged `cli/activate.ps1` in PowerShell to use both commands in that session. Activation checks both names before making changes. If another program owns either name, use the packaged CLI's absolute path. Repeating activation recognizes the existing installation.

On releases that list **endue CLI for Linux x86_64**, download the archive, its signature and `SHA256SUMS-cli`. Verify them with the [release guide](../../docs/releasing.md#verify-a-linux-cli-download), extract the archive in an empty directory and run its `bin/endue` or `bin/activate`. v0.3.0 predates this download.

## Run on a server

Set `ENDUE_BRAIN_URL` to the HTTP or HTTPS base URL of a service implementing the public brain v0 contract, including its path (typically `/v0`). The existing `DESK_BRAIN_URL` override is also supported. When the service requires a bearer token, provide `ENDUE_BRAIN_TOKEN` through the process environment. Use HTTPS for remote credentials. Local development can use loopback HTTP.

Run `endue run "hello from SSH"` for one text turn. The answer goes to stdout, errors to stderr. Exit codes are 0 for success, 1 for a runtime failure and 2 for incorrect input. The command takes one quoted argument, accepts closed stdin and works without a desktop. Use `--json` for a JSON result or `run -- "--json"` for literal text. The turn has a two-minute limit. For a local example start `node examples/brain-echo/server.mjs` and set `ENDUE_BRAIN_URL=http://127.0.0.1:8787/v0`.

## Commands

```sh
endue --help                              # complete command reference
endue --version                           # tagged release version
endue app validate <dir>               # check app.json and declared files locally
endue app test <dir>                   # run the app's tests
endue doctor [--data <dir>]               # inspect local state; --last-crash or --trace <file>
endue export <dir|file.zip> [--with-data] # export a profile; import restores it
endue app list --lock                  # read ~/.desk/apps.lock locally
endue ping                                # round trip to the running app
endue cmd list                            # list the app's commands
endue cmd run <id> [--args <json>]        # invoke an existing command and print its result
endue mcp [--agent <id>] [--app <id>]  # serve the running app over stdio
endue open <path|endue://v1/…>            # open in the app, starting it if needed
```

Live commands use the app's socket as `cli`; `DESK_SOCKET` selects another socket. `DESK_APP` selects an absolute app executable for `open`. MCP acts as its client agent. For JavaScript app tests with an installed binary, point `DESK_REPO` at the SDK checkout where you ran `pnpm install`. `--json` returns the documented machine-readable command result. Both executables exit 0 on success, 1 on a failed check or call, and 2 for usage errors.

## Testing

Run `cargo test -p desk-cli` for local files, scripted replies and live commands against a real core and socket. `cargo run -p desk-cli -- --help` runs the canonical entry point from source.
