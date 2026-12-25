# endue bridge v0

The calls the web runtime (and every app through it) makes into the Rust core. JSON Schema 2020-12,
one file per namespace: `bridge.schema.json` (envelope, errors, shared types), `fs`, `proc`, `net`, `apps`,
`store`, `search`, `init`, `brain`, `audio`, `ui`, `perm`, `cmd`, `settings`, `log`, `events`, `data`, `connector`,
`view`, `catalog`, `shell`, `update`, `theme`, `account`, `agent`, `agents`, `studio` (with `studio-spaces`), `computer`, `web`, `dialog` and `work`. Items, views and connectors are the types of `specs/item`,
`specs/view` and `specs/connector` (ADR 0032). v0 may break on any minor release (ADR 0004).

## Envelope

A request is `{ id, method, params }`; its response is `{ id, ok: true, result }` or
`{ id, ok: false, error }`; unprompted messages are `{ event, data }`. `result` has the shape of the
method's `*Result` definition.

## Deny by default

Every call that reaches beyond the caller's own data carries its permission scope in `params.scope`, using
the vocabulary in `specs/app/v0/permission.schema.json`. The core runs a call only when the caller holds
a grant that covers the scope and the scope covers the call (the path, command, host, command id, setting
or event). Otherwise the answer is `permission_denied`, with the missing permission in `error.permission`.
Scopes are never widened implicitly: asking is `perm.request`, and the person decides. `shell.open` is the
one call that asks by itself: without a grant that covers its scope, the core asks the person for that
scope, through `perm.prompt` as `perm.request` does, and runs the call once they allow it.

An app's manifest bounds all of it (ADR 0260): an app is asked for, granted (`perm.request`,
`perm.grant`, a dialog, a call that asks by itself) and allowed only scopes a permission in its
`app.json` `permissions` covers. Anything else is refused at once, without a prompt and whatever the
app holds: `perm.request` answers `reason: "undeclared"`, any other call `permission_denied`. A
declared `*` host or program, or `/**` path, covers any the person names at run time, but a request
that itself holds `*` is undeclared. The desk, the CLI and agents are not apps: their own rules hold.

Calls that touch only the caller's own data need no scope: `perm.request`, `perm.query`, `perm.revoke` of
its own grants, `store.*`, `search.replace`, `init.get`, `cmd.register`, `cmd.unregister`, `cmd.answer`, `settings.set`,
`settings.get` and `settings.list` of its own keys, `log.write`, `events.unsubscribe` and
`data.unsubscribe`. `catalog.get` needs none either: it shows only what the caller's grants already cover;
nor does `cmd.tools`, which shows an agent what its allowlist could let it run and anyone else what its
grants cover.

## Search

`search.replace` atomically publishes the installed caller's documents (500 / 4 MiB), persisted in
the core; an app with several windows (ADR 0212) publishes every window's last set together.
`search.query` needs `search:read`; disabled apps' documents are excluded. `search.system`
needs `search:system` and queries the OS index. `search.open` uses the same permission and accepts only
a recent OS result id belonging to that caller (five-minute expiry), never a supplied path. It opens
a document (a text, an office file, a picture, sound or film) in its default application and shows
anything else (a program, a script, a folder, a web page) in the file manager; an agent's or an MCP
server's open only shows it.

## Callers and events

Every call is made by a caller: an app under its app id, the web runtime as `desk`, an agent of the
brain whose tool call the core runs as `agent:<id>` (ADR 0072). The core keeps grants, store values,
commands, settings and log channels per caller; `core` names desk-core itself.

An app may show in several windows at once: a file opener whose first surface says `instances:
"per-file"` opens a window of its own for each file (ADR 0212). Each window is its own page on its own
host, `<surface>--<n>.<app label>` for the second and later, and `desk:init` names it in `instance`
(`<app id>@<n>`; absent for the first window, whose instance is the app id). Every window calls as
the app: grants, store values, commands and settings stay per app. The runtime keys a window's
requests, events, state and sleep by its instance: what one window started (a watch, a turn, a
subscription) is heard by that window alone, and a command the app provides runs in the window in use.

An agent is never granted anything outside `agents.<id>.allow` in init.yaml when that list holds
anything: a call or `perm.request` outside it is refused at once (`perm.request` answers
`reason: "outside-allowlist"`, any other call `permission_denied`), whatever the agent holds, and the
runtime hears a `ui.notified` from `core` naming the agent. Inside it, or with an empty list, an agent's
call without a grant asks the person for the call's scope, as `shell.open` does; `cmd.invoke` of a
command an installed app offers to agents (registered `agent`) needs no grant and asks nothing (ADR
0268, ADR 0432). An agent never runs a command of an app whose manifest declares `perm:manage`.

An agent's irreversible call waits for the person's approval even when a grant covers it (ADR 0078):
`fs.write` to a path, and `net.fetch` to a host, that no `always` grant of the agent allows;
`proc.spawn`; and `cmd.invoke` of a command whose provider's manifest marks it `irreversible`. The core
holds the call after the cap and the permission check and sends `perm.approval` (see **perm.approve**).
A caller that is not an agent is never held. How often Eris's calls wait is the person's approval level,
the desk setting `eris.approvals` (ADR 0464): `every` holds every irreversible call; `important`, the
default, holds what sends, destroys or runs code (a command's `risk` other than `local`, a `net.fetch`
other than GET or HEAD, any `fs.write`, `proc.spawn`, web or computer act) and lets the rest run; `never`
holds nothing. A call that an `always` grant the agent got from an `always` answer names never waits.

An event about the caller's own work reaches it without asking: `fs.changed` for its watches, `proc.*` for
its processes, `net.data` and `net.closed` for its sockets, `db.notice`, `db.call.notice`, `db.notification`, `db.parameter` and `db.closed` for its database sessions, `audio.frame`, `audio.heard`, `audio.ended` and `audio.wake` for its captures, `brain.turn` for its turns, `perm.changed` for its grants,
`cmd.invoked` for the commands it provides, `cmd.answered` for the commands it invoked, `cmd.undone` for
the undos and redos it ran, and
`settings.changed` for its own keys and `data.changed` for its data subscriptions. `app.changed` goes to
holders of `app:manage`, `perm.prompt`, `perm.approval`, `perm.approval.done`, `perm.settled` and `agent.changed` to holders of `perm:manage`, `connector.changed` to holders of
`connector:manage`, `view.changed` to holders of `view:manage`, `update.changed` to holders of
`update:manage`, `account.changed` to holders of `account:manage`, `agents.run`, `agents.changed`, `agents.usage.changed` and `agents.limits.changed` to holders of `agents:manage`, and `ui.notified`, `ui.surface.opened` and `ui.surface.closed` to the runtime, which
shows the notification or mounts and unmounts the surface. `work.changed`, `work.run` and `work.files` go to
the runtime as well.
Everything else about other callers arrives only through `events.subscribe`.

## Methods

**fs.read** reads a whole file, or with `offset` and `length` (bytes) a range of it, and returns the
content as UTF-8 text or base64 with the file's total `size`. A range that runs past the end returns the
bytes that are there, none from an offset at or past the end; `length: 0` returns only the size. Bytes
that are not UTF-8, a whole file's or a range's, are read with `encoding: base64`; asked as UTF-8 they are
`invalid_params`. The path must be inside an `fs:read` scope. Missing files are `not_found`; folders are
`invalid_params`.

**fs.url** returns a URL the caller's frame can load one file from, so media never passes through the
bridge: `url` is `/_desk/file/<token>/<file name>`, a path the frame resolves against its own
`desk-app-surface` location, with the file's `size` and the media `type` it is served with (from the
extension; `application/octet-stream` when unknown). The token is 128 random bits and belongs to the
caller; each call makes a new one. The app serves it with HTTP ranges (`206`, `Content-Range`, `416`
outside the file) and `Cache-Control: no-store`. A URL stops working when the caller unloads, when the
core stops, and as soon as the caller no longer holds an `fs:read` grant that covers the path: the grant
is checked on every request, so a `once` grant is spent by the call itself. It needs an `fs:read` scope;
missing files are `not_found` and folders `invalid_params`.

**fs.write** creates or overwrites a file with the given content and returns the bytes written. It needs
an `fs:write` scope; with `createDirs` it also creates missing parent folders inside the same scope. The
bytes go to a temp file beside the target that is renamed over it, so the file is the old content or the
new, never a mix. Before it overwrites a file whose bytes differ, the core keeps the old ones as a version
in its local history and answers that version's id as `version` (ADR 0076); a new file keeps nothing.
With `append` the content is added at the end of the existing file in place, so a file is written in
chunks without holding it whole: no temp file, no kept version and no undo entry, and a missing file is
`not_found` (ADR 0356). The first chunk is an ordinary write, which keeps what it replaces.

**fs.history** lists the versions the core kept of one file, newest first, `limit` at most: each is the
content a write replaced, with `at` (when that write ran), `caller` (whose write it was), `size` and
`sha256`. A path the core kept nothing of answers an empty list, also when the file is gone. It needs an
`fs:read` scope. The history keeps `desk.files.history-max-versions` versions per path (50) and
`desk.files.history-max-bytes` in all (256 MiB), dropping the oldest first.

**fs.restore** writes a version back as fs.write writes it, so what it replaces is kept as a version in
turn, and answers what fs.write answers. It needs an `fs:write` scope. A version the path's history does
not hold is `not_found`; one whose bytes no longer match their `sha256` is `io_error`, and nothing is
written.

**fs.list** returns the entries of one folder with their kind, for files their size, and `modifiedAt`,
when the entry last changed (absent when the OS has none). It is not recursive. It needs an `fs:read`
scope.

**fs.watch** starts reporting changes under a path as `fs.changed` events, recursively when asked, and
returns a `watchId`. Watches end when the caller unloads or its grant is revoked. It needs `fs:read`.

**fs.stat** says what one path is: its `kind`, for files its `size`, `modifiedAt` (absent for symlinks
and when the OS has none) and `readOnly`, the entry's own read-only flag rather than what the caller's
grants allow. A symlink is described itself, never followed. It needs an `fs:read` scope; a missing path
is `not_found`.

**fs.mkdir** creates a folder and answers the folders it `created`, outermost first, the last being the
path. With `parents` it creates missing folders above it too, each inside the `fs:write` scope;
without, a missing parent is `not_found`. Anything already at the path, a folder too, is
`already_exists`.

**fs.rename** renames or moves a file, a folder with its contents, or a link itself (never its target)
from `from` to `to`, in the same folder or another. `scope` is `fs:write` and covers `to`, and `from`
too unless `fromScope` (`fs:write` as well) covers it. It never overwrites: an entry at `to` is
`already_exists`, except `from` itself under another spelling (a case-only rename on a case-insensitive
volume). A folder moved into itself is `invalid_params`. Across volumes it copies `from` to `to` as
fs.copy does, then moves `from` to the OS trash, and answers `crossedDevices: true`; when the trash
refuses, the copy is removed again, `from` stays, and the answer is the trash's error.

**fs.copy** copies a file, or a folder with everything in it, from `from` to `to` and answers the
`bytesCopied`. `fromScope` is `fs:read` and covers `from`; `scope` is `fs:write` and covers `to`. Links
are copied as links, never followed; files keep their permissions. It never overwrites (`already_exists`),
a folder copied into itself and a FIFO, socket or device file are `invalid_params`, and the copy appears
at `to` only once complete.

A rename or a copy may name a `group` (1 to 128 characters, ADR 0247): the changes one action of the
person makes (a paste, a drop of several entries) share it, and their undo entries carry it.

**fs.trash** moves a file, a folder or a link to the OS trash: the macOS Trash, the Windows Recycle Bin,
the freedesktop trash. It needs an `fs:write` scope. It never deletes for good: when the path cannot go to
a trash (none on its volume, or the trash refused), the answer is `unsupported` and the path stays.

For these five, the typed errors are `permission_denied` when a scope or grant does not cover a path,
both ends of a rename or copy checked before anything changes, `already_exists` for a name already
taken, `not_found` for a missing path or parent, and `unsupported` for a trash that cannot take it. An
agent's call to them is not held for the person (ADR 0078): none of them loses a byte, since what they
change goes back through cmd.undo or the OS trash (ADR 0125).

**proc.spawn** starts a program with arguments (no shell), an optional working folder and extra
environment, and returns a `procId`. With `pty` it runs in a pseudo-terminal of that size and the scope
must allow `pty`. Output arrives as `proc.output` events and the end as `proc.exit`. A caller that
unloads, or loses the grant that covers the command, has its processes killed and reaped; their
`proc.exit` still arrives. A bare program name is looked up on the desk's PATH first, then on a PATH
the call sets, so a call finds a program the desk's PATH lacks but never replaces one it has; the
dynamic loader's variables (`DYLD_*`, `LD_*`) are `invalid_params`. An agent's spawn shows its
folder and variables on the approval card, and "Allow for this task" covers only spawns with the same
ones.

**proc.write** writes data to the process's stdin, or to its PTY. It needs the same `proc:spawn` scope
the process was started with. With `close: true` it closes stdin after the data (which may be empty), so a
program that reads to the end, like `git apply -`, sees it; a later write is `io_error`, and a process in
a PTY answers `unsupported` (ADR 0248).

**proc.resize** changes the PTY size of a process started with `pty`; other processes answer
`unsupported`.

**proc.kill** sends a portable signal (`term` by default; `kill`, `int`, `hup`). The process still
reports `proc.exit` when it ends.

**net.fetch** makes one HTTP or HTTPS request to a host inside a `net:fetch` scope, follows no redirects
to hosts outside it, and returns status, headers and the whole body. Non-2xx statuses are results, not
errors; a missed `timeoutMs` is `timeout`. A redirect outside the scope is `permission_denied` before it
is connected to. Header names come back lowercase; `bodyEncoding` is `utf8` for a body that is UTF-8 text
and `base64` otherwise. More than 10 redirects or a body over 64 MiB is `io_error`. A redirect from https
to http is `permission_denied`; one to another origin keeps only the headers that say nothing of who
asks (`accept*`, `cache-control`, `content-*`, `pragma`, `user-agent`); a `Host` or framing header is
`invalid_params`. A name the network answers with this computer's own or a link-local address is
refused for every name but `localhost`, here and for `net.connect`: write the address to reach it.

**net.connect** opens a TCP connection to a `host` (a name or an IPv4 address) and `port` inside a
`net:connect` scope and returns a `socketId` once it is connected; `timeoutMs` (10 s by default) missed is
`timeout`, a refused or unreachable host `io_error`. The bytes the other end sends arrive as `net.data`
events (base64, up to 64 KiB each, in order) and the end as `net.closed`, the socket's last event, with a
`reason` unless the other end closed it. A caller holds at most 8 sockets; another is `invalid_value`. A
caller that unloads, or loses the grant that covers the host and port, has its sockets closed; their
`net.closed` still arrives. The bytes cross the bridge so that app frames keep `connect-src` to the
desk (ADR 0133).

**net.send** writes base64 bytes to one of the caller's sockets and answers once all are written.
**net.close** closes one; closing one that already ended is not an error. Another caller's socket is
`not_found`.

