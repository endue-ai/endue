# Native apps

`native.schema.json`. A native app (`kind: native`, `specs/app/v0`) is a program the desk starts
as a process of its own (ADR 0154). It speaks this protocol for its surface over one connection, and
the bridge (`specs/bridge/v0`) over another, on the wire of `desk.sock` (ADR 0030). The desk made both
connections for that process, so whatever arrives on them is that app's: nothing it sends names a
caller.

## Start

The desk starts the program its manifest names for this OS and processor (`native.binaries`), in the
app's folder, with `native.args`, when the app's surface is created or woken. Each additional window
gets its own process so a program that draws one window can run unchanged (ADR 0441). Apps that
declare `instances: "many"` or `"per-file"` already handle multiple surfaces in one process and
continue to share it. Every process calls the bridge as the manifest's app ID.
Its standard input is empty, its output and errors go to the desk's. The
environment names its connections:

| Variable | Holds |
| --- | --- |
| `DESK_APP_ID` | The app's id |
| `DESK_SURFACE_FD` | Unix: the file descriptor of the surface connection, a stream socket the process inherited |
| `DESK_BRIDGE_FD` | Unix: the file descriptor of the bridge connection, likewise |
| `DESK_SURFACE_MACH_SERVICE` | macOS: the bootstrap name of the desk's port for the process's Mach send rights |

Windows has no transport yet: the desk reports the surface `died` with `launch-failed` there until
#61 gives it one (named pipes; a `d3d11` handle is a value in the app's process, which the desk
duplicates with the process handle it holds).

## The surface connection

| Way | Messages |
| --- | --- |
| desk → app | every `CompositorMessage`: `create` and `wake` first, then `resize`, `show`, `hide`, `pace`, `release`, input and `focus.enter`, `sleep`, `destroy`; and `desk.message` |
| app → desk | every `SurfaceMessage` but `died`: `attach`, `ready`, `title`, `rate`, `cursor`, `focus.leave`, IME, drags, accessibility; and `app.message` |

- **Lines.** One JSON text per `\n`-terminated UTF-8 line, at most 1 MiB. A line that is not a message
  of its direction is dropped, and so is a message about a surface the desk did not create on that
  connection.
- **macOS: Mach send rights.** A line that names rights (`portIndex`) follows Mach messages to the
  desk's port, sent just before it, one per right in index order, each with the right as a port
  descriptor and its IOSurfaceID inline. Reading the line, the desk takes those messages, checks that
  their sender is the process it started (the kernel's audit token) and that each right's IOSurface
  has the `id` the line names, and imports it. A texture's right comes with the first `attach` of its
  `id` and `generation`; later frames of it leave `portIndex` out. An `id` the process never sent a
  right for is refused: an app cannot name another process's surface.
- **Linux: file descriptors** travel with `SCM_RIGHTS` in the `sendmsg` that writes the line's first
  byte; `fdIndex` and `fenceFdIndex` count them from 0.
- **`died` is the desk's.** The process cannot say it is dead: the desk sends `died` when the process
  ends while its surface is live (`crashed` on a signal, `killed` on `SIGKILL`, `exited` with its exit
  code otherwise, `launch-failed` when it could not start).

## Page messages

A web app's page and the desk post each other messages (`desk:hello`, `desk:init`, `desk:ping`,
`desk:state`, ...). A native app has no page, so they travel on its surface connection:
`desk.message` from the desk, `app.message` from the app, each with the surface it is about.
The app says `desk:hello` once it listens, and the desk answers `desk:init` with `appId`, the
`instance` it is (ADR 0212; absent for its first window), `state`, what its
last `desk:state` kept, and `restored`, what it answered the desk's `ui.surface.state` command with
(`desk:command`, answered by `desk:reply`) before its surface last slept (ADR 0070). It answers every
`desk:ping` with a `desk:pong` of the same `n` from the loop that draws: an app that does not answer
for 5 seconds shows Not responding, as a web app does (#32 §9). `desk:ready` says it is up
(ADR 0061).

## Tab

A native app has no engine that hands the focus back at its ends, so it says so itself
(`input.md`, Tab through a surface): the desk sends `focus.enter` when Tab or Shift+Tab reaches the
app's window content, the app moves its own focus on Tab and Shift+Tab while it has the keys,
and past its last element or before its first it sends `focus.leave`, after which the desk's focus
goes on in its own order as it does past a web app's frame. An app that never sends it keeps the
keys until a click or Control+Tab moves them.

## The bridge connection

The wire of `desk.sock` (ADR 0030): a `BridgeRequest` per line in, its `BridgeResponse` and the events
for the app out. The caller is the app the desk started, and `socket.agent` is refused. Each call
needs a permission the manifest declares, which the person grants at first use as for every app.
The app hears the events addressed to it and those of its own calls (a process's output, a watch's
changes, a turn's steps).

## Stop

On `sleep` (out of the live budget, ADR 0142), on `destroy`, when the app is turned off and when
the desk quits, the desk sends the message, closes both connections, and kills the process if it is
still running `native.graceMs` later (2 s by default). An exit after `sleep` or `destroy` is no death;
`wake` starts the program again.
