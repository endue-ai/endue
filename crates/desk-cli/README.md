# endue CLI

The public `desk-cli` crate builds `endue` and its compatibility command `desk` from the same implementation and release. Both accept the existing `desk` commands and share their socket protocol, overrides and exit codes. The `desk` entry point stays available throughout the current major release line (ADR 0333).

## Installation

**With the app.** Desktop packages include both commands in their own `cli` directory: the installed app's `Contents/Resources/cli` on macOS, `/usr/lib/endue-desk/cli` on Debian, `cli` in the app directory on Windows. The disk image's `Install endue.command` puts them on PATH after installing the app (`--no-cli` skips that). After any other install, run **Install the endue command in PATH** from the palette (ADR 0446).

**Alone.** On Linux x86_64 run `curl -fsSL https://github.com/endue-ai/endue/releases/latest/download/install-cli.sh | sh` (`--version`, `--prefix`, `--bin`, `--no-profile`); it checks the archive's SHA-256 and keeps the CLI in `~/.local/share/endue/cli`. On macOS run `"/Volumes/endue/Install endue.command" --cli-only` from the disk image. To verify a download by hand, follow the [release guide](../../docs/releasing.md#verify-a-linux-cli-download).

**By hand.** `cli/activate [--profile] [bin-directory]` links both commands into `~/.local/bin` or the directory given; `--profile` also names it in your shell's startup file when PATH lacks it. On Windows `cli/activate.ps1 [-Persist]` adds the folder to PATH for the session or for good. A name another program owns stays as it is: run the packaged executable directly. A link to another endue CLI is replaced, so the newest install owns the names.

## Run on a server

Set `ENDUE_BRAIN_URL` to the HTTP or HTTPS base URL of a service implementing the public brain v0 contract, including its path (typically `/v0`). The existing `DESK_BRAIN_URL` override is also supported. When the service requires a bearer token, provide `ENDUE_BRAIN_TOKEN` through the process environment. Use HTTPS for remote credentials. Local development can use loopback HTTP.

Run `endue run "hello from SSH"` for one text turn. The answer goes to stdout, errors to stderr. Exit codes are 0 for success, 1 for a runtime failure and 2 for incorrect input. The command takes one quoted argument, accepts closed stdin and works without a desktop. Use `--json` for a JSON result or `run -- "--json"` for literal text. The turn has a two-minute limit. For a local example start `node examples/brain-echo/server.mjs` and set `ENDUE_BRAIN_URL=http://127.0.0.1:8787/v0`.

## Commands

```sh
endue --help                              # complete command reference; --version, the release's
endue app validate <dir>               # check app.json and declared files locally
endue app test <dir>                   # run the app's tests
endue doctor [--data <dir>]               # inspect local state; --last-crash or --trace <file>
endue env [--all]                         # the environment variables and what each is set to
endue export <dir|file.zip> [--with-data] # export a profile; import restores it
endue app list --lock                  # read ~/.desk/apps.lock locally
endue ping                                # round trip to the running app
endue cmd list                            # list the app's commands
endue cmd run <id> [--args <json>]        # invoke an existing command and print its result
endue mcp [--agent <id>] [--app <id>]  # serve the running app over stdio
endue open <path|endue://v1/…>            # open in the app, starting it if needed
```

Live commands use the app's socket as `cli`; `DESK_SOCKET` selects another socket. `DESK_APP` selects an absolute app executable for `open`; the rest are in [environment variables](../../docs/environment.md). MCP acts as its client agent. `endue ask "<line>"` gives the running app's agent loop a line, as the agent `cli` (`--agent <id>` names another; never Eris), with the app's brain and tools: the answer goes to stdout and each step to stderr, or one JSON line per step with `--json`. Piped stdin and each `--file <path>` go with the line. An irreversible act waits for the person on the app; after `--wait <seconds>` (60) the command exits 3 and the act stays held. Ctrl-C stops the turn. `--start` starts a hidden app when none runs (ADR 0496). For JavaScript app tests with an installed binary, point `DESK_REPO` at the SDK checkout where you ran `pnpm install`. `--json` returns the documented machine-readable command result. Both executables exit 0 on success, 1 on a failed check or call, 2 for usage errors, and 3 when `ask` still waits for the person.

## Testing

Run `cargo test -p desk-cli` for local files, scripted replies and live commands against a real core and socket. `cargo run -p desk-cli -- --help` runs the canonical entry point from source.