**db.open** opens a database session to a `host` (a name or an IPv4 address, as for `net.connect`) and
`port` (5432) inside a `db:connect` scope and signs in (ADR 0281). `engine` is `postgresql`; any other is
`unsupported`. `tls.mode` is `disable`, `prefer` (the default), `require`, `verify-ca` or `verify-full`;
`tls.ca` is the authorities' PEM, else the system's trust store, and with `require` the chain is checked
too. The sign-in is SCRAM-SHA-256, SCRAM-SHA-256-PLUS whenever TLS is on and the server offers it, md5,
or the password itself only over TLS (a server that asks for it in clear without TLS is `io_error`).
`password` is used once and dropped; without one the core reads the person's password file
(`PGPASSFILE`, else `~/.pgpass`, ignored when others can read it). `passwordRef` names a password the
caller kept with `db.passwords.set` instead (not with `password`): when the password file has no line
for the session, the core reads it from the OS keychain itself, and only when it was kept for the
session's `host`, `port` and `user`; one that is not kept, or was kept for another server, is as if
none was given (ADR 0311). `settings` are startup parameters;
naming `client_encoding` (always `UTF8`), `user`, `database` or `replication` is `invalid_params`.
`readOnly` sets `default_transaction_read_only`. `timeoutMs` (10 s, 120 s at most) bounds the connection
and the sign-in; missed, it is `timeout`. The result is the `sessionId` with the server's `pid`, `auth`,
`tls` (`{ version, cipher }` when on) and every ParameterStatus in `parameters`; or `{ error }`, the
server's refusal, and no session; or `{ needsPassword: true }` when no password was given or found and
the server asks for one. A refused or unreachable host, or a certificate that fails its mode, is
`io_error`. A caller holds at most 16 sessions; another is `invalid_value`. An agent is
`permission_denied`.

`ssh` takes the session through an SSH tunnel (ADR 0359): `host`, `port` (22) and `user` of the SSH
server, and one of `keyFile` (a path the core reads itself, never sent back; `keyPassword` decrypts it),
`agent: true` (the person's SSH agent), `password` or `passwordRef` (a kept password for that SSH host,
port and user); `jump` is a jump host of the same shape, reached first. One SSH connection carries the
session and its cancel requests as channels inside the core, nothing listens on a port, and it closes
with the session. `db:connect` must cover every hop's host and port as well as the database's, and is
checked before anything connects. Host keys are trusted on first use per caller: a key not trusted yet
answers `{ ssh: { hop, stage: "hostKey", hostKey: { status: "unknown", algorithm, fingerprint } } }`,
and `hostKey` set to that fingerprint in the next `db.open` trusts it once the tunnel opens; a key that
differs from the trusted one is `changed` (with `known`) and refused until **db.hostKeys.delete**
`{ host, port }` forgets the trusted one. Any other hop that fails answers `ssh` with its `stage`
(`connect`, `auth` with `keyPassword` or `needsPassword` when one is missing, `forward`) and a
`message` naming the hop.

**db.run** runs one statement by the extended protocol and answers its first page; an earlier result
with pages left is closed first, and while a statement runs, `db.run`, `db.fetch` and `db.copy` are
`invalid_params`. `params` are text or `null`, their types the server's inference unless `paramTypes`
gives OIDs (0 infers). A page holds `pageRows` rows (1,000; 1 to 10,000) or `pageBytes` of values (4 MiB;
64 KiB to 16 MiB), whichever comes first, and always one row; `more` is exact. The first page has
`columns` (`name`, `typeOid`, `typeModifier`, `typeSize`, `tableOid`, `columnNumber`, 0 and 0 for an
expression); `rows` are the server's text or `null`. The last page has the `tag` and `rowCount`, both
counting every page, and `transaction` (`idle`, `open`, `failed`). A statement's error is a result, the
last page's `error`, with every field the server sent by name (`severity`, `localSeverity`, `code`,
`message`, `detail`, `hint`, `position`, `internalPosition`, `internalQuery`, `where`, `schema`,
`table`, `column`, `dataType`, `constraint`, `file`, `line`, `routine`, and `other` by code); after it
the session is ready again. A row over 64 MiB ends its result with `invalid_value`.

**db.script** runs `statements` (each `{ sql, params?, paramTypes? }`, 1 to 10,000) in order on the
session, each as `db.run` runs one, and answers `pages`: each statement's first page, with the notices
it heard (ADR 0344). It stops after a page with `more` (the result or the COPY FROM STDIN stays open
for `db.fetch` and `db.copy`), at the first error unless `goOn`, at a FATAL, and at a `db.cancel`, which
then also stops it before its next statement (`cancelled: true`). A failure that is not the server's,
which `db.run` would have answered as a bridge error, is `failure` and belongs to the statement after
the last page; an empty `statements`, a busy session or another caller's are errors of the call.

**db.describe** asks the server what one statement takes and answers without running it: Parse and
Describe of the unnamed statement, then Sync (ADR 0353). Nothing executes, so it changes nothing and
works on a read-only session. It answers `paramTypes`, the OID of each `$n` as the server infers it
(`paramTypes` in the call fix some, as in `db.run`), `columns` as `db.run`'s first page has them (absent
when the statement answers no rows), `transaction`, and the server's `error` with its `position`, after
which the session is ready again. An earlier result with pages left is closed first; a busy session, a
waiting COPY FROM STDIN or another caller's session are errors of the call, as for `db.run`.

**db.fetch** answers the next page; `close: true` ends the result without reading on. With no result
open it is `invalid_params`.

**db.copy** sends a `COPY ... FROM STDIN` its data, 1 MiB a call (`utf8` or `base64`), and answers
`more: true` while the COPY waits; `done` ends it and `fail` fails it with that message, and either
answers the statement's last page; a server error on a bad row ends it early with that page. A
`COPY ... TO STDOUT` answers pages whose `data` holds its bytes (`encoding` `utf8` for text, `base64`
for binary), read on with `db.fetch`; the first page of either has `copy` (`direction`, `format`,
`columns`). Closing a COPY out early cancels it on the server.

**db.cancel** asks the server to cancel the statement the session runs, on a connection of its own with
the session's TLS mode, and answers once the request is sent; the statement's own answer then carries
57014. With no statement running it does nothing. The session's cancel key never crosses the bridge.
**db.close** ends a session; closing one that already ended is not an error. **db.list** answers the
caller's sessions (`sessionId`, `host`, `port`, `database`, `user`, `pid`, `running`, `more`,
`transaction`), so a frame that slept finds them again.

**db.passwords.set** keeps a `password` in the OS keychain under a `name` the caller chooses (1 to 64
of `A-Z a-z 0-9 . _ -`, replacing what that name kept), for one `host`, `port` (5432) and `user`; a
caller keeps 256 at most, another is `invalid_value`. Nothing answers it back: `db.open` uses it by
`passwordRef`. An app's manifest must declare `db:connect` covering the host and port; no grant is
asked for, since signing in with it is `db.open`'s and its grant's. Where no OS keychain answers it is
`unsupported`, and nothing is kept elsewhere. **db.passwords.delete** forgets one by name (one not kept
is not an error); **db.passwords.list** answers the caller's, each `name` with its `host`, `port` and
`user`, never the password, without reading the keychain. A caller reaches only its own; removing an
app forgets every password it kept. An agent is `permission_denied` (ADR 0311).

A page carries `notices`, every notice the server sent while that call ran, in order (at most 10,000;
`noticesSkipped` counts the rest), so a statement's notices stay with it whatever order the frame hears
things in. A session's events go to its caller alone: `db.notice` for a notice sent outside any call
(with the sign-in, or while idle); `db.call.notice` for each notice a call hears, as it arrives, with the
call's number (`DbPage.call`), the page still its record; `db.notification` for a NOTIFY, also while idle; `db.parameter`
for each ParameterStatus; and `db.closed`, the session's last, with `reason` `closed`, `server` (with its FATAL `error` when it sent
one), `io`, `encoding` (the server's `client_encoding` stopped being `UTF8`), `unloaded` (its app
stopped), `revoked` (the grant that covers it went) or `desk`. The core keeps no timer on a session.
Another caller's session is `not_found`.

**audio.capture.start** opens the microphone under an `audio:capture` scope and returns a `captureId`.
A caller without a grant is asked once, as `perm.request` asks (an app only when its manifest declares
`audio:capture`); then the OS's own microphone permission. The caller hears `audio.frame` every 20 ms: mono LINEAR16 at `sampleRate` (16000
by default), base64, with its level. `audio.ended` comes once, last, with its reason: a stop, the person,
the caller stopping, its last surface closing, a revoke, or the device. The runtime hears
`audio.capturing`, every capture in force and its caller, on each change, so the chrome shows the
microphone is on. With `wakeWord` only the on-device wake engine hears the capture until the wake
word is said (ADR 0503): no `audio.frame` or `audio.heard` reaches the caller before it and the
recogniser does not run; then `audio.wake` comes once and the line's frames and words follow until
the caller stops the capture. A wake capture is 16000 Hz, and with no saying learned it is
`not_found`.
With `transcribe: { lang }` (the desk's language: `ko`, `en`, `ja`, `zh`, `fr` or `de`, ADR 0493)
the capture is also turned into words on this computer (ADR 0406): the caller alone hears
`audio.heard`, the words so far, then the final words once, before `audio.ended`. Recognition runs
on the device, never elsewhere: on macOS the Speech framework with on-device recognition required.
Without a recogniser for the language the start is `unsupported`, and when the OS refuses speech
recognition it is `forbidden`; nothing opens for either. Every end of the capture ends its
recognition too.

**audio.wake.learn** keeps one saying of the wake word (`pcm`, LINEAR16 at 16000 Hz, three seconds at
most) for the caller's wake captures, as features in its own store, never as audio: three at most, a
fourth replacing the oldest. A saying without 0.2 to 2 seconds of speech is `invalid_params`.
**audio.wake.forget** clears them. Both need `audio:capture` with `wakeWord`.

**audio.speaker.learn** keeps one saying of the person's voice (`pcm`, LINEAR16 at 16000 Hz, ten
seconds at most) as the speaker model's embedding in the caller's own store, never as audio: five at
most, a sixth replacing the oldest, and the answer says how many (`sayings`). A saying without a
second of speech is `invalid_params`; with no speaker model on this computer the call is
`unsupported`. **audio.speaker.check** answers whether a line is in that voice (`same`) and how near
(`score`, the cosine, -1 to 1); under 0.4 s of speech is `invalid_params`, and before any saying, or
with sayings a different model learned, `not_found`. **audio.speaker.forget** clears them. All three
need `audio:capture` (ADR 0613).

**audio.turn.check** says how likely the person's line in `pcm` (LINEAR16 at 16000 Hz, ten seconds at
most) is complete, from how it was said (`ended`, 0 to 1): the line-end model on this computer hears
its last eight seconds and keeps nothing. With no line-end model on this computer the call is
`unsupported`. It needs `audio:capture` (ADR 0880).

**audio.capture.stop** closes a capture. Stopping a capture that already ended is not an error. Another
caller's capture is `not_found`, except for the runtime, which may stop any (the person's stop).

**audio.play** plays a piece of one of Eris's lines through the desk's own output (`line`, `pcm` as
mono LINEAR16 at `sampleRate`, base64, ten seconds at most, `last`, and what the line says, `text`); only the runtime may, anyone
else is `permission_denied`. Pieces of one line play in order, and a piece of another line ends the one
playing. **audio.hush** ends the line playing at once. The runtime hears `audio.played` once per line:
`done` after its last piece played, `hushed` after a hush or a new line, or `cut` with the words that
cut her (`heard`) and the capture that heard them. A capture started with `echo: true` has that voice
taken out of its frames and words, and its result says whether it has (`echo`: false where the desk
has no output). While a line plays, a capture of the runtime with `echo` and `transcribe` whose words
begin with a cut-in (`잠깐`, `wait`, `stop` …) over a near voice ends it as `cut`, unless her own
line says that cut-in (ADR 0610).

**ui.surface.open** opens one of the surfaces the caller's manifest declares, optionally at a placement
and with a title, and returns a handle. It needs `ui:surface`. A surface the manifest does not declare is
`invalid_params`, and so is any call by a caller without a manifest (`desk`, `cli`). The runtime hears
`ui.surface.opened` with the handle, the caller, the surface, its placement and title (the call's, else
the manifest's) and mounts it as its display policy says. Opening a surface that is open gives another
handle.

**ui.surface.close** closes a surface the caller opened and sends the runtime `ui.surface.closed`. A
handle the caller does not hold is `not_found`. A caller that unloads has its surfaces closed, each with
its `ui.surface.closed`; losing `ui:surface` leaves them open.

**ui.surface.snapshot** answers a PNG of a surface's last frame as the compositor holds it, for Eris,
agents and tests (ADR 0161): `app` and its manifest's `surface` (`main` when absent), at most
`maxWidth` by `maxHeight` pixels with its aspect ratio kept and never enlarged. The image is the
surface's own pixels, straight alpha, with its size and `scale`, its pixels per CSS pixel; `asleep`
says it is the frame from before the surface slept. It needs `ui:surface`. An app snapshots only its
own surfaces: another app's is `permission_denied`. A caller without a manifest (`desk`, an agent,
`cli`) snapshots any surface. A surface that has shown no frame yet is `not_found`; a desk without a
compositor answers `unsupported`.

**ui.surface.state** is the one request that goes the other way: the runtime sends it to an app's
frame, as it sends `desk.files.visit`, never to the core, and it is not a `BridgeRequest`. Before the
runtime unloads a surface that has not been visible for `desk.display.unload-after`, or one out of
sight past the live budget, `desk.surfaces.live` (ADR 0070, ADR 0134), it asks with the
manifest's `surface` id. An app may answer with `state`, any JSON up to 64 KiB as UTF-8; the runtime
keeps it in memory for the session and hands it back as `restored` in the frame's next `desk:init`,
when the surface shows again. An answer without `state`, an error, a bigger state, no answer within
two seconds or a frame that never said hello: the frame is unloaded all the same and comes back cold.
Answering is optional, and needs no permission.

**ui.notify** shows a notification with a title, an optional body and a level, and returns its id. It
needs `ui:notify`. The core sends the runtime a `ui.notified` event naming the caller; how long it
stays, whether do-not-disturb holds it back and how much history is kept is the runtime's notify policy.

**perm.request** asks the person for a permission, showing the reason when there is one, and resolves
when they answer. `duration` says how long the grant should last: `once` (the next call it allows, then it
expires), `session` (until endue quits, the default) or `always` (kept on disk across restarts). The person
may choose another duration, and the grant carries the one they chose. A refusal is `granted: false`, not
an error. It needs no scope.

The core's prompt policy decides when the person is asked. A request that one of the caller's lasting
grants (`session` or `always`) already covers is granted at once with that grant. Identical requests
(the same caller and permission, scope included) that wait at the same time share one prompt, and the one
answer answers them all; a `once` answer gives each its own grant. A refusal the person makes is
remembered for the session for that caller and that permission: asking again answers `granted: false`
with `reason: "refused-earlier"` at once, without a prompt, until the caller is granted a permission
that covers it, or until the caller sends `again: true`, which it does only from the person's own press
(an Allow button beside the refusal, ADR 0335): that request is asked again. `shell.open` answers such a request `permission_denied` at once. An app's request its
manifest does not declare answers `reason: "undeclared"` at once (ADR 0260).

**perm.query** lists the caller's grants, optionally only those covering a given permission.

**perm.list** lists every caller's grants with the caller that holds each, optionally for one caller, for
the person's permissions view. It needs `perm:manage`.

