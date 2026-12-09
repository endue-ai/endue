# Threat model

What Desk protects, from whom, at which boundary, and what stands at each boundary on `main` today.
"On main" means `main` at 79994bf (2026-10-29). Desk is pre-1.0 and has shipped no signed release, so
several boundaries exist only as decisions. Each gap names the open issue that closes it, or says
"no issue yet". When you find a way across a boundary, report it privately as [SECURITY.md](../../SECURITY.md)
says, not in a public issue.

The rule every boundary serves: an app or agent reaches a primitive only through the bridge, and the
bridge runs a call only when the person granted a permission that covers it.

## Assets

| Asset | Where it lives on main | What losing it means |
| --- | --- | --- |
| The person's files | Anywhere on disk. Reached through `fs.read` and `fs.list` under an `fs:read` scope; MCP tools would see only folders mounted into the VM (ADR 0002) | Disclosure or change of anything the person can read or write |
| Credentials and tokens | The brain's bearer token, an endue ID token for endue AI (`specs/brain/v0/openapi.yaml`). Desk holds none yet: `HttpBrain::with_token` is never called and nothing stores a token | Someone acting as the person towards endue or a third party |
| The endue ID session | The brain session and its lease; `brain.json` in the app data folder keeps the desk id and up to 200 transcript lines | Reading the conversation, or writing to a session as the person |
| App data | `store.json` (one namespace per caller), `apps.json` (enabled state), the app folders | One app reading or changing another's data or code |
| The desk's settings | `~/.desk/init.yaml` (or `DESK_INIT`), endue's copy (a mock file today) and `init.remote.yaml` after a conflict | A desk that starts with apps off, or with settings someone else chose |
| Grants | The permission engine's grants, in memory for the session (`crates/desk-core/src/perm.rs`) | Every other asset: a grant is what a call needs |

## Attackers

| Attacker | Starts with | Wants |
| --- | --- | --- |
| A malicious app | Code the person installed, running as a UI frame, a Wasm instance or an MCP tool, calling the bridge as itself | Files, tokens or other apps' data beyond its grants; the network without `net:fetch` |
| A compromised marketplace entry | An app changed after review, or a hostile update to one the person trusts | The same, from an app the person already trusts |
| A hostile page inside a surface | Content an app shows: a web page, a document, a message, text for an agent | To run script with the app's grants, or to steer the person or an agent |
| An agent holding too many grants | Brain tool calls or an agent app with broad grants, possibly prompt-injected | To use grants for something the person never meant |
| Another local user | Another account on the same machine | To read the desk's files: settings, store, transcript |
| A tampered sync copy | Write access to endue's copy of `init.yaml` or to its transport | To change how the person's desks start |

Not considered: someone with the person's own OS account (they can already do what Desk can), a
compromised OS or hardware, and endue's closed services themselves (report those to endue). An app that
slows the desk down is handled by turning it off, not by this model.

## Boundaries at a glance