**perm.answer** is the prompter's half of `perm.request`. Callers that hold `perm:manage` receive a
`perm.prompt` event for each request (who asks, for what, why and for how long) and show it to the person;
the first `perm.answer` for a `promptId` decides, with `granted` and optionally the `duration` the person
chose. Answering a prompt that is already decided or withdrawn is `not_found`. Without such a caller the
core's own prompt decides, and its refusals are not remembered. When a caller asks for a third folder
(`fs:read` or `fs:write` over `<folder>/**`) under the same parent in a session, its prompt carries
`parent`, the same permission over `<parent>/**`; `parent: true` in the answer grants that instead. The
parent is never a root, the home folder or a folder holding it, nor a scope the person refused that caller
earlier; `parent: true` on a prompt without one is `invalid_params`.

**perm.approve** is the prompter's answer to `perm.approval`, the card an agent's irreversible call
waits on. The event names the agent, the `action` (`fs.write`, `proc.spawn`, `net.fetch`,
`cmd.invoke`), the scope the call carries, its `target` (the path, the command, the URL, the command
id) and a `preview`: for a write, a unified diff of the file against what the write puts there (a new
file is all additions) when both are UTF-8 text and the file is at most 1 MiB, the first 200 changed
lines, with `size`, the bytes it writes; for a spawn its command line, for a fetch the method and the
URL, for a command its args as JSON. `task` is the desk's brain turn the call belongs to, when there is
one. The first `perm.approve` decides: `once` runs this call; `task` runs it and lets the agent's later
calls of the same action through, without asking, while the conversation that turn is part of goes on,
when the approved scope covers their target (a write's `fs:write` scope, a fetch's `net:fetch` scope, the
spawn's command, the command's id, a Terminal run's program), and is `invalid_params` without a task;
`always` runs it and keeps the scope the event's `always` names as an `always` grant of the agent, so
those calls never wait again until the person revokes it, and is `invalid_params` without `always`;
`deny` refuses the call `permission_denied` and is not remembered. An approval that is already decided is `not_found`. Without a `perm:manage` holder the
core's own prompt decides, and refuses by default. Once an approved call ran, `perm.approval.done` says
whether it succeeded, with `bytesWritten` for a write and the `error` when it failed; `undoable` will
say when `cmd.undo` (#276) can take a write back. A receipt with `undoable` and a `change` (a file, a
fact, or a batch an agent saved to the system calendar or reminders, `calendar-saved` and
`reminders-saved`, ADR 0481) is taken back through `perm.undoApproval`.

**perm.pending** answers what waits for the person now, under `perm:manage`: every prompt nobody has
answered and every approval nobody has approved or denied, each oldest first and as its event said it,
for a prompter that comes up while they wait. `perm.settled` (`kind` `prompt` or
`approval`, and its `id`) tells every `perm:manage` holder that one stopped waiting: a holder answered
it, its caller unloaded, or a waiting run was cancelled, so each prompter takes down a card another one
answered.

**app.list** returns every installed app with its status (`ready` or `failed` with a reason), whether
it is enabled and built in, its file revision, its manifest and the folder it was installed from (an
absolute path, so `desk.describe` can name and reveal its app.json). It needs `app:manage`.
Each app says its `origin` (ADR 0930): `base` (the installer's), `official` (an app of the release's
list the check holds, or a market record that names the list), `market` (a market record, or a pack's
nested app in the market folder), `made` (the local apps folder) or `developer` (any other folder).
`installed { at, why? }` says when the version installed now came and why: for a market or official
app whose record kept them (`release`, `person`, `eris`, `automatic` or `back`, for app.go_back), and
for a made app when its manifest was saved, with no `why`. A record from before the desk kept them
says no `installed`.

**app.setEnabled** turns an app on or off and remembers the choice; the runtime mounts or unmounts
its surfaces when `app.changed` arrives. It needs `app:manage`. `app.changed` events (installed,
updated, removed, enabled, disabled) go to callers that hold `app:manage`.

**app.save** writes a UI app inside `local.` into the local apps folder and installs it at once,
without a restart (ADR 0807): `{ manifest, files, temporary?, scope }`, the manifest of kind `ui`
with its entry among `files` (text files by relative path, 2 MiB in all, never `app.json`). The
folder is checked as a market bundle is before it takes its place; a new id answers `app.changed`
`installed`, a new version `updated`. An id the desk holds from elsewhere (built in, a market, another
folder) is `already_exists`. Every save takes back the app's grants; its store stays. With `temporary`
the app lands in the folder's `.temporary`, `app.list` marks it `temporary`, and each start installs
it again while it is under a week old and deletes it after; a save of the same id without
`temporary` keeps it for good, and without `files` it keeps the files it has. It needs `app:manage`.

What a saved app may declare (ADR 0947, ADR 0949): commands of its own, `<id>.<name>`, and of
permissions only the person's calendar (`data:read` of kind `event` from `desk.calendar`, and to change
it `cmd:invoke` of `desk.calendar.save`), files the person picks (`fs:read` of `/**`, and to change
them `fs:write` of `/**`) and up to eight named hosts (`net:fetch`; no `*`, no address, not
`localhost`); no `imports`. Once it may reach hosts, change the calendar or change files, each command
is `readOnly` or `irreversible` with risk `send`. Anything else is `invalid_params`, and nothing is
written. The first time a saved app asks for a declared permission after a save, the person answers
one review (`PermPromptData.review`) for all of it; until then, and after Don't allow, an agent's
`cmd.invoke` of its commands is `permission_denied`. Its `net.fetch` never reaches this computer, a
link-local or a private address, and its `perm.request` of files answers `chosen-only`: only
`dialog.open` and `dialog.save` give it what the person picks, once the review is allowed.

**app.review** puts a saved app's review in front of the person again, from Settings › Apps:
`{ app, scope }` answers `{ asked }` before the person answers. Allow grants what it lists until the
next save; Don't allow takes back what an earlier Allow gave, and the app's requests answer
`review-refused` until the next save or until the person allows it there. It needs `app:manage`.

**app.build** hands an app to build to Codex or Claude Code (ADR 0952): `{ app, agent, prompt, again?,
seed?, scope }` makes `<data>/builds/<app>/` beside the apps folder (or keeps it, with `again`), writes
`seed` under `current/`, and starts the program there, confined to that folder whatever the
confinement setting says, with a minimal environment and a time limit; it answers `{ run, folder }`.
One build runs at a time, and where nothing confines the program nothing starts (`unsupported`).
**app.build.read** `{ app, scope }` answers its `state`, run, times and the files the program was
asked for at the top of the folder (`make.json`, `index.html`, `style.css`, `script.js`), never read
through a link; **app.build.drop** stops it and removes the folder. Nothing in a build folder is
installed: the caller checks what it read and saves it with `app.save`. A build folder goes seven days
after its build ended. All three need `app:manage`.

A save of an app `app.save` wrote before keeps the version it replaces (#1935): the core moves its
folder to the apps folder's hidden `.versions/<id>/<version>/`, keeps the last ten there, and raises
the new one's version past it: the given version when it is higher, otherwise the next patch
(`0.1.0` → `0.1.1`). Keeping a temporary app as it is (no `files`) is not a new version.
`app.remove` takes the kept versions with the app, and so does the end of a temporary app's week.

**app.source** reads the files of an app `app.save` wrote: `{ app, version?, scope }` answers
`{ app, version, manifest, files, versions }`, the files of the current version, or of an earlier one
it keeps, every file but `app.json`, and `versions`, the earlier versions kept, newest first. An app
from elsewhere (built in, a market, another folder) is `invalid_params`; a version it does not keep is
`not_found`. It needs `app:manage`.

**app.stats** counts the bridge calls each caller made over the last minute (`windowSeconds`): every
call the core answered, an app's, the runtime's (`desk`) and the CLI's (`cli`), and how many of them
failed, most calls first. It needs `perm:manage`.

**app.processes** lists the desk's own processes as the system's process list shows them now: the
desk's process first, then every process under it, each once, with its `kind` (`desk`, `gpu`,
`page`, `utility`, `helper`, or `program` for one an app started with proc.spawn and its children,
with `startedBy`), its program's file name (a utility's service), its resident memory (`rssBytes`,
shared pages included, so a sum counts them once for each process) and its CPU. Command lines never
come back. It needs `perm:manage` (ADR 0464).

**store.get** reads a value the caller stored earlier; `value` is absent for a key that was never
set. Every caller (the runtime and each app) has its own namespace in desk-core storage, so the
store needs no scope.

**store.set** writes one JSON value (64 KiB at most) under a key in the caller's namespace. Values
survive restarts.

**init.get** returns the setup in force from init.yaml: the profile to start in, and the settings whose
key starts with the caller's id and a dot (`desk.` for the runtime itself). When the file is not in
force, `problem` says why. `file` says where init.yaml is, rooted at `~` inside the home folder. Like
the store, it needs no scope: callers see only their own settings.

**brain.say** sends what the person typed to the brain in the desk's session and returns a local
`turnId` at once. The answer arrives as `brain.turn` events with that id: `started`, `delta` (more text),
`completed`. When the brain is unreachable the turn waits: `offline` carries the sentence to show, the
core keeps retrying, and `online` marks the reconnection before the answer continues. `error` ends a
turn that failed, for example on a desk that became read-only because another desk took the
session's lease. It needs `brain:converse`; each turn's events go only to the caller that said it.
Eris's loop (ADR 0089): a call of one of the desk's tools that names no agent runs as `agent:eris`,
up to 12 calls a turn, and `tool` and `tool-result` (with `tool: { callId, command, provider, title,
ok }`) mark each hand-off to a command and its return. A `tool-result` also carries the `focus` and
`gist` its provider answered with (ADR 0760).

`desk` (`BrainDesk`, ADR 0109 and ADR 0124) is what the person sees as they say the line: the screen
and up to 64 windows, those of the desktop in front first (front to back), then those popped out of
the canvas into OS windows of their own (`out`, the OS window's frame in points, #235), then the
drawer's (`hidden`), then the other desktops' with the desktop each is on (`desktop`); the desktops in order,
`current` marking the one in front; up to 20 windows closed recently, the last first (`closed`, which
`desk.windows.reopen` brings back); and `capabilities`, how many commands the desk knows and can run
now and the apps that are on (`desk.capabilities` lists every command). A pane whose app's frame
stopped answering the desk says so (`responsiveness`, #39): `late` while its window shows Not
responding (`desk.frames.wait`, `desk.frames.stop`), `stopped` once stopped (`desk.frames.reload`).
Since #82 the snapshot is also the window manager's inspection API, which `desk.windows.list` answers
over the bridge and `desk.sock` and the app e2e reads instead of the page: every rect is whole CSS
pixels of the desk, rounded half up; each window on a desktop has its rank in that desktop's stacking
order (`z`, 0 at the back), its `state` (`normal`, `floating`, `snapped`, `filled`) with the part a
snapped or filled one takes (`fill`), and `pinned`; each pane its `id` and `asleep` when the live
budget put its app's frame to sleep (ADR 0134); each desktop its canvas `pan`. Both window managers
answer the same scene (`vectors/valid/desk-windows-list-scene.json`): the runtime's and `desk-wm`'s;
a window out of the canvas keeps its rect where it docks back and has no `z`
(`vectors/valid/desk-windows-list-out.json`).
The core words it before the line, each app on screen with its tools, within 8,192 characters:
each part has its share and, cut short, ends with a line that names the command listing the rest.

`spoken` marks a line the person said aloud, whose answer they hear (ADR 0881): the core tells the
brain in the turn's context (`desk.eris.spoken`) to answer as speech, short and plain, with no
Markdown, lists or code, and a link, a path or a number in words. Only the person's own surfaces may
mark a line spoken; from another caller it is ignored.

**brain.ask** asks the brain one question and returns a local `turnId` at once; the answer is the
arguments the brain calls the caller's `tool` with (ADR 0059). `prompt` is everything the brain gets: the
desk's conversation is neither sent nor written, because each ask opens a session of its own with its
own lease, offers the tool with `toolChoice` naming it (`tools` in `specs/brain/v0`), and releases the
lease once the turn ends. The core never runs the tool and never answers the call. The turn arrives as
`brain.turn` events addressed to the caller only (`started`, `delta`, `completed`); `completed` carries
`structured`, the tool call's arguments, when the brain called the tool with arguments that match its
`schema`, and nothing when it answered in text instead (a brain that does not know tools). `schema` is
a JSON Schema 2020-12 whose `type` is `object`; it may `$ref` the desk's specs by their `$id`, and one
that does not compile is `invalid_params`. An unreachable brain gives the same `offline` turn as
`brain.say`: the ask waits, retries and continues after `online`; a refusal is `error`. It needs
`brain:ask`, which reaches no session of the desk's: `brain:converse` does not cover it, nor it
`brain:converse`. A desk without a brain answers `unsupported`.

**brain.run** runs a line through the desk's agent loop for an agent other than Eris (ED-16, ADR 0496):
the `endue ask` command calls it after its connection became `agent:<id>`. It returns a `turnId` at once;
the turn arrives as `brain.turn` events for the caller only, as a `brain.say` turn does, with `tool` and
`tool-result` steps. Each call opens a session of its own: the desk's session, Eris's memory and her
episodes are neither read nor written, and the turn offers the desk's tools but not `desk-remember`.
Every tool call runs as the caller, whatever agent the brain's call names, under the caller's own grants
and allowlist (`agents.<id>.allow`): a scope is asked for on the desk at its first use, and nothing the
person granted Eris applies. A call that waits for the person's approval says so with a `waiting` event;
with nobody to answer, the approval is held, never decided for the person. `attachments` take bytes only.
It needs `brain:converse`; Eris (`agent:eris`) and any caller that is not an agent get
`permission_denied`, and a desk without a brain answers `unsupported`. `brain.stop` stops the turn, and so
does the caller's last connection ending, unless a call of the turn waits for an approval.

**brain.halt** (JV-10, ADR 0620) stops everything that acts for the person at once: every turn of
Eris's in flight ends `stopped`, every routine run ends `stopped`, every local agent run whose caller is
`agent:eris` stops, hands-free acts and the computer stop are raised, and routine starts are held: a
time that comes meanwhile waits, and `routines.run` is refused, until `resume`. On resume the computer
stop is lowered and a time that passed follows the routine's `missed`. Nothing is undone. The answer
says whether the halt is on and what stopped; `brain.halted` tells the runtime the same, also when a
spoken "stop everything" or the shell's shortcut halted. Only the runtime may call it.

**brain.foresee** (ADR 0800) reads the person's line while they still say it. The runtime sends the
words heard so far once they stood still for a moment, at most four times a line; the core answers at
once whether the decision model is asked (`asked`), asks it the quick path's questions and whether the
line is finished on a thread of its own, and tells the runtime with `brain.foreseen` (`text` as asked,
`finished` from 0 to 1). It asks only where the quick path would ask the decision model at the line's
end, and never twice for the same line: lines are the same when their letters and digits match, case
aside. The quick path at the line's end takes that decision for the same line, or waits for it within
its deadline, instead of asking again. The words stay in memory for at most 30 seconds and are never
logged. Without `text` a line only begins, said or typed (ADR 0982): the core answers `asked: false` at
once and has Eris's brain and the decision model each open the connection the line will be asked on;
nothing is asked and nothing of the line is known. Only the runtime may call it.

**brain.undo** (JV-19, ADR 0655) takes back what Eris did for the person's last request. Every command
answered `ok` inside one of her turns (a brain.say turn, the person's own short-path pick in it, a
routine run) is one of her acts, kept in memory for her last 20 requests; the undoable ones land on the
stack with one `group` and `request` (the person's line, or the routine's name). brain.undo picks her
newest request that still has an act to undo, or one that cannot be undone she has not told yet, and
undoes its entries newest first wherever they sit on the stack, unless a later entry of another caller
or request touches the same path or command: then nothing is undone and `after` names it. The answer
names the request, the titles undone (`done`), the titles that cannot be undone (`kept`: irreversible
commands, and the computer's clicks, typing, keys and drags), the inverse invocations it started, and an
`error` when one stopped it half way. `redo` does her newest undone request again, oldest first.
`requests` takes her newest that many requests as one, as the steps of one protocol run (ADR 0622):
undone newest first, stopping at the first that `after` or an `error` stops, and with `redo` done again
oldest first. `turnId` takes what that turn did instead, wherever it lies among her requests, as the
Undo on its card does (ADR 0892). On a halt, the requests whose turns stopped are marked `stopped`.
Only the runtime may call it.

**brain.acts** lists what she did for her last requests, newest first (`limit`, 5 when absent, at most
20): the request, when she last acted on it, `stopped`, and each act's command, title and `undo`:
`can`, `cannot`, `nothing` (opened or showed something) or `undone`. Read-only commands are not acts.
Only the runtime may call it.

**brain.agents.list** returns one page of the person's agents, newest first, as the brain contract's
`listAgents` answers it (`AgentList` in `specs/brain/v0`, passed through): `spaceId` keeps the agents in
that space, `status` keeps one status, and `page` (from 1) and `limit` (1 to 100) choose the page, with
the brain's defaults when left out. A query the brain refuses is `invalid_params`; a brain that cannot be
reached is `io_error`. It needs `brain:converse`, like the next four, and a desk without a brain answers
`unsupported`.

**brain.agents.card** returns one agent's A2A card (`AgentCard`) by `agentId`. An agent the brain does
not know is `not_found`.

**brain.spaces.list** returns every space the person can open (`SpaceList`), in the brain's order.

**brain.tasks.list** returns one page of the A2A tasks agents handed each other, newest first
(`A2ATaskList`): `targetAgentId` keeps the tasks one agent is doing, `status` keeps one status, and
`page` and `limit` work as for agents.

**brain.status** says which brain the desk talks to: `local` with the model it runs, `cloud` with the
credits left when the brain reports them, or `offline` while the brain cannot be reached. The core asks
the brain on every call; a desk without a brain is `offline`.

**brain.conversations.*** are the conversations with Eris the desk keeps (ADR 0506), under
`brain:converse`. The core records each `brain.say` turn in the current conversation: the person's line,
each step and the answer, masked like agent sessions. `list` gives them newest first, with `query` only
those whose title or a line holds it; `get` gives one with its lines; `resume` goes on in one, in its
brain session while the brain still has it (`continued`), else in a new session told its summary first;
`new` starts one; `delete` removes it and its index item; `export` gives it as Markdown or JSON.
A turn the desk stopped in the middle of is ended, when the desk opens again, by an `error` line marked
`cut` that names the steps it had done (ADR 0507); it is never run again.

**work.*** is the one folder a conversation works in (ADR 0892), under `brain:converse`; only the runtime
may call it, and it always means the conversation `brain.say` goes on in. `set` gives it a folder
(`path`) with `access` `read` or `edit`: the person chose it, so nothing is asked, and `agent:eris` holds
`fs:work` on it for the session, or until it is taken back with `keep: true` (`keep: false` lets a kept one
last this session only; absent leaves it as it is). A disk, the home folder or one above it and the desk's
own folders are `invalid_value`, a missing one is `not_found`. `clear` ends the work: the session's
permission goes and what still runs there is stopped, as with another folder, the conversation's end or a
revoked grant. `get` answers the folder now, the ones worked in before, whether this computer confines
programs and every program that runs; `stop` ends one. Each turn of such a conversation offers the core's own commands
`desk.work.*` (provider `desk.work`), which nobody but Eris can run. The runtime hears `work.changed` when
the folder or its access changes, `work.run` as a program starts, prints and ends, and `work.files` when
Eris's work changed files.

**brain.delegations.*** keep the tasks Eris delegated (ADR 0445, ADR 0507), under `brain:converse`.
`save` replaces each task with its id or adds it to its batch; `list` gives them newest batch first, 40 a
page with `next`; `clear` removes every batch none of whose tasks is queued or running. A desk that opens
again lists the tasks that were queued or running as `interrupted`. A task keeps the session it
continues and the one its run works in (ADR 0761), the baton the earlier tasks handed it with the
lines the person added (ADR 0762), why Eris chose its agent, the continued session's title and
last activity as they were when it started (ADR 0763), and the task it follows, as one more piece of
work for the same agent or as work handed over from it (ADR 0764).

**perm.revoke** gives a grant back. People can revoke any grant at any time; callers learn about it from
`perm.changed`. With a `perm:manage` scope it revokes another caller's grant, for the person's
permissions view.

**perm.grant** gives another caller (`caller`) a permission for the person, without a prompt, when an
act of theirs already answers it (ADR 0131): the runtime, opening a file the person chose, gives the
app that opens it read access to the file's folder, the scope that app would ask for. It needs
`perm:manage`. The grant lasts for `duration` (`session` by default), is logged like any grant, and the
holder hears `perm.changed`; a lasting grant of the caller's that already covers the permission is the
answer, and no new one is made. An agent is never granted anything outside its allowlist, nor an app
anything its manifest does not declare (`permission_denied`).

**cmd.register** adds one of the caller's commands to the registry, or updates it: an id, a title, an
optional description, keywords the palette matches, a JSON Schema for its arguments and a `when` context
expression that the runtime evaluates to offer it (palette, keys). The caller becomes the provider. Ids
are unique: an id another caller provides is `already_exists`. Commands end when their provider unloads
or its app is turned off. It needs no scope. The desk's own commands are registered here too, by the
runtime as `desk`, and the commands a manifest declares (`contributes.commands`) by the runtime for that
app when it mounts (ADR 0017). `undo` names the command that undoes this one (the caller provides it
too); without it, the `undo` the caller's manifest gives the id, if any. `cmd.list` shows it. So do
`description`, `argsSchema`, `resultSchema`, `agent` and `readOnly` (ADR 0088): each the call's, else what
the caller's manifest declares for the id (`description`, `args`, `result`, `agent`, `readOnly`), and
`irreversible`. The desk provider may set `irreversible` for its built-ins. Apps use their manifest
declaration, and MCP servers use their existing read-only policy. Agent invocations of irreversible
commands require approval each time. An agent command without a description, or an irreversible
command marked `readOnly`, is `invalid_params`.

**cmd.unregister** removes one of the caller's commands; an id it does not provide is `not_found`.

**cmd.list** returns the registered commands the `cmd:invoke` scope covers, with their providers, in
registration order. `cmd.changed` events (registered, updated, unregistered) go to subscribers.

**cmd.tools** lists the registered commands marked `agent`, the tools agents are offered (ADR 0088), in
registration order, or with a `query` the best match first (ADR 0495): each with its tool `name` (the id with every dot an underscore, absent past 64
characters), title, description, args and result schemas, `readOnly`, `irreversible`, provider, and
`granted`, whether a grant of the caller covers it now (for an agent, an installed app's command
always, ADR 0268). An agent sees every one its allowlist could let it
run (all of them with an empty allowlist); any other caller those its `cmd:invoke` grants cover. A word
of `query`, in any of the desk's languages, matches by stem or in part the id, the title in any language
the app's messages speak, the keywords or the description; a command matches when one word does, and the
more words match, and the more telling where, the earlier it comes. `limit` is 50 when absent, 200 at
most; `more` says how many matched past it. It needs no scope and spends no grant.

**cmd.invoke** runs a command, whoever provides it, under a `cmd:invoke` scope whose ids cover it. `args`
must match the command's argument schema (`invalid_params` otherwise). It returns an `invocationId` at
once; the provider receives `cmd.invoked` with the id, the args and the caller, which the core records,
runs the command and answers with `cmd.answer`; the caller hears the answer as `cmd.answered`. Clicks,
keys, the palette, Eris, agents and the CLI all invoke the same way. A caller that runs a command on
another's word (a view an agent opened runs its source) names that caller in `onBehalfOf`: the core
checks it too, holds an agent's irreversible call for the person, and tells the provider in
`cmd.invoked`'s `onBehalfOf`, so naming one only ever narrows what runs (ADR 0433). An agent's
invocation inside a turn of its conversation carries that turn's id as `turn`: a provider that keeps
what one request saw keeps it apart from another's.

**cmd.answer** answers one invocation of a command the caller provides: a `result` (any JSON value) or an
`error` (`failed`, or `cancelled` when the person or the provider gave up), not both. An invocation is
answered once; another caller's is `not_found`. A provider that stops leaves its waiting invocations
answered `cancelled`. It needs no scope. With it the provider may say where the answer lies in its
own window, `focus` (a surface of its manifest and up to eight regions of it, each read or written,
in the surface's CSS pixels), and one line of what it found or did, `gist` (at most 40 characters,
never a secret: the desk shows it beside Eris's work and hides it while the screen is shared). The
desk marks a focus from outside the window and never draws over it (ADR 0760).

**cmd.recent** returns the last 200 invocations the core saw, whoever invoked them, oldest first: the
command, the caller, the provider, when it was invoked on the core's clock and, once answered, how long it
took in milliseconds and whether it ended with a result or which error. One still waiting has neither. It
needs `perm:manage`, like the grants an inspector shows beside it.

**cmd.undo** undoes the newest entry of the desk's undo stack, one stack for the desk whoever pushed it
(ADR 0077). An entry is pushed when a command that names an `undo` is answered `ok` (`{ command, args,
result, caller, at, inverse }`), and when `fs.write` or `fs.restore` keeps a version (`inverse` is
`fs.restore`, `result` is `{ version }`); and when `fs.rename`, `fs.copy` or `fs.mkdir` changes files:
`{ command: "fs.rename", args: { from, to } }` is undone by renaming `to` back to `from` (`inverse` is
`fs.rename`), `{ command: "fs.copy", args: { from, to } }` by moving the copy to the OS trash (`fs.trash`),
and `{ command: "fs.mkdir", args: { path, parents }, result: { created } }` by removing the folders it
created, innermost first, while they are still empty (`fs.rmdir`, which names this inverse and is no
bridge method); a folder that holds something now is `invalid_params` and stays, with the entry. `fs.trash`
pushes nothing. A new entry clears what `cmd.redo` could redo, and the stack keeps 200. The scope must cover the entry's inverse (`permission_denied` otherwise, and the stack stays as
it was). For a command, the core invokes the inverse with `{ args, result }` and answers its
`invocationId` (its answer reaches the caller as `cmd.answered`); for a write, it restores the version
before answering, and for a rename, a copy or a new folder it runs the inverse itself before answering. `undone` is the entry, absent when the stack is empty. `cmd.undone { entry, by, redo }`
goes to the caller and to subscribers. An inverse run by cmd.undo pushes nothing. Entries next to
each other on the stack with the same `caller` and `group` (file operations, or entries that carry a
`request`: one request of Eris's, ADR 0655) are one step: cmd.undo undoes them all, newest
first, and cmd.redo redoes them all, oldest first, with one `cmd.undone` that names the newest. When one
of them fails, those already undone (or redone) stay so, the rest stay on their side as a group, and the
answer is the error.

**cmd.redo** runs the entry cmd.undo undid last again: the command with its args, answered as cmd.undo
answers (a write: the core puts back what the undo replaced; a rename, a copy or a new folder: the core
runs it again with its args). The scope must cover the entry's command (`fs.restore` for a write). Its answer pushes the entry again without clearing what is left to redo.

**settings.get** reads one setting. Keys belong to the caller that sets them, like the store; `owner`
names another caller, which needs a `settings:read` scope covering `owner/key`. `value` is absent for a
key that was never set. The value in force is the set value, else init.yaml's, else the default the
owner declares (ADR 0031), each checked against the declaration (`kind`, `choices`, `minimum`,
`maximum`, `pattern`): a value that fails is skipped, so the layer below shows through. A layer with no
value under the setting's name gives the one it holds under an earlier name from `renamed`, and
`migratedFrom` names it (ADR 0080).

**settings.set** writes one of the caller's own settings (64 KiB of JSON at most). Values survive
restarts, and `settings.changed` tells the owner and subscribers whose `settings:read` grant covers it.
A value that fails the caller's declaration of the key is refused with `invalid_value`.

**settings.list** returns the caller's own settings, or with a `settings:read` scope every setting it
covers, whoever owns it, each with its owner and, read under an earlier name, `migratedFrom`.

**settings.invalid** names a value that fell back: owner, key, value, `reason`, and the `file` and
`line` it is written on (init.yaml, a saved profile, an app.json; a set value has neither). The core
logs each one once per run on its `core` channel and sends the event to the owner and to `desk`; each
`init.get` from `desk` sends desk every one still in force, so a runtime that starts after the core
hears them all. It is not an `events.subscribe` name. A name under an app that declares settings but
not this one is a logged warning naming the nearest declared name; a name under any other owner is kept.

**log.write** adds an entry (level, message and structured `fields`) to the caller's own channel. The core
stamps the time. It needs no scope.

**log.tail** returns the latest entries, oldest first: of one channel, or of every channel merged in time
order. `count` is 100 by default and 1000 at most. It needs `log:read`. The core writes the channel
`perm`: every grant (`decision: granted`), every refusal (`refused`) and every call of an agent
(`allowed` or `denied`), with `caller`, `permission`, `scope`, and `target` (the path, command or other
target), `reason`, `duration` and `grantId` where they apply. An agent's irreversible call the person
approved is `approved`, with `approval` (`once` or `task`), `approvalId` and `task`; one they denied is
`refused` with `reason: not-approved`.

**events.subscribe** starts delivering named events about every caller, not only the caller's own:
`app.changed`, `perm.changed`, `cmd.changed`, `cmd.invoked`, `settings.changed`, `log.entry`,
`agents.usage.changed` and `agents.limits.changed` (which need no `agents:manage`). The
`events:subscribe` scope must cover every name, and data permissions still apply: `settings.changed` only
for keys a `settings:read` grant covers, `log.entry` only with `log:read`. It returns a `subscriptionId`;
a caller gets each event once however many subscriptions name it. Subscriptions end when the caller
unloads or the grant is revoked.

**events.unsubscribe** ends one of the caller's subscriptions; an unknown id is `not_found`.

**data.query** returns one page of the index's items that the query matches: its `kinds`, `sources` (a
connector id or `connector/instance`; a view's `$name` is `invalid_params`), full-text `text` and `where`
conditions, in `sort` order (newest `updatedAt` first when absent), `limit` at a time (50, at most 500).
The page's `cursor` asks for the next one; a cursor the core did not hand out is `invalid_params`. It needs
a `data:read` scope, and items of kinds or sources the scope does not cover are left out, not refused.

**data.get** returns one item by its source and id, or no `item` when the index has none or the
`data:read` scope does not cover it.

**data.subscribe** starts delivering `data.changed` events for the items a query selects (its kinds,
sources, text and where conditions; sort, cursor and limit do not apply) and the `data:read` scope
covers, and returns a `subscriptionId`. Each event carries the changes in order; an item that stops
matching arrives as `removed`. Subscriptions end when the caller unloads or its grant is revoked.

**data.unsubscribe** ends one of the caller's data subscriptions; another caller's or an unknown id is
`not_found`.

**connector.list** returns the installed connectors by id, each with its instances (status, the title the
person gave it, its settings but the secret ones) and the kinds of item it brings in. It needs
`connector:manage`.

**connector.connect** adds an instance of an installed connector and returns its id, `default` when none
is given. `settings` follow the connector's `instanceSettings`: a name it does not declare, a value of the
wrong kind or a missing required one is `invalid_params`, and secret values stay with the core and never
come back out (ADR 0036). An unknown connector is `not_found`; an instance id it already has is
`already_exists`. No v0 method starts an OAuth flow.

**connector.disconnect** removes an instance and the items it brought in, which subscribers hear as
`removed`. An unknown instance is `not_found`.

**connector.sync** syncs one instance now and returns `started: true` at once; its progress arrives as
`connector.changed` (`syncing`, then `connected` or `error`). An unknown instance is `not_found`.
`connector.changed` events (`connected`, `updated`, `disconnected`, with the status after the change) go
to holders of `connector:manage`.

**view.list** returns the views by id, with their version, title, description and `source`: `file` for
the person's (`~/.desk/views`), `app` with the `app` id for an enabled view app's inline `view`
or `views` files, which are read-only. The person's files hold item views and universal views (`AnyView`,
ADR 0102): a universal view's line has its `type` and no `version`, and its id for a title when it has
none. Each id is listed once: the person's file shadows an app's view
of its id, then the apps count in `app.list` order. It needs `view:manage`.

**view.get** returns one view whole, with the same `source` and `app`; an unknown id is `not_found`.

**view.save** writes one of the person's views, new or replacing the one with its id. An item view must
pass `specs/view/v0` and its names must resolve (`desk_bridge::view_problems`: every `$name` a `requires`
entry, every param a template reads declared); a universal view (a `type` or a `source`, no `layout`)
must pass `universal.schema.json` and have its id; otherwise it is `invalid_params` and nothing is written.
An id an enabled view app provides is `invalid_params` too ("owned by app ..."), unless the
person's file of that id exists, which it then replaces.

**view.remove** deletes one of the person's views; an app's view is `invalid_params` naming the app,
and an unknown id is `not_found`. `view.changed` events (`saved`, `removed`) go to holders of
`view:manage`. They also follow the view apps: when one is installed, turned on or off, or reloaded,
each id it now provides is `saved` and each it stopped providing `removed`, unless a person's file
shadows it; removing a person's file that shadowed an app's view is `saved`.

**catalog.get** describes what a view, or the brain writing one, can use here: the view components the
desk renders, the connected connectors with their instances and the kinds and fields of their items, and
the registered commands. It takes no params and needs no scope: a caller sees only the connectors and kinds
its `data:read` grants cover and the commands its `cmd:invoke` grants cover.

**shell.open** hands a link to the system and answers `opened: true` once the system took it. `target` is
an absolute URL, opened in the system's default app for its scheme: the browser for `http` and `https`,
the mail app for `mailto`. Only those three are ever opened, whatever a scope says: `file:`,
`javascript:`, `data:`, any other scheme, a URL with control characters and a relative one are
`invalid_params`. The URL goes to the OS as one argument, never through a shell (`open` on macOS,
`xdg-open` on Linux, `ShellExecuteW` on Windows). With `reveal: true`, `target` is a path (`~/...` or
absolute) and its folder is shown in the file manager with the file selected (`open -R`, the
`org.freedesktop.FileManager1` D-Bus call or `xdg-open` of the folder, `explorer /select,`); a path is
only shown, never opened or run, and a missing one is `not_found`. It needs a `shell:open` scope whose
`schemes` hold the URL's scheme, or whose `paths` cover the path; a target the scope does not cover is
`permission_denied` at once. Without a grant that covers the scope the core asks the person first (see
Deny by default): a refusal is `permission_denied`, a caller that unloads first `cancelled`.

**account.status**, **account.signIn** and **account.signOut** are the desk's endue ID (ADR 0089,
ADR 0111). Each needs `account:manage`, which the desk grants to the runtime and to the built-in first
run, and answers `AccountStatus`. `account.signIn` starts the device authorization grant (RFC 8628) with
PKCE through the platform's `/api/v1/auth/device/*`, opens endue ID's page at auth.endue.ai
(`screen: sign-up` asks for the sign-up page) and answers `signing-in` with `signIn`; called again, it
opens the page again. `account.changed` reports `signed-in` with the `profile` from `/api/v1/users/me`,
or a `problem` with its `reason` (`offline`, `denied`, `expired`, `slow-down`, `unavailable`,
`suspended`, `pending-approval`, `region-unavailable`, `rejected`, `session-expired`, `failed`).
`account.signOut` revokes the session
(`/api/v1/auth/logout`) and forgets it. The core renews the session before the access token expires
and gives the token to the brain as its bearer token; no token crosses the bridge.

**agent.list**, **agent.cancel** and **agent.report** are the agent registry (ADR 0100). `agent.list`
answers every agent the desk knows as an `AgentRecord` (`specs/agent/v0`) with its state, Eris first;
`agent.cancel` stops a run by its item id (and `source` when it is not `desk.agents`): a waiting run is
denied, a running command answered `cancelled`, a reported run's reporter hears `agent.cancelled`, and a
local agent's run (source `desk.agents.local`) is stopped as `agents.stop` stops it; a session the person
started (source `desk.agents.observed`) answers `unsupported`, since the desk never signals a program it
did not start. Both need
`perm:manage`. `agent.report` keeps a run of an agent the caller runs, under the caller's own source;
it needs no scope. With it come where the run works (`cwd`, `project`, `branch`, `session`, `access`),
why it waits (`waitingFor`: `answer` with `question`, or `limit` with `resumesAt`; an approval is the
core's own) and `activeAt` (the time of the report when absent); `shares` is the core's alone. Runs are
items of kind `run`: the core records one for every command an agent caller asks for, for every
`agents.ask` (under `desk.agents.local`, by its `runId`), for every session of an agent program the
person started themselves, read from the program's session files while `desk.agents.watch` is on
(under `desk.agents.observed`, as `<session>.<n>`, with `open` when a desk terminal tab holds it, #869)
and for the brain directory's tasks. Each time a
run is kept, waits, goes on or ends, `agent.changed` (the agent and the run) tells every `perm:manage`
holder, which reads `agent.list` again.

**agents.list**, **agents.sessions**, **agents.transcript**, **agents.import**, **agents.ask**,
**agents.runs** and **agents.stop** are the agent programs on this computer (ADR 0110): Claude Code
(`claude`) and Codex (`codex`), not the brain's agent directory. Each needs `agents:manage`, which the
desk grants to the runtime only. `agents.list` names each program whose data folder (`~/.claude`,
`~/.codex`, or `CLAUDE_CONFIG_DIR` and `CODEX_HOME`) or program is there, with its counts; finding one
never starts it, and `program` is absent when it is not on the PATH or in a folder its installer uses.
`agents.sessions` reads the sessions from the program's own files, newest first by default: `from: local` (the
default) the ones not archived, `archive` the archived ones (Codex's `archived_sessions`, and the Claude
Code sessions the Claude app marks archived), `desk` the ones imported. `sortBy` and `direction` order
matching sessions before pagination. Claude sessions carry `originCwd` and `parentSessionId` when
available from the desktop metadata. `agents.transcript` reads one
session's last turns, from the program's file while it is there, else from the desk's copy.
`agents.import` copies sessions, with their last 1000 turns, into the desk's own folder and sends
`agents.changed`; a copy whose source did not change since is `unchanged`. `agents.ask` runs the
program once, without a shell, in its non-interactive mode (`claude -p`, `codex exec`), continuing
`sessionId` in that session's folder or starting a new session in `cwd` (home when absent), and answers
the run at once; read-only unless `access: agent` (Claude Code's plan mode, Codex's read-only sandbox),
and no flag that widens the program's own permission settings is ever passed. Each step arrives as
`agents.run` (`started`, `text`, `tool`, then `done`, `failed` or `stopped` with the whole run);
`agents.runs` lists the last 50 runs and `agents.stop` ends one. While a run is running it carries
`pid`, the OS process id of its program, in the answer of `agents.ask`, in `agents.run` and in
`agents.runs`; a run that ended or was stopped carries none. Session text never goes to the log.
`agents.accounts` names each program's accounts: one per program and home folder (a second home set by
the program's own variable is a second account), its `id` the first 16 hex digits of SHA-256 over the
program, the home's real path and the identity the program records there outside its credential store,
its `label` that identity's name or address (the folder when there is none, with `capability.account:
false`), or the person's own after `agents.accounts.label`, which keeps it in the desk's folder; without
`label` the program's own comes back. Each session of `agents.sessions` names its `account`.
`agents.usage` counts the tokens the sessions used between `from` (inclusive) and `to` (exclusive), both
on a quarter hour, from the programs' own session records, each record once by its own id (a resumed or
compacted session that repeats turns adds nothing; sub-agents' turns count in their parent and in
`side`). Its rows are split by agent and account, then by `groupBy`: `day` and `hour` cut at the UTC
offset `from` is written with, `session` (with the session's title, project, branch and model),
`model` or `project`. The first call of a run of the desk starts the count off the request thread and
answers at once with `complete: false` and `countedThrough`; after that a file is read again only past
the bytes already counted, as the program's folders change. A derived cache under the desk's folder
keeps the counts; deleting it loses nothing. `agents.usage.changed` names the accounts whose counts
moved. Only the programs' session folders and their own account records are read: no credential, no
network, nothing started.
`agents.limits` answers each account's limit windows as the program last stated them, never guessed
and never fetched: `usedPercent` (0 to 100), `windowMinutes` and `resetsAt` when stated, `asOf` and
`source`, `session` where the program writes its windows into its session files (Codex) and `reporter`
where it states them only to a status command it runs (Claude Code's status line). A window is `stale`
with `staleReason: aged` when it is more than 15 minutes old and the account's sessions were active
since, and with `reset` once its `resetsAt` passed with no newer reading; `samples` holds its readings of
the last hour. An account with nothing stated has `windows: []` and its `capability`.
`agents.limits.changed` names the accounts whose windows changed, once per write burst.
`agents.reporter.plan` shows the program's settings file before and after the reporter would be
installed (or removed) and writes nothing; `agents.reporter.install` writes it only while the file holds
the reviewed `before`, keeping what it replaces (ADR 0076) and the person's own status command, which
the reporter runs after itself; `agents.reporter.remove` puts the file back byte for byte, or takes out
only the reporter's part when the person changed the file since. The reporter writes the limit fields it
is handed to a file under the desk's folder and prints what the person's command printed; it reads
nothing else and connects nowhere. A run that ended on its program's own limit message is `failed`
with `limit` (the window and its reset time, from the newest reading).

**studio.agents.list**, **studio.agents.get**, **studio.agents.create**, **studio.agents.update**,
**studio.agents.setStatus**, **studio.agents.remove**, **studio.agents.facets**,
**studio.agents.picture**, **studio.agents.prompt.update**, **studio.catalog.list**, **studio.catalog.recommend**,
**studio.catalog.use** and **studio.conversations.list** are the person's endue AI agents, created and
managed through endue AI's platform API (`specs/platform/v0`, ADR 0122) as endue.ai's Home and Studio
do. Each needs `studio:manage`; a built-in app that declares it holds it, anyone else asks. The core
calls endue AI with the account's endue ID token, which never crosses the bridge, and answers in the
bridge's camelCase. `studio.agents.list` pages through every agent and leaves the deleted ones out;
`create` builds one from a name and a role (endue.ai's default personality unless given) and sets
`model` after, a failure of which is a warning, not an error; `update` changes only the fields given
(identity through the agent, `model` and `visibility` through its settings); `setStatus` to the status
an agent already has succeeds; `remove` deletes softly (purged after 30 days). `facets` reads identity,
settings, the prompt and its newest 50 revisions, skills, connectors and traits at once, and the rest of
what Studio's board shows (ADR 0232): the channels the agent is reached through, the API keys made for
it alone, its endue OS devices and workspaces, how many memories (and rules) it keeps among its newest
200 and how many things it made, and its chat's wallpaper. No secret, key prefix, memory or wallpaper
manifest crosses the bridge. The agent must answer, and any other facet that does not is named in
`problems`. `picture` answers an agent's face as
endue.ai shows it (its character, else its picture, else the one drawn from its slug) as a data: URL
of at most 512 KB, read by the core over https without the token, or nothing when it could not be
read (ADR 0232). `prompt.update` saves `content` as a
new revision, or `restore`s an earlier one. `catalog.use` starts an agent from a catalog agent (30 s at
most) and answers the new agent with what was and was not set up. `conversations.list` answers one page,
each conversation with its Home board column (`activity`: `waiting`, `active`, `failed`, `done`).
Without the desk's endue ID the answer is `signed_out` (also after a 401 that one refresh did not cure);
endue AI out of reach or silent past 15 s is `offline`; its 403 is `forbidden`; an agent or catalog slug
it does not have (404, 410, or an agent already deleted) is `not_found`; a value it refuses (400, 422) is
`invalid_params`; anything else is `io_error`.

**studio.spaces.list** and **studio.spaces.get** (`studio-spaces.schema.json`, ADR 0129) read the endue AI
spaces the person can open, under `studio:manage` and with the same errors. `list` answers the active
spaces (or the archived ones with `archived`), the most recently active first, each with its look (a
`#rrggbb` colour and a glyph) and, for a space the person owns, its summary. `get` reads one space, its
overview and its open rooms at once: the space must answer, and a part that does not is named in
`problems`. It answers the counts, the agents taking part (the front agent first), at most five pieces of
work going on and five newest results, and the rooms with their unread messages. Read only. The bridge
carries no room member, no person's id, no attention reason and no remote picture.

**studio.chat.ask** (`studio-chat.schema.json`, ADR 0395) lets the runtime send one text question
to an active agent or a space's exact Front Desk agent under `studio:manage`. Eris calls the
irreversible `desk.endue.ask` command, and the core holds it for review. The answer carries
the target, conversation, run when known, and state. A completed answer carries up to 12,000
characters of assistant text. The question body is the text the caller supplied for review.

**computer.permissions.status**, **.request** and **.open**, **computer.screenshot**,
**computer.windows**, **computer.apps.list**, **computer.apps.usage**, **computer.ax.tree**, **computer.ax.find** and **computer.verbs** see the
computer under `computer:see`; **computer.replays.list**, **.get** and **.frame** read the replays of agents'
errands under it (the windows each act reached, before and after it, kept 7 days; ADR 0831), and **.export** (an MP4
in the Movies folder, masks filled) and **.forget** are the person's, never an agent's. **computer.point** shows the
person where something is under it: a ring round a
frame with a one-line caption, over any app for a few seconds, sent to the runtime as the event `computer.point`
(ADR 0635); with `stay` it is a teaching mark that stays, numbered by its `step`, until
**computer.point.clear** (event `computer.point.clear`) or the stop takes the marks away (ADR 0787); **computer.input.click**, **.move**, **.drag**, **.scroll**, **.type** and
**.keys**, **computer.ax.perform**, **computer.ax.set** (an element's text, without the keyboard, also in a window
behind the person's, ADR 0830), **computer.apps.launch**, **.activate**, **.hide** and **.quit**, **computer.do**, and
**computer.stop** operate it under `computer:control` (ADR 0120, ADR 0123). The core serves them
through the desk-computer driver the app injects; without one, or on a platform without one (anything
but macOS today), every call is `unsupported`. A scope's `apps` (bundle ids) limit a call to those apps:
listings leave the others out, and an act reaches only the app under the pointer (the mouse), the
frontmost app (the keyboard) or the app named; a display or region screenshot, and launching by path,
need a scope without `apps`. A missing OS permission is `permission_denied` naming the System Settings
pane. Acts run one at a time, rate-limited (60 events a second); `computer.stop` ends the running and
queued ones `cancelled`, and refuses new ones until it is resumed (`resume: true`, never by an agent).
An agent's act, or an app's act on an agent's invocation (`invocationId`), is that agent's: capped by
its allowlist, it waits for a `perm.approval` card (`action` the method, `target` the app, an `input`
preview), whose "Allow for this task" lets the agent's later acts on the same app through until the
turn ends, and it is recorded on a run of the runs board (the invocation's, or one of its own) with
a screenshot after it. No agent operates the desk's own windows. `computer.activity` (`acting`, `waiting`, `done`, `failed`, `stopped`, `resumed`, `watching`, `watched`) tells
the `perm:manage` holders and the holders of `computer:see` without apps, for the banner; `behind` marks an act in
an app that is not in front. While the person works (their own input in the last 5 s), an agent's click, typing or
keys waits for a card that borrows their mouse and keyboard, whatever the task allows; a yes lends them to that agent
until 20 s pass without one. An agent's act in an app behind sends the runtime alone `computer.behind`, with a
picture of that window while it is covered (ADR 0830).
An act is told by what it hits and what it does (ADR 0896, ADR 0897). The card's preview names the
control under the point, at the reference or with the keys, as the screen names it, in the desk's
language, with the whole text typed under the line; `perm.approval`'s `risk` (`pay`, `delete`, `run`,
`send`, `record`, `move`, `agree`) says what the control's name, the app or the key makes it cost, and such
an act asks at every call. Where no word says it, as on a button with only an icon, the caller may:
`costs` on a press, a click, a drag, text or keys adds a card and never takes one away. A caller names what it saw: `seen` (role and title, and the `window` it was
in) at a click's or a drag's point and in the field text goes to, `role`, `title`, `frame`, `checked` and
`expanded` in an element's reference; another control there is `not_found`, before a card and again after
it, as is another window, and a switch switched meanwhile. A look for an agent's request names it
(`invocationId` in `computer.screenshot`, `.windows`, `.ax.tree`, `.ax.find` and `.screen.text`), and the
core keeps what it showed: an act of that agent is `not_found`, and nothing is sent, where the place looks
otherwise by then or is in another window, where the element is in another window, or where the keys
go to another app, window or field, or to a window the person turned to something else; what moves by
itself, and what nothing tells, stops nothing. A display that moved since the agent looked is `cancelled`.
An agent's answer has an `outcome`: `changed`, `same`, or `unsure` (look before acting again), with a
`note` on what it was for; an act that did nothing twice, and any act after five in vain with no look
between, are `cancelled`. The system's password and permission
dialogs, password managers and the settings that guard the computer are `permission_denied` to agents.
Windows of apps the person keeps out (password managers, banks, `eris.seen-skip`, `eris.context-skip`)
are painted over in every picture (`hidden` names them), listed without their titles and refused as a
picture, text or tree. An element answers its state (`checked`, `expanded`, `placeholder`, `help`); a
password field answers no value, and `field` says a person types into it. `computer.ax.tree` gives what
can be pressed its `number`, in reading order. A click and a drag take `modifiers`, `hold` (seconds) and, for a drag,
`through` (points on the way); `computer.input.type` with `paste` puts its text in through the clipboard
and gives the clipboard back (ADR 0899). `computer.screenshot` draws `marks`, a number at each frame, and
with `crop` answers a close-up of that part from the screen's own pixels (ADR 0898).
**computer.screen.text** (`computer-reach.schema.json`, ADR 0898) reads the text in a picture with each
line's frame; where the system has no text recognition (anything but macOS today) it is `unsupported`.
**computer.page** answers the text of the page an app shows, in any browser and in an app built on one
(ADR 0898): from the accessibility tree, so with nothing run in the page, its main part alone when it
names one, at most 20 000 characters (`cut`), and no field's own text.
**computer.apps.installed** finds installed apps by the name a person says, in the desk's language or in
English, each with the bundle id `computer.apps.launch` takes. **computer.apps.icons** answers apps' icons and the names the person sees, by bundle id or name, as square PNGs at twice the points asked for, for a page that shows apps; an app neither running nor in the application folders, or one the scope does not reach, is left out. **computer.only** keeps every agent to one
window (ADR 0900), or to none in particular without `window`: another window, a display, another app and
what the scope would otherwise reach are `permission_denied`, and so is everything once that window is
closed, until the person chooses again; `computer.permissions.status` answers it as `only`.
**computer.check** looks, reads and moves the pointer a point and back, answering what worked and in how
many milliseconds, how long each kind of act took lately (`middle`, `slow`), and how agents' acts went in
each app (`apps`): sent, changed something, changed nothing, kept back, failed, asked first. Both are the
Computer page's alone. **computer.choose** (`computer-choose.schema.json`, ADR 0976) is that app's too: which of
a window's `controls` a `step` of Eris's means, asked of endue AI's decision model where none is called just
that. It answers `chosen`, a place in the list, only when the model is sure enough, else `why` not; and it
asks only while endue AI's brain answers, which is told of the same window.
**computer.verbs** lists the verbs an app answers to (its connector's and the general ladder's, from
the built-in connectors and those apps bring in `contributes.computerVerbs`), each with its tier, whether
it needs what it is about, and its kinds of path; **computer.do** runs one down its ladder as a spoken
line does, the kind that worked there before first, and answers whether a path worked and which (ADR
0442, ADR 0475). For an agent the tier decides the card: `now` needs none when the app has an allowance,
`confirm` and `code` show one at every call that offers only once or deny.
**computer.windows.act** acts on another app's window by its id (ADR 0476): its frame (a rectangle,
or a named place in a display's work area, `work` in `computer.windows`' displays), minimise and
restore, raise (in front of every other window, its app with it, as a click on it would), full screen
on and off, close. A window that refuses answers `unsupported` with the reason. For an agent, close
asks at every call; the rest pass under the app's allowance as any act. `computer.windows` marks the
desk's own windows `desk: true`, so a list of the person's other windows leaves them out.
**computer.plan** asks the person once for several acts in one app (ADR 0885): an app's pid and up
to 32 steps, each a window and its act (not frame), chords, or text. One card lists them in the
desk's language; after it, an act of the same agent in the same request and app whose actions are
steps not taken yet runs with no card of its own. A step not listed, one taken twice, another app, a
key press or typing with another app in front, and anything once the plan ended (its steps taken,
one of them failed, the request over, the stop, a new conversation) ask as before. Only an agent's
acts are planned, inside a request. **computer.apps.quit** of an app a Mac keeps running (the
Finder) is not asked: an agent's quit offers closing its open windows instead, on one plan card, and
answers what it closed; with none open, or for another caller, it answers `unsupported`. ADR 0931
adds `force` to it: the app quits at once, as Force Quit does, and loses what it has not saved. An
agent's waits for the person every time, at every approval level, on a card with `risk` `delete`, which
takes the number on the screen; any other caller is refused but the built-in `endue.computer`, for a
pending `endue.computer.force-quit` that an agent or the person ran. Only an app with a Dock icon is force quit, never the desk itself or
an app a Mac keeps running, and on macOS only. **computer.apps.usage** answers the apps that use the computer most
now, each regular app with the processes under it: `cpu` (percent of one core), `memory` (resident
bytes) and how many `processes` were summed, CPU first, at most `limit` (10), only the apps the scope
reaches, with the computer's `cores`.
**computer.files.open** opens a document (`file`, an absolute path) in the app named by bundle id, or in
the default app for its type (ADR 0477, amending ADR 0047). It never starts a program: a folder (an app
bundle is one), a symbolic link, a file with an execute bit, and executables, scripts, shortcuts, disk
images and installer packages by type are refused before the system is asked, again just before the
open. It needs a read of the file and `computer:control` for the app that opens it; an agent's card
names both.
**computer.pages.open** opens a web page (`url`) in the browser named by bundle id, or in the computer's
default one (ADR 0986). The browser is handed the address as from a link pressed in another app: the page
comes in a tab of its own, no key is pressed, and a closed browser starts. Only an http or https address
goes, with no name or password in it and no space, backslash or character that does not show; any other is
`invalid_params`. An app that opens no web pages is `not_found`. It needs `computer:control` for the
browser; an agent's card names the address and the browser, and Eris's at her level `important` has none.
Linux and Windows answer `unsupported`, as for a document.

**computer.apps.hide** hides a running app by its pid, as the Dock's Hide does (ADR 0662): showing it
again undoes it, so an agent's hide asks for no card. **computer.volumes.list** (under `computer:see`)
lists the disks that can be ejected, never the startup disk, and **computer.volumes.eject** ejects one by
its path under `computer:control`, asking for no card either; when the system refuses (a program still
uses the disk), its refusal is the answer as it said it, and nothing is forced. **computer.trash.empty**
empties the Trash and answers how many items it held. It cannot be taken back: an agent never calls it
itself; it asks through `endue.computer.empty-trash`, an irreversible command that waits for the
person's approval at every call and is held while they are away (ADR 0500), and the computer app names
that invocation, good for one emptying. Where the system offers no way (Linux and Windows today) each
is `unsupported`.

**computer.steps.trail**, **computer.watch.start**, **computer.watch.stop** and **computer.steps.run**
keep a task as steps (ADR 0851), the desk's alone: an agent's call is `permission_denied`. A step
(`ComputerStep`) names its app by bundle id and its element by role and title, never a point:
`open`, `press`, `set` (a `value`) or `keys` (chords). **computer.steps.trail** answers what an
agent's acts that ended well in one turn came to, for the newest eight turns, and `left` for the
acts no step can say. **computer.watch.start** watches the person do a task once through the
Accessibility reads alone (the app in front, its focused element, the OS's count of pointer presses
and the element under the pointer at one), never a key and never a secure field's value, so it needs
no Input Monitoring; `computer.activity` says `watching` until **computer.watch.stop** (or the
banner's Done) says `watched`, and a kept watch is told to the runtime as the event `computer.watched`.
It is `cancelled` while computer use is stopped and `unsupported` where the OS cannot count presses.
**computer.steps.run** does kept steps again as Eris's acts under `computer:control`, through the
pipeline above with her allowlist, the approval card, the runs board, the person's hands and the
stop; `task` makes one run one task for "Allow for this task", and a step whose element is not there
answers `failed` with `gone`.

**update.status**, **update.check**, **update.download** and **update.apply** drive the desk's own
updates (ADR 0054). Each needs an `update:manage` scope, which the desk grants to the runtime and the
CLI only, and each answers the same `UpdateStatus`: the `state`, the running build (`current`), the
`channel` it follows, when the channel index was last read (`checkedAt`) and the build it chose
(`release`, with `staged` once that build is verified on disk, and `received` and `total` bytes while it
downloads). The desk reads its channel index by itself (30 s after start, then every four hours);
`update.check` reads it now, also when `desk.update.check` is off. With `desk.update.auto` on (the
default) a newer build downloads at once; otherwise the state stays `available` until
`update.download`, which is `invalid_params` when nothing is available. `update.apply` checks the staged
build's signature and sha256 again, installs it and restarts the desk; it is `invalid_params` when
nothing is staged. `check`, `download` and `apply` answer at once; progress and outcomes arrive as
`update.changed` with the whole status. A failed step leaves `state: failed` with a `reason`, and a
staged build stays staged. **update.setChannel** `{ channel }` follows another channel: it sets the
person's `desk.update.channel` (the runtime's own `update.channel`), which the next check reads, and
answers the status on the new channel. A build that does not update itself (no updater key, a development
build, the browser stub) answers `unsupported`.

**theme.save**, **theme.import**, **theme.export** and **theme.remove** keep the person's own themes
(ADR 0058). Each needs a `theme:manage` scope, which the desk grants to the runtime and the CLI only. A
user theme is a theme app (`specs/app/v0/theme.schema.json`) in the desk's user themes folder
(`<data>/themes/<id>/`), installed at start like any app but not built in, watched, and announced
with `app.changed`. Which theme is in force stays with `desk.theme.active`: saving or importing one
does not apply it. `theme.save` takes a manifest of kind `theme` whose id is inside `local.` and its
font and image files inline (`files`, base64); with `copyFrom` the files the manifest names that `files`
leaves out are copied from that installed theme's folder at the same paths, which is how a tuned copy
of a built-in theme keeps its fonts. The folder is written beside the others, checked as an app folder
(the schema, the assets and their limits), and only then put in place: when the check fails the answer
is `invalid_params` with the problems and nothing changes. A save replaces an earlier user theme of
the same id whole; an id a built-in or any other app holds is `already_exists`. `theme.import`
installs a `.desk-theme` bundle (`ThemeBundle`: `format: "desk-theme/1"`, the `manifest`, and
`files` by path, base64; 16 MiB at most) given inline (`bundle`), as a file (`path`), or by `url`:
`https` only, downloaded by the core with no redirect to another host and refused unless its bytes
match `sha256`. A bundle whose id is outside `local.` and `market.` lands as `local.<its name as a
slug>`; the rest is as `theme.save`. `theme.export` makes a bundle of any installed theme, built-in
ones too: with `inline: true` it is the answer, otherwise it is written to `path` or to
`<Downloads>/<id>.desk-theme` (`<id>-2.desk-theme` and on when that is taken) and the answer is the
file's absolute path. The same theme exports to the same bytes, and a bundle imported and exported
again comes back byte for byte. `theme.remove` deletes a user theme's folder (`local.` and `market.`
ids only; any other app is `invalid_params`, an id nothing holds `not_found`). A desk that keeps no
user themes folder (the browser stub) answers `unsupported` to `theme.save`, `theme.import` and
`theme.remove`.

**theme.market.list** and **theme.market.fetch** read the theme markets (ADR 0060), under the same
`theme:manage`. `theme.market.list` downloads every index the setting `desk.theme.markets` lists
(`specs/app/v0/theme-index.schema.json`), over `https` from each index's own host, and merges their
themes by id, the first market winning. Each theme comes with its entry (`url` made absolute against
its index), the `market` that listed it, the version installed if any, and a `state`: `available`,
`installed` (as the market publishes it now), `update` (installed from a market, unchanged since, and
the market has other bytes now) or `edited` (installed but changed since, or brought in from a file).
An index that cannot be read leaves its themes out and is named in `problems`. `theme.market.fetch`
downloads a bundle to preview it: `https`, refused unless it matches `sha256`, checked as a theme app
in a temporary folder that goes again, and answered as the bundle; nothing is installed. Installing is
`theme.import` with `url`, `sha256` and `market`: beside a `market.` theme the core keeps where it came
from (`<data>/themes/.market/<id>.json`: the market, the URL, the version, the sha256 and a hash of
the folder as it landed). A later import of the same id by `url` replaces it only while its folder still
has that hash; a theme the person changed is `already_exists` and stays. `theme.remove` forgets the
record with the folder.

**theme.tokens** hands the core the look in force, under the same `theme:manage`: the runtime, which
resolves the theme's six layers and lays the design system's component tokens over them (ADR 0056,
ADR 0090), sends the result each time it changes (a setting, the OS's preferences, a preview, an
installed theme or design system), with the `scheme`, `contrast`, `reducedMotion`, the `theme` and
`design` in force and every token by its camelCase name with its CSS value, `var(--desk-<token>)`
references included. The core keeps the latest table in memory, whole, as the flat table the
compositor draws the desk's chrome from (ADR 0146); the compositor reads each value it needs, and
follows a reference to the token it names. The answer is the table's `revision`, which moves only when
the table changed, and how many `tokens` it holds. Nothing else reads the table over the bridge.

**market.list**, **app.install** and **app.remove** are the market for every kind (ADR 0107,
`specs/market/v0`), under `app:manage`. `market.list` reads the indexes `desk.market.indexes` lists and
the theme markets, and answers every entry once (the first market wins) with its `market`, `verified`
(it comes from the desk's official list, a market whose signature the desk checked, or the endue
index), a `state` (`available`, `installed`, `update`), the version installed and `added`, the
permissions it asks that the installed version was not given. A listing may carry `signer`, the kind of
key whose signature the desk checked (ADR 0863): `release` for the desk's own release list, checked
with the updater key, `market` for a signed market's key; the endue index and any other index have
none, and the desk sets it from its own check, never from the entry's words. Only a `release` listing
may carry `groups`, the bundle group ids the verified release list puts the app in; no index puts an
app in a group, and `entry.tags` never makes one. `app.install { id, market?, accept, sha256?, why? }`
downloads the entry's bundle (https, its sha256 and size), checks it as an app folder
of the entry's id, version and kind, lands it in the market folder and grants it the permissions in
`accept`, which must hold every permission the entry asks (`permission_denied` names the rest). With
`sha256`, the bundle the person reviewed, an install whose list now names another bundle is
`invalid_params`, saying the app changed since it was reviewed, before anything is downloaded, landed
or granted; without it an install takes the bundle the list names now. `why` (`person` when absent,
`eris`, `automatic`) is kept with the app for app.list's `installed` (ADR 0930); the core keeps `eris`
or `automatic` only from the runtime (`desk`) and another caller's as `person`. An
`app` entry installs only from a verified market; themes and design systems go through `theme.import`.
`app.remove` removes what the market installed: its folder, its record, its grants and its lock line;
it also removes a `local.` app of the local apps folder (one `app.save` wrote, temporary or kept) with
its folder.

With `keep` (ADR 0929), `app.remove` takes a market or official app out at once (app.list, its grants,
its connectors' items in the index) and keeps it seven days: its folder and record under
`.market/removed/<id>/`, and what it kept about the person where it is (store with its connectors'
instances, secrets, database passwords, SSH hosts). It answers `kept { until, grants, keys }`: when it
goes, how many grants went and how many saved items wait. A pack or an app no market installed is
`invalid_params`. **app.restore** `{ app }` (`app:manage`) puts it back as the start loads a market
folder, on or off as it was, with its lasting grants, and answers `{ app }`; `not_found` when none is
kept, `already_exists` while an app holds its id. When the seven days end (checked at `market.list`
and `app.restore`) or another `app.install` of its id comes first, the kept copy goes with its data.
`cmd.invoked` carries `appsAsked` for Eris's `desk.apps.update` or `desk.apps.remove` that the person's
own words in the turn asked for; the runtime runs neither for an agent without it.

An update of a market app keeps the version it replaces, one per app (ADR 0912): its folder as it
landed and its record, never for an official app, a withdrawn version or a folder changed since it
landed. A listing names it as `previous`. **app.go_back** `{ app }` (`app:manage`) puts it back with the
permissions it was given and answers `{ app, from, to }`; it is `not_found` when nothing is kept, and
`permission_denied` for an official app or a version its market withdrew (its withdrawn list is read
again first). The version gone back from lists as `installed`, not `update`, until its market lists
another. `app.remove` takes the kept version with the app, and a withdrawn list that names it drops it.

`market.list` also names, as `withdrawn`, every installed market app that is off because its market
withdrew the version installed (ADR 0915): the app, version, market, reason and the version kept to go
back to. It is named at every read until another version installs or the app goes back. A signed
market's index or withdrawn list signed more than a day ahead of the desk's clock is refused, with
both times in its problem; the copy read before serves meanwhile, and a time kept earlier that far
ahead is let go.

**market.search** finds what the markets offer by what it can do (ADR 0916), under `app:manage`: every
entry `market.list` gives (of `kind`, when given), the best first, each with its `score` and up to
three titles of the commands its words met (`does`, in `language` where the entry has it, English
else). An entry scores on its own words and on its commands' words with the scoring the official apps
use: the catalog's titles in every language and keywords for an official app, and for a signed
market's app the commands its market's detail serves (`apps/{id}.json`, `specs/market/v0`
`MarketAppDetail`). Only a search reads details, never `market.list`: each listed app's detail once
per version, the same whatever is installed, at most 32 a search, and one that cannot be read is asked
again after an hour; a market that gives no answer is asked nothing more in that search. What only the
letters of an id, name, description or publisher meet comes after at 0; an empty query lists every
entry at 0.

An installed market app's listing says how it is updated (ADR 0914) as `updates`: `automatic` (the
default), `ask` or `pinned`, which **app.set_updates** `{ app, updates }` (`app:manage`) keeps in its
record, across updates and `app.go_back`; it is `not_found` for an app no market installed and
`permission_denied` for an official app. `automatic: true` marks the update that may install without
asking: a signed market's key checked it, it comes from the market and publisher of the installed
version, its version is higher, it asks for no permission the installed version was not given, this
desk can run it, the installed version was not withdrawn and the app's updates are automatic; never an
official app, a theme, a design system, a view or a pack. An update of an installed app and
`app.go_back` tell `app.changed` as `updated`, a first install as `installed`.

**web.open** opens a web view in the calling window (ADR 0216): an off-screen browser of its own
that shows a remote page, which the desk draws over the caller's surface. It needs a `web:browse` scope;
with a `url` (http or https only) the scope's `hosts`, when it has any, must cover the address's host,
or the call is `permission_denied` at once. The view is hidden until `web.place` gives it a box. `surface`
is the host of the calling window's surface: the runtime, which forwards an app's calls, sets it, and
a call without one is `invalid_params`. Each window can hold its own web view. Opening a replacement in that window
closes its previous view. A desk with no compositor, and a window out of the canvas in an OS window
of its own, answer `unsupported`. The
page gets nothing of the desk: no bridge, no desk scheme, no file; its cookies, cache and storage live
apart from the desk's own pages. Downloads, permission prompts, file choosers and script dialogs are
refused, and a link that asks for a new window loads in the same view.

**web.place** says where one of the caller's views lies in its surface, in CSS pixels from the surface's
top left, and whether it shows (`shown`, true by default). What lies past the surface's edge is not drawn.
With `fill: true`, the box extends from `x` and `y` to the surface's right and bottom edges as the
surface resizes. In that mode the surface size determines the extent. A view hidden rests its page.
A view that is not the caller's is `not_found`.

**web.load** loads an address in one of the caller's views, under the same `web:browse` scope as
`web.open`: an address outside the scope's hosts is `permission_denied`. It answers once the view took
the address; what becomes of the load comes in `web.changed`.

**web.go** steps one of the caller's views `back` or `forward` in its history, loads its page again
(`reload`) or stops its load (`stop`). A step its history does not have does nothing.

**web.focus** gives one of the caller's views the keys, as a press in its page does: typing and the
input method go to the page until a press on the caller's own surface, or the desk, takes them back.

**web.close** closes one of the caller's views; its last `web.changed` says `closed`. Closing one that
already ended is not an error. A view also ends when its window's surface sleeps, goes away or moves out
of the desk, and when its app stops.

**web.read** reads the page one of the caller's views shows (ADR 0272), under a `web:control` scope
whose `hosts`, when it has any, cover the host of the page the view shows (`permission_denied`
otherwise): `web:browse` shows a page, it does not let its app see one. A page that went to another
site between that check and the read is not read (`not_found`); the same holds for `web.act`. It answers the page's `url` and `title`, where it is scrolled to (`scroll`) and its `text` in
reading order: one block a line, a heading after `#`, a list item after `-`, and every element that
can be acted on as `[ref kind "name"]` (`link`, `button`, `field`, `checkbox`, `radio`, `select`,
`tab`, `item`), a field with `= "what it holds"`, a box or a choice with its state. A password is never
in it, what the page hides is left out, and a frame in the page is named, not read. A `[` or `]` of the
page's own words is written wide (`［`, `］`): what stands in `[ ]` is an element the read named. `from` and `max`
(20000 by default) pick a part of the text; `length` is the whole text's. A `ref` names its element
while that is in the page: a page that loads another document names its elements anew.

**web.act** acts in the page of one of the caller's views as the person would, under the same
`web:control` scope: `scroll` (`to` a step `up`, `down`, `left`, `right` of `pages` views, 1 by
default, or to the `top` or the `bottom`; the part of the page that scrolls when the page itself does
not; the answer's `moved` is false when there was nowhere further to go), `show` (an element brought
into view), `press` (an element pressed once with the pointer, brought into view first), `type` (text
typed into a field as written, replacing what it holds unless `replace` is false, with `submit` an
Enter after it), `key` (one of the keys of `WebKeyName`, to `ref` or to what the page has the keys on)
and `choose` (an `option` of a select, by the words it shows or its value). A `ref` the page does not
have is `not_found`; an element that cannot take the act (text into a button, an option a list does not
have) is `invalid_value`. The keys the person has stay where they are: the page takes the act without
the view taking the desk's keys. What the page made of the act is read with `web.read`.

**dialog.open** asks the person for files (`kind: files`, the default) or folders (`kind: folders`) to
open, one or (`multiple`) several, through the OS's own dialog attached to the desk window, its title
naming the app that asks, starting in `startIn` and showing `filters`; one dialog shows at a time. It
answers the `paths` chosen, absolute or, under the home folder, from `~` as the desk's buffers name them,
or `cancelled: true` with none; cancelling is not an error. No permission is needed to ask: the person's
choice is the consent, and only the desk's page and installed apps may ask. Each
chosen file is granted to the caller as `fs:read` on that path, a chosen folder as `fs:read` on the folder
and `<folder>/**`, for the session, as any other grant (`perm.list` shows it, `perm.revoke` ends it).
Nothing else is granted. A chosen path is granted only as the OS named it: one that is not valid UTF-8,
holds a `\` outside Windows, is not in normal form (`.`, `..`, an empty segment, a UNC prefix) or holds
`*` or `?`, which a grant would read as a pattern, is left out of the answer and not granted (none left
reads as cancelled). Any other caller (an agent, an MCP server, `cli`, the palette) is
`permission_denied`; a desk without a window to attach the dialog to answers `unsupported`.

**dialog.save** asks the person for a place to save one file, suggesting `suggestedName` in `startIn`.
It answers the `path` chosen, written as for `dialog.open`, or `cancelled: true` without one. The path is granted to the
caller as `fs:write` and `fs:read` on that path alone, for the session, so the caller writes it with
`fs.write` and can open it again; nothing beside it is granted. Agents and windowless desks are answered
as for `dialog.open`.

## Vectors

`vectors/valid` and `vectors/invalid` hold `{ target, description, instance }` files. Rust
(`crates/desk-bridge/tests/contract.rs`) and TypeScript (`packages/bridge/src/contract.test.ts`) must
judge each one as its folder says.

**voice.hear** (ADR 0444) hands a heard line to hands-free use: `text`, `final` and `lang`. A line
that fits the command grammar acts on this computer at once, with no model and no approval card: a
spoken command is the person's own act. What matters waits for their spoken answer, a yes or the
number shown. The answer says what became of the line: `quiet`, `shown` with the one `line` and
`mark` the person sees, or `eris` with the `text` to run as a turn. **voice.mode** reads or sets how
it listens (`command`, `dictation`, `resting`, `named`). `voice.numbers` and `voice.list` tell the
runtime what to draw. Only the runtime calls and hears them; every other caller is refused.

**system.state**, **system.set** and **system.act** (ADR 0465) read and change the computer itself.
`system.state` under `system:read` answers the output `volume` (0 to 100), `muted`, the `appearance`
(`light` or `dark`) and `power` (`battery` when it runs on it, with `charge`, `charging` and
`minutesLeft` where there is a battery). `system.set` changes `volume`, `muted` and `appearance`,
what is absent staying, and answers the state after it. `system.act` does one thing now: `sleep-display`,
`lock` (the login session, not only the display), `sleep`, `restart`, `shut-down`, `log-out` or
`screenshot` (`to` an absolute path of a PNG, or `clipboard`, the default). Both need `system:control`
naming each group the call touches: `sound` (volume, mute), `appearance`, `display` (sleep-display,
screenshot), `session` (lock, log-out) and `power` (sleep, restart, shut-down); a group the scope does not
name is `permission_denied`. An agent's `restart`, `shut-down` and `log-out` wait for a `perm.approval`
card (`action` `system.act`, `target` the act), approved once at a time. The runtime's hands-free use
calls the same functions and keeps its spoken tiers (ADR 0444). macOS serves them; elsewhere every call
is `unsupported`.

ED-05 (ADR 0471) adds to them. `system.state` also answers `brightness` (0 to 100) and `focus`
(do-not-disturb) where the system can read them, `awake` while the computer is kept awake (`reason`,
`run`, `until`), and with `radios: true` `wifi` (`on`, `network`) and `bluetooth` (`on`, `devices` with
`name` and `connected`). `system.set` also takes `brightness` (group `display`), `focus` (group `focus`)
and `wifi` and `bluetooth` (group `radios`); a change the system has no supported way to make is
`unsupported` and changes nothing. `system.act` adds `keep-awake` (`reason`, optional `run` it ends with
and `minutes`, 60 by default, at most 720; group `power`), `allow-sleep` (group `power`) and
`open-settings` with a `pane` (`wifi`, `bluetooth`, `displays`, `focus`; the pane's group). The built-in
`endue.system` names an agent's `invocationId` on a radio change: it runs when the line of the agent's
turn names the radio or a radio change was approved in that turn, and waits for a `perm.approval` card
otherwise.

ADR 0900 adds a part of the screen and a recording. `system.act`'s `screenshot` takes a `region`, in
screen points. `record` films the main display, or a `region`, without sound for `seconds` (1 to 15, 5
by default) into `to` (a new `.mov` file) or a new file in the person's Movies, and answers its `file`
once it is written (group `display`). An agent's recording runs when the line of its turn asks for one
and waits for a `perm.approval` card otherwise. macOS records; elsewhere it is `unsupported`.

ADR 0931 adds the microphone. `system.state` answers `microphones` (the sound input devices, each an
`id` and a `name`, and the `current` one) and `inputVolume` (0 to 100) where the system can read them.
`system.set` takes `microphone` (an id from that list) and `inputVolume` (group `sound`); given both,
the microphone changes first. A change the system has no supported way to make is `unsupported`.

**clipboard.read**, **clipboard.write** and **clipboard.restore** (ADR 0480) read and write the system
clipboard. `clipboard.read` under `clipboard:read` answers a `kind`: `text` with the `text`, `files` with
the copied files' absolute `paths`, `image` with the picture as `image` (base64) and `mediaType`
`image/png` when it can be had as a PNG of at most 5 MiB, `empty`, or `private` for an entry its source
marked concealed or transient, which is never read out. Files come before text, and text before an image.
`clipboard.write` under `clipboard:write` puts `text` on it and answers `undo`, the id
`clipboard.restore` takes to put the earlier text and its marks back; only the latest write's id is kept,
and a restore after another copy is `invalid_value`, a stale id `not_found`. Agents never call them: an `agent:*` caller is
`permission_denied`, and agents read and write through `desk.clipboard.read` (held for a card unless the
turn's line names the clipboard) and `desk.clipboard.write`. macOS and Windows serve them; elsewhere
every call is `unsupported`.

**mcp.list**, **mcp.save**, **mcp.setEnabled** and **mcp.remove** (ADR 0560) manage the local MCP
servers live: those `init.yaml` lists (`mcp.servers`, read only) and those saved on this device in
`mcp-local.json`. `mcp.list` answers each server's `id`, `source` (`init` or `device`), command line,
`env` names, `enabled`, `state` (`off`, `waiting` for the person's approval, `connecting`, `ready`,
`failed`), `tools` and latest `error`, and the device file's `revision`. `mcp.save` saves a device server,
new ones off; an unchanged definition changes nothing, and an id `init.yaml` holds or a stale `revision`
is `invalid_value`. `mcp.setEnabled` turns any server on or off without a restart (an `init.yaml` server
is turned off on this device only); `mcp.remove` removes a device server and gives back its approval.
All take `connector:manage`; an `agent:` or `mcp:` caller is `permission_denied`. Each change reaches
the holders as **mcp.changed** (`id`, `revision`).

A server is a program (`command`, `args`, `env`) or, since ADR 0562, a local web service: a `url` on
`http://127.0.0.1` or `http://localhost` (Streamable HTTP), saved with `mcp.save` in place of a command.
Turning one on asks for `net:fetch` of its host and port; the desk connects to `127.0.0.1` through no
proxy and follows no redirect. `mcp.previewImport` drafts such entries with their `url`.

**mcp.tools** (ADR 0563) answers the tools a server listed at its latest connection (`name`, `title`,
`description`, `readOnly`, `enabled`); **mcp.setTool** turns one off or on as a command, kept on this
device for `init.yaml` servers too. The server reconnects without asking again.

**mcp.setSecret** (ADR 0564) keeps a server's secret in the OS keychain (`value`), or forgets it (no
`value`): a variable passed to a program, or a header sent to a local web service. `mcp.list` answers the
names in `secrets`; no value is ever answered or kept in `mcp-local.json`. A new or removed name asks the
person to approve the server again; a new value reconnects it. Without a keychain it is `unsupported`.

**mcp.resources**, **mcp.readResource**, **mcp.prompts** and **mcp.getPrompt** (ADR 0566) read a ready
server's resources (text cut at 256 KB, binary parts by size) and prompts (filled, as text messages) for
the person; a server not ready or offering none is `unsupported`. Agents do not reach them.

**mcp.previewImport** (ADR 0561) reads the MCP servers another tool already lists in its own user
configuration (`source`: `claude-desktop`, `claude-code`, `vscode`, `cursor` or `codex`) and answers
`found`, the `file` read (with `~` for home), the device `revision` and up to 64 `drafts`: each with its
`name` there, the desk `id` it would take (free of every id held for something else), `status` (`new`,
`same` when this device already holds it, `unsupported` with a `reason` for a remote server), command
line, `env` names and `values`, the names whose values the file writes. Values are never answered or
copied. It launches and writes nothing; importing is `mcp.save` of the drafts the person picks.

**routines.\*** (ADR 0500) are lines Eris runs by herself on this computer while the desk runs. A
`Routine` names when it runs (`at` times of the day in a `zone`, on the `days` named or every day, or
`every` so many minutes), the `line` for Eris, the `brain`, what it may call without the person
(`allow`: command ids or `prefix.*`), where its answer goes (`notice`, `note`, `mail-draft`), what a
time missed while the computer slept does (`missed`: `once` or `skip`), whether it is `enabled`, and
its `limits` (calls and minutes per run, runs per day). **routines.list** answers the routines with
when each runs next and the calls waiting for the person; **routines.set** adds one or replaces the
one with its id; **routines.remove**, **routines.run** (Run now, the person's act) and
**routines.stop** act on one; **routines.runs** is the runs board, newest first. Nobody approves for a
person who is not there: while the person is away a run's irreversible call is not carded but held as
a `RoutineHeld`, the run ends saying what waits, and **routines.answer** `approve` runs it then, once;
a held call lapses a day after it was held. **routines.presence** is the runtime saying whether the
person is at the desk; coming back, it answers the runs that ended while they were away. A routine
never runs twice at once, and a run past a limit ends with that `limit`. A routine can instead start
on an event (ADR 0501), `when.on`: items that match a query appear or change (`items`), a calendar
event is `before` minutes away (`calendar`), a path changes under a folder (`path`), or a named run or
a program the desk runs ends (`ended`). It holds a read grant, made to the caller `routine:<id>`, for
exactly what it watches (`RoutineListed.reads`); events within `join` seconds of the first make one
run (`start: event`, with how many `events`), which gets their list after its line as data from
others, never as an instruction; `perHour` caps its runs, and what its own run sent or got back never
starts it. `routines.changed` tells the runtime of each change. Only the runtime calls and hears them; every other caller is
`permission_denied`.

**hands.start** and **hands.stop** (ADR 0510) open and close the camera for hand gestures. While it
tracks, `hands.frame` carries the picture's `aspect` (its width over its height) and every hand in each
camera frame (about `fps` a second, 30 by default): its `side` (`left`, `right` or `unknown`, as the person knows their hands), a `score` and its 21
`points` (`x`, `y` as fractions of the frame from its top left, mirrored as the person sees
themselves, and `c`, the tracker's confidence), wrist first and then each finger from its base to its
tip. A frame without hands comes too. `hands.ended` comes once when tracking ends (`stopped`,
`revoked`, `device`). **hands.pointer** moves the system pointer for a gesture (`move`), presses and
releases the left button (`press`, `release`: a drag), clicks (`click`, `double`, `secondary`) or
scrolls `lines`, at `x`, `y` as fractions of the main display. A `double` within a second of a `click`
is that click's second press, so the two make one double click; alone it is both presses. A gesture is the person's own act, like
a key: no approval card; Accessibility not granted or the computer stop raised is `permission_denied`.
Frames never leave the computer and are never kept. Only the runtime calls and hears them; every other
caller is refused. macOS serves them; elsewhere `hands.start` is `unsupported`. With no camera on the
computer it is `not_found`, said before the OS is asked for the camera.

**phone.status**, **phone.setEnabled**, **phone.pair** and **phone.unpair** (ADR 0645) manage the page
a paired phone opens on the local network to talk and type to Eris. It is off until the person switches
it on; `setEnabled` then listens on this computer's private address (`url`, `state: listening`) or says
why it cannot (`failed`, `problem`), and switching it off ends every open page and any pairing while the
phones stay paired. **phone.pair** begins a pairing: a new device id and 32-byte key, the URL
`http://<address>:<port>/#<deviceId>.<key>` and its QR code (`qr`, modules as rows of `0` and `1`),
for five minutes; the key travels only in the URL's fragment, which a browser never sends, and seals
one request, the pairing, in which the phone hands over a key it made for itself. That one seals every
other request and answer between the phone and the desk (ChaCha20-Poly1305). One QR pairs one phone;
a new pairing replaces one that waits; eight phones at most (`already_exists`); `invalid_value` while
the page is not listening. **phone.unpair** removes a paired phone at once (its next request is
refused, its open page ends) or ends the pairing that waits. Only peers on the local network are
answered, every request a phone sealed, served or refused, is a `perm` log entry of `phone:<deviceId>`
(what anyone else sends is logged 60 times an hour at most), and what a phone says goes to Eris as the
person's own line. `phone.changed` tells the runtime of each change (`paired` names a phone that just
paired). Only the runtime calls and hears them; every other caller is `permission_denied`, and a desk
that cannot serve the page answers `unsupported`.

**phone.asks** (ADR 0646) publishes the questions Eris holds (ADR 0621) to every open phone page and every page
that opens; the list replaces the one before. A tier 3 question, an act that cannot be taken back, carries a
two-digit `code` for the phone, a number of its own, and only that number typed on the phone approves it.
While a list is published, a phone's line is first sent to the runtime as **phone.line**; the runtime reads it
as an answer and says so with **phone.lineTaken** (`taken`, and the `reply` the phone shows). A line not taken,
or without a verdict within 2 s, goes to Eris as the person's line. **phone.tell** says her line to every open
page now (`delivered` counts them; nothing is kept for later): what she would say first while the person is
away from the desk. Only the runtime calls and hears them.

**messenger.status**, **messenger.connect**, **messenger.pair** and **messenger.disconnect** (ADR 0960) manage
the person's chat with Eris in their messenger, Telegram first: a bot the person made, whose `token` goes to the
OS keychain and is never answered back. The desk reads the bot's messages itself, by long polling; no server of
endue's is between. `connect` begins a pairing: the one-time link `https://t.me/<bot>?start=<code>` and its QR
code, for five minutes; the first private chat that opens it is the paired one, and `pair` begins another. From
then on that person's own typed lines in that chat alone are their word: any other chat, a group, a bot, a
forwarded message, and what a file or a picture says are not. `state` is `off`, `pairing`, `on` or `failed` with
its `problem` (`token`, `taken`, `offline`); `messenger.changed` tells of each change. **messenger.line** carries
what came: a `text`, a pressed `choice` of the message `messageId`, or that something `forwarded` or `other` came,
without its words; `late` marks one written more than five minutes before it was read. **messenger.send** answers
in the chat with her words, a `picture` or a turn's replay as a video (`film`, addresses and amounts hidden) and
up to four buttons (`choices`); **messenger.edit** changes a message's words or takes its buttons away, and
**messenger.typing** shows that she writes. Each line and each refusal is a `perm` log entry of
`messenger:telegram`. Only the runtime calls and hears them; every other caller is `permission_denied`, and a desk
that cannot serve it answers `unsupported`.

**friends.status**, **friends.turnOn**, **friends.turnOff**, **friends.add**, **friends.answer**,
**friends.update** and **friends.remove** (ADR 0963) manage whose Eris may write to this one, over endue AI's
relay for local agents (`specs/platform/v0/local-agents.openapi.yaml`). `turnOn` gives this computer's Eris a
handle with the signed-in endue ID and reads the relay by long polling; its token goes to the OS keychain and is
never answered. `add` asks the Eris with a handle (`asked`), one that asks this Eris is in `waiting` until the
person answers, and only `friends` are read; `freeTimes` says whether a friend's Eris is told when the person is
free. `state` is `off`, `on` or `failed` with its `problem`; `friends.changed` tells of each change, with the
friend who is `known` just now. **friends.send** gives a friend's Eris one `FriendMessage`, a closed set of
shapes with no sentence to follow in them, and answers its `task` at once; **friends.answered** brings the
answer, `waiting` while their person is asked, or the `problem` that there is none; with `until` the desk tries
on while their Eris is not running. **friends.message** is what a friend's Eris wrote, which **friends.reply**
answers. An appointment is `meet.free` (free times, nothing else of the calendar) answered by `meet.times`,
`meet.settle` answered by `meet.said`, and `meet.kept` once both said yes. A message may come twice: `meet`
names the appointment. An app Eris made is used together by `app.open` (its page and what it keeps, no
permission and no command), answered by `app.said`, then `app.change` from both sides and `app.stop` (ADR 0964):
`share` names it, `n` numbers the sender's states and `on` is the receiver's last one in it. Each message read or refused is a `perm` log entry of `friend:<handle>` without its
content. Only the runtime calls and hears them; every other caller is `permission_denied`, and a desk that
cannot serve it answers `unsupported`.

**call.check**, **call.start**, **call.say**, **call.hush** and **call.end** (ADR 0966) are a telephone call Eris
makes for the person from their own number, through their iPhone. `check` dials nothing: it answers what this desk
`needs` for a call and, for a `number`, how it is `shown`, whether it is `abroad` or why it is `refused`, which
`start` holds to whoever asks: emergency, short and premium numbers are never called. One call is on at a time.
**call.changed** tells its state once each, `press` while the Mac waits for the person's own press on Call and
`talking` with the `pid` its sound comes out of, which `audio.capture.start` hears with `app.quiet`; `ended`
comes last, with its `reason`. `say` plays a piece of Eris's voice into the call and nowhere else, `hush` cuts it,
and **call.said** tells when a line ended. Each call made or refused is a `perm` log entry without the number or
a word of it. Only the runtime calls and hears them; every other caller is `permission_denied`, and a desk that
cannot serve it answers `unsupported`.

**attention.get** (ADR 0630) answers what the desk tells of the person now, so Eris knows when to
speak, when only to show and when to wait: the `active` signals (`meeting`: a meeting app in front, or
the microphone or camera used by another app; `sharing`: the screen shared or recorded; `presenting`:
another app full screen in front; `speaking`: a voice in the desk's own microphone; `typing`: keys in
a burst; `focus`: the desk's or the OS's do-not-disturb; `idle`: no input for a minute), the signals
this computer cannot tell (`unknown`), whether she may speak first aloud (`voice`) and show her HUD
(`hud`), the meeting `app` when known, and `since`. A signal counts after it held for a moment and
ends after a pause, and a signal whose desk setting `eris.attention.<signal>` is off never holds.
`attention.changed` carries each change. Only on/off flags and the levels a capture already computes
are read; no audio, camera or screen frame is read or kept. Only the runtime calls and hears them;
every other caller is `forbidden`.

`away` (ADR 0631) holds when there was no input for the away time (the desk setting
`eris.attention.away-after`, in minutes, and her name heard counts as input) or the screen is
locked or asleep; it holds her voice, and ends at the next input or unlock. `listen` is false while
the screen is locked or asleep: her ear does not stay open for her name then.

`output` (ADR 0632) says where sound goes, `headphones` or `speakers`, from the OS's output device,
and is absent where the OS does not say. `hud` covers every surface she draws over other apps (her
HUD, overlay marks, answer cards, progress lines): one rule hides them all while the screen is
shared. **attention.note** keeps a timing note when the person says she should not have spoken
first then: `saidAt` names the moment, and the core keeps the app in front and the signals that held
then (from the last two minutes). A noted moment holds her next time as `asked`: the same app in
front and its signals holding. **attention.notes** lists the notes, newest first (at most 200), and
**attention.forget** forgets them all and answers how many went. Notes stay on this computer. Only
the runtime calls them; every other caller is `forbidden`.

**seen.status** (ADR 0852) says whether the desk keeps what is on screen (`on`, the desk setting
`eris.seen`, off until the person turns it on), how many moments it holds (`kept`, from `oldest` to
`newest`), its size on disk (`bytes`) and how many `days` a moment stays after it was last on screen
(7). While it is on, the desk reads the text of the window in front over accessibility (never a
picture) once it has been in front for a moment, at most once every 5 s and the same window again
only after the person's input, and keeps it with its app, window, page and time on this computer.
Password managers, banking apps, private browser windows, the desk itself, the apps in
`eris.seen-skip` or `eris.context-skip`, secure fields, and the whole window while a password field
has the focus are never read; card numbers are kept as dots. **seen.search** finds moments by their
`words` (any of them, inside longer words too, Korean included), within `since` and `until` and one
`app`, the ones holding the most words first, then the latest: each `hit` names when (`at`, `until`),
the `app`, the `window`, the `page` without its query, the `words` found, the `snippet` around them
and the `amount` of money nearest to them, and `cheapest` names the hit with the lowest amount when
places show different ones. **seen.forget** forgets what was on screen in the last `minutes`, or
`all`, and answers how many moments went; nothing older than 7 days is ever answered, and it is
deleted within the hour. **seen.show** takes the person back to a moment: its window brought forward,
else its page opened again (http and https only), else a window of its app with its title, else its
app (`shown`); `not_found` when the moment is gone, `unsupported` on a desk without computer use. Only
the runtime calls them; every other caller is `forbidden`.