| Boundary | Attackers | On main | Gaps |
| --- | --- | --- | --- |
| [UI app iframe](#ui-app-iframe) | app, hostile page | Sandboxed frame, CSP without network, caller named by frame | SVG without CSP, IPC reach untested (no issue yet) |
| [Wasm logic app](#wasm-logic-app) | app | Not run at all | The host, #39 |
| [MCP tool process and the VM](#mcp-tool-process-and-the-vm) | app, agent | Not run at all | The VM and supervisor (no issue yet) |
| [Bridge and permission engine](#bridge-and-permission-engine) | all | Deny by default, scopes never widened implicitly, the prompt policy (CORE-03) | Distinct scopes each prompt, symlinks, Windows paths, dev folders (no issue yet) |
| [Brain and its lease](#brain-and-its-lease) | agent, app | Core holds the conversation; one writer per session; an agent's tool calls run as `agent:<id>`, capped by the person's allowlist, and are logged; its irreversible calls wait for the person's approval with a preview | No TLS, no token storage, no cap without an allowlist, agent ids taken from the brain (no issue yet) |
| [Marketplace](#marketplace) | marketplace entry | ADR 0005 only; `app-validate` checks this repository's apps | Index, signing, verification (no issue yet) |
| [init.yaml sync](#inityaml-sync) | tampered copy | Schema check, both sides kept on conflict, no grants in the file | No authenticity, no real transport (no issue yet) |
| [The updater](#the-updater) | marketplace entry, network | Signed index, manifests and artifacts on R2; the desk checks length, sha256 and the signature bound to the version before installing; versions only go up (ADR 0054) | Keys and bucket (people), Windows Authenticode, update smoke on three OSes (no issue yet) |
| [Local e2e and dev tooling](#local-e2e-and-dev-tooling) | local user, app | Read-only container, loopback servers, secret and dependency scans | Default network in the container, dev switches in release builds, file modes (no issue yet) |

## UI app iframe

A UI app is a folder of HTML, JS and CSS served over the `desk-app-surface` scheme into an iframe
(ADR 0012).

On main:

- Frames get `sandbox="allow-scripts"` and nothing else (`packages/runtime/src/surfaces.ts`): an opaque
  origin, no forms, popups or top-level navigation.
- HTML responses carry `default-src 'none'`, `connect-src 'none'`, `frame-src 'none'` and
  `form-action 'none'`, allowing scripts, styles, images and fonts from the scheme only
  (`crates/desk-web/src/app-csp.txt`, served by `crates/desk-web/src/app_scheme.rs`). An app
  cannot fetch, embed or post anywhere.
- The runtime knows which app calls by the frame a `postMessage` comes from
  (`packages/runtime/src/apps.ts`) and forwards the call under that app's id, so an app can
  only call as itself.
- Each page may run a fixed list of the shell's own commands (`crates/desk-web/src/sender.rs`, in
  place of the Tauri shell's capabilities since #97): the main page `desk_ready`, the start's commands
  and the file dialog, the palette a few of its own, an app frame none. Any
  page the desk knows may make a bridge call, and the shell takes its caller from the frame that sent
  it, never from the call (#43): an app frame on its own `desk-app-surface` host calls as that app
  only, and the palette as its fixed caller. A page the desk does not know is refused.
- The core serves an app's files only from inside its folder (`crates/desk-core/src/manifest.rs`).

Gaps:

- The CSP is attached to `text/html` responses only. Other documents a frame can render, such as SVG,
  arrive without it. No issue yet.
- `'unsafe-inline'` is allowed for scripts, so an app that inserts hostile content as HTML runs it
  with the app's grants. The grants still bound the damage. No issue yet.
- The desk's own page (`desk-app://app/`) may still name the caller of a call it forwards for a
  frame, so the runtime's routing by the sending frame (`packages/runtime/src/apps.ts`) carries
  that part of the boundary; `crates/desk-web/src/sender.rs` tests that no other page can name one.
  No issue yet.
- The runtime e2e fixture serves apps without this CSP, so no test exercises it. No issue yet.

## Wasm logic app

On main, logic apps do not run: `crates/desk-app-host` is an empty crate and the runtime mounts
only `ui` apps. The core still records `logic` and `tool` apps as installed.

Design: each app is a Wasmtime component behind `desk:host` (`specs/wit/desk-host.wit`), whose imports
go through the same permission engine, with a memory limit and an epoch time limit per instance, and a
trap in one instance never affecting another.

Gap: the host itself, #39.

## MCP tool process and the VM

On main, nothing runs: `crates/desk-vm` is an empty crate and no tool app is started.

Design (ADR 0002): every MCP tool runs inside one lightweight Linux VM. Only folders the person allowed
are mounted (virtiofs), the host talks to tools over vsock, and the VM stops when idle. A device that
cannot run the VM tells the person at install time that tools run unisolated.

Gaps: the VM, the tool supervisor, and a permission check on every tool call. No issue yet.

## Bridge and permission engine

Every call from an app or the runtime reaches the core through one command and one handler
(`crates/desk-core/src/handler.rs`).

On main:

- Deny by default. `PermissionEngine::authorize` (`crates/desk-core/src/perm.rs`) runs a call only when
  its scope covers the target (the path) and one of the caller's grants covers the scope. Anything else
  answers `permission_denied` with the missing permission.
- Scopes are never widened implicitly. A scope wider than every grant is denied; the only way to add a
  grant is `perm.request`, which the person answers in the permissions app's prompt (with nobody
  holding `perm:manage`, the core's default prompter refuses every request). Built-in apps hold the
  permissions their manifests declare (`crates/desk-core/src/core_apps.rs`), but for those holding a
  `*` host or program or a `/**` path, and the runtime holds `app:manage`. The one wider scope a
  prompt can grant is the parent folder the core offers (below), and only when the person picks that
  button.
- An app's manifest bounds it (ADR 0260, `crates/desk-core/src/declared.rs`). An installed app is
  asked for, granted and allowed only scopes its `permissions` cover: anything else is refused without a
  prompt (`perm.request` answers `undeclared`), at ask time and at every call, so a grant kept from an
  earlier version or made by the host allows nothing undeclared. A declared `*` host or program, or
  `/**` path, lets any value be asked at run time, never `*` itself. Callers that are not installed
  apps (the runtime, the CLI, agents, MCP servers) keep their own rules.
- The prompt policy (CORE-03, `crates/desk-core/src/prompt_policy.rs`) keeps a caller from wearing the
  person down. Identical requests waiting at once share one prompt; a request one of the caller's
  lasting grants covers is answered without one; a refusal the person makes is remembered for the
  session per caller and scope, so asking again is refused at once (`refused-earlier`) until the
  caller is granted a scope that covers it. The default prompter's refusals are not remembered. A
  caller's third folder under one parent adds an "Allow all of" button for the parent: never a root,
  the home folder or a folder holding it, never a parent the person refused that caller, and focus
  still starts on Don't allow.
- Grants last for the session and live in memory; `once` and `always` are refused, and so is revoking
  another caller's grant.
- Paths are normalised lexically, and `..` above a root is rejected (`crates/desk-core/src/paths.rs`).
- Other apps reach the desk over MCP with `desk mcp` (ADR 0086, `crates/desk-mcp`) on the desk socket.
  Its connections ask `socket.agent` once, so every call the app asks for runs as `agent:<id>`, never
  as `cli`: the agent's own grants, the allowlist, prompts, approvals and the `perm` log apply as for
  the brain's agents (below). A connection that became an agent never goes back to `cli`. Only the
  catalog (app and command names, manifests) is read as `cli`.
- MCP servers init.yaml lists (ADR 0098, `crates/desk-mcp-client`) run as `mcp:<name>` only after the
  person grants that caller `proc:spawn` of the server's command, asked with the command line and the
  variable names; a synced init.yaml alone starts nothing. A server gets a cleared environment plus the
  variables `env` names, and its tools are commands `mcp.<name>.*` that the core makes irreversible
  unless the server marks them read-only, so an agent's call waits for approval. Revoking the grant
  stops the server and removes its commands.
- `store.*` keeps one namespace per caller. Methods the core does not serve yet (`fs.write`, `proc.*`,
  `net.fetch`, `audio.*`, `ui.*`, `cmd.*`, `settings.*`, `log.*`, `events.*`, `perm.list`, `perm.answer`)
  answer `unsupported`.

Gaps:

- A refusal matches one exact scope. A caller that varies its scope (another folder, another host) is
  asked again for each, and three sibling folders bring the parent offer; nothing limits how often a
  caller asks for distinct scopes. No issue yet.
- Path checks are lexical. A symlink inside an allowed folder that points outside it is followed by
  `fs.read`. No issue yet.
- The core splits bridge paths on `/` only and does not enforce the schema's no-backslash rule, so on
  Windows a segment with backslashes can name a folder other than the one the scope was checked
  against. No issue yet.
- An MCP client's agent id is its own word (`desk mcp --agent`): two apps that pass the same id share
  that agent's grants, and every client sees every installed app and command, granted or not. No
  issue yet.
- An MCP server runs in process with the person's rights until the VM (ADR 0002): the grant decides
  whether it runs, not what it does. The grant names the program, not its args, and `readOnlyHint` is
  the server's word. No issue yet.
- Every app under `DESK_APP_DIRS` installs as built-in with its declared permissions granted, in
  release builds too. Grants are keyed by app id, so an app installed later under a built-in's id
  holds that id's grants. No issue yet.

## Brain and its lease

The core owns the conversation (ADR 0014): apps call `brain.say` under `brain:converse` and receive
only their own turns. They never hold brain credentials or reach the network.

On main:

- The brain URL comes from `DESK_BRAIN_URL` and defaults to `http://127.0.0.1:8787/v0`
  (`examples/brain-echo`). The client refuses `https` (`crates/desk-brain-endue/src/http.rs`) and sends
  no token.
- A session has one writer: the lease holder. When another desk takes the lease over, this desk turns
  read-only and refuses to write (`crates/desk-core/src/lease.rs`). The first turn of each run takes
  the lease over.
- Tools the brain asks for run in the core, not in an app (`crates/desk-core/src/agent_tools.rs`,
  ADR 0072). A tool call names its agent (`agentId`) and runs as the caller `agent:<id>`, with grants
  of its own: never an app's, and never another agent's. A call that names no agent runs `echo`
  only, which touches nothing.
- What the cap guarantees: when `agents.<id>.allow` in init.yaml holds anything, the agent is never
  granted, and never allowed, a scope that list does not cover. The check runs at every call
  (`crates/desk-core/src/agents.rs`), so a grant kept from a wider list (a session grant, or an
  `always` grant in the grant file) allows nothing outside the current list; `perm.request` answers
  `outside-allowlist` without a prompt; the parent offer never reaches past the list; and the person
  sees a notice naming the agent. init.yaml is read again at every agent call, so removing a line cuts
  the agent off at its next call, without a restart.
- Inside the list, a call no grant of the agent's covers prompts the person with the agent as the
  caller, and the prompt policy (CORE-03) remembers the answer for that agent only.
- Every grant the person makes and every grant an agent receives, every refusal, and every call of an
  agent (allowed or denied) is written to the `perm` log channel with caller, permission, scope,
  decision and target; `desk perm log --agent <id>` reads it. When an agent's call ends, one more
  line says what became of it (done, failed or cancelled, its duration, why it did not work) with its
  arguments as the log keeps them: text cut to 200 characters, a URL without its query, a text that
  carries a secret masked whole; results are not kept (ADR 0463).
- What the hold guarantees (ADR 0078, `crates/desk-core/src/approvals.rs`): an agent's `fs.write` to a
  path and `net.fetch` to a host that no `always` grant of its own allows, every `proc.spawn`, and
  `cmd.invoke` of a command its provider's manifest marks `irreversible` do not run until the person
  approves that call on a card, even when a session grant covers it. The hold comes after the cap and
  the permission check, inside the methods themselves, so no route around it reaches them. The card
  shows the agent, the target and a preview built by the core from the call itself (a diff of the
  file against the bytes it would write, the command line, the method and URL, the args). "Allow for
  this task" covers only the same action on targets the approved scope covers, until the desk's turn
  ends; Deny refuses that call. With nobody holding `perm:manage`, the default prompter refuses. Calls
  of the runtime, the CLI and apps are never held. Approvals and denials go to the `perm` log.

Gaps:

- No TLS, so a brain anywhere but this machine would be reached in plain HTTP. No issue yet.
- No token storage: tokens belong in the OS keychain only. No issue yet (#65 lists it as a requirement).
- An agent without an allowlist (or with an empty one) is not capped: every first use prompts and the
  prompt is the only gate. No issue yet.
- The agent id is the brain's word: a compromised brain can call as any agent id, and so with that
  agent's grants and allowlist. No issue yet.
- Bridge methods that need no scope (an agent's own store, settings and log channel, `perm.request`)
  run for an agent without the allowlist's say, as for any caller. No issue yet.
- An agent's `always` grant switches the hold off for writes and fetches inside it, and a task is a
  desk turn: an A2A task that spans turns asks again in each. No issue yet.
- The preview is bounded: a binary file or one over 1 MiB shows only the size, a long diff its first
  200 changed lines, a fetch its method and URL but not its body or headers. No issue yet.
- `irreversible` on a command is its app author's word; a command that is not marked runs on the
  agent's `cmd:invoke` grant alone. No issue yet.
- Nothing takes an approved write back yet: Undo waits for `cmd.undo` (#276).

## Marketplace

On main there is no marketplace: apps load only from folders on disk (`DESK_APP_DIRS`,
`DESK_DEV_APPS`).

Decided (ADR 0005): every submission is checked automatically (manifest, permission vocabulary, static
scan), signed by the marketplace when published, and sent to manual review when it asks for broad
`proc` or `net` permissions. Desk installs only bytes whose marketplace signature checks out, so the
installed bytes are the reviewed bytes. The `app-validate` workflow already runs `desk app
validate` on every app in this repository.

Gaps: the index, signing, verification at install time, and asking again when an update wants more
permissions. No issue yet (#65 lists them as requirements).

## init.yaml sync

The core syncs the whole file through a `SyncRemote` (ADR 0016). Until endue serves sync, `MockRemote`
keeps endue's copy in `sync-mock.json` in the app data folder.

On main:

- A pulled copy must parse and validate against `specs/init/v0` and a version Desk reads before it
  replaces the local file (`crates/desk-core/src/sync.rs`, `init.rs`). Writes are atomic.
- When both sides changed, the local file stays and endue's copy is saved next to it as
  `init.remote.yaml`, so no edit is lost.
- The file can only pick the mode, start apps disabled, set settings and turn sync on. It cannot
  grant permissions or install apps.

Gaps:

- No authenticity: nothing shows a copy came from the person's own desks. The digest (FNV-1a) only
  tells versions apart. An app that trusts a setting as if the person typed it can be steered by a
  tampered copy. No issue yet.
- No real transport and no endue ID sign-in yet. No issue yet (#65 lists it as a requirement).

## The updater

Design: ADR 0054 and `docs/ko/updater-requirements.md`. Builds are static files on Cloudflare R2. Each
channel's index, each build's `release.json` and each artifact carry a minisign signature from one
updater key, which lives only in the `signing` and `stable` environments that AI tokens cannot reach
(`AGENTS.md`, "Boundaries"). The public key goes into the binary at build time (`DESK_UPDATER_PUBKEY`),
so a build without it never updates itself. A desk chooses its next build on the device from the
signed index and installs only bytes whose length, sha256 and signature, bound to the version, it
checked when it downloaded them and again before installing. Versions only go up, and an index older
than one the desk has seen is refused, so a stale or replayed copy cannot bring back a build that was
taken down. A check carries no identifier: it reads static files.

On main: the `update.*` contract with `update:manage` (#274), the decisions in `desk-update` (#292), the
core serving `update.*` and `desk update` (#303), the app's HTTPS transport and its installer, using
the Tauri updater on the original desk (#297) and `desk_update::install` on the CEF desk (#47, ADR
0147), with the tray's Restart to update, and the release workflows
(`release-build`, `canary`, `release`, `promote`, `rollback`; #298), which publish nothing until people
provision the R2 bucket, the updater key and the Apple certificate. Applying a build stays with the
person: only the runtime and the CLI hold `update:manage`, and the runtime asks the person when anyone
else invokes `desk.update.apply`. The updater runs only in builds with a key
(`desktop/desk/shell/src/release.rs`), and no page's commands install anything
(`crates/desk-web/src/sender.rs`), so a page can only ask the core's `update.apply`. Where the desk
may not write its app, the OS asks the person once (#99, ADR 0163). On macOS root then runs only
`crates/desk-update/src/install/admin.sh`, handed its inputs as arguments, never as script text: it
copies the verified archive into a folder only root can enter, checks the copy's SHA-256 again and
unpacks that copy without owners or set-uid bits, so nothing the person's account can change after
the check is installed, and the new app belongs to root.

Gaps: Windows Authenticode, since the certificate type is not chosen (SmartScreen warns on a first
install); `.deb` updates ask for a password through pkexec; the update smoke
(`e2e/smoke/update-two-hops.sh`) runs on macOS and Linux, Windows by hand (#61); the real
administrator prompts (macOS, pkexec, UAC) are tried by hand only (#61); rotating the updater key
takes two releases.

## Local e2e and dev tooling

On main:

- The runtime e2e runs headless Chromium natively (ADR 0144, which ended ADR 0018's Linux container);
  its fixture server binds to `127.0.0.1`. The app e2e opens the CEF desk's remote debugging port on
  `127.0.0.1` for a debug build only; its chromedriver is pinned by SHA-256
  (`e2e/driver/chrome-for-testing.json`) and accepts local connections only.
- Development servers bind to loopback: the e2e fixture server and `examples/brain-echo` on
  `127.0.0.1`, the app's dev server on `localhost`. brain-echo accepts any token, which is fine only
  because it is local.
- CI scans dependencies and secrets on every PR (`.github/workflows/security.yml`: cargo-deny,
  cargo-audit, `pnpm audit`, gitleaks). Dependabot is off; dependency updates come from the team's
  own pull requests.
- An agent hook blocks direct Playwright commands (`scripts/agent-hook.mjs`).

Gaps:

- Nothing proposes dependency updates on a schedule since Dependabot is off: a vulnerable version
  stays until the scans above flag it or someone updates it. No issue yet.
- The e2e container keeps Docker's default network, though the tests serve their fixtures inside it.
  No issue yet.
- `DESK_APP_DIRS`, `DESK_DEV_APPS`, `DESK_BRAIN_URL` and `DESK_INIT` work in release builds too.
  No issue yet.
- Desk writes its files with the default umask, so another local user can read `init.yaml`,
  `store.json` and the transcript in `brain.json` wherever the home folder lets them. No issue yet.

## What the 2026-11-21 hardening put on main

These stand on top of what each section above says (ADR 0432 to ADR 0440 record why):

- Agents: an agent runs unasked only a command its provider offers to agents; others ask the person
  first, the commands of an app that answers for the person are never an agent's, and a call made
  for another caller is checked as that caller. Approval and prompt ids cannot be guessed.
- Commands, keys and profiles: an app registers only its own command ids; manifest keys, aliases,
  palette results and profiles stay within the app that declares them.
- The desk socket: it answers prompts and approvals only when the desk was started to allow it; a line
  that is not JSON, or longer than 16 MiB, ends the connection.
- Processes: a program is found on the desk's PATH first; loader variables are refused; the approval
  card shows a spawn's folder and variables, and "for this task" covers only what it showed.
- Installs: a market install never takes an id the desk holds; a theme bundle carries no manifest of
  its own; nested manifests in a pack are read as strictly as the pack's.
- Pages: a surface's browser answers only its own app's pages; every app document is served with
  its policy and `nosniff`, hidden files never; drops and drags go through the source's file grants.
- Files: a call reaches only where its scope really is, links resolved; the desk's own folders are
  the runtime's and the CLI's; a call on a whole folder needs a scope over all of it; undoing another
  caller's file change needs write access to it.
- Prompts: what the person reads is the scope that is granted; the asking app's dialog is in front;
  allowing answers wait a moment after a question appears.
- Text from others: book markup and links are drawn as text; titles and tool answers reach a brain
  marked as data.
- Programs a folder brings: Git and Git Studio run no program a folder's own git settings name unless
  the person trusts the folder; Docker Studio runs a suggested command only with flags it knows.
- Network: a name never leads to this computer's own address (except `localhost`); a redirect to
  another origin keeps only headers that say nothing of who asks, and never goes from https to http.
- Computer use: every step of an act reaches the app it was allowed for.
- MCP servers: the person's yes holds for the command line they saw.
- Releases: actions are pinned to commits, a channel index is checked against the updater key before
  it is re-signed, and an administrator's install reads only bytes the person's account cannot
  change. Signing and storage keys are still set for a whole release job (a gap).

## Keeping this page true

Change this page in the PR that moves a boundary: a mitigation that lands moves from Gaps to On main,
and a new gap names its issue. ADRs record why; this page records what stands today.
