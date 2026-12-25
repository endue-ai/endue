# Threat model

What endue protects, from whom, at which boundary, and what stands at each boundary in the code beside this
page. Last checked against the code on 2026-12-25 (0.8.1 and what follows it). endue is pre-1.0, and each
boundary lists the limits it has by design. When you find a way across a boundary, report it privately as
[SECURITY.md](../../SECURITY.md) says, not in a public issue.

The rule every boundary serves: an app or agent reaches a primitive only through the bridge, and the bridge
runs a call only when the person granted a permission that covers it.

## Assets

| Asset | Where it lives | What losing it means |
| --- | --- | --- |
| The person's files | Anywhere on disk, reached under `fs:read` and `fs:write` scopes | Disclosure or change of anything the person can read or write |
| The endue ID session | Its tokens in the OS keychain (ADR 0239); where none answers, `account.json` with mode 0600. Who is signed in is in `account.json` | Someone acting as the person towards endue |
| Other secrets | Database passwords and MCP servers' secrets in the OS keychain (ADR 0311, ADR 0564) | Someone acting as the person towards a third party |
| Conversations and memory | The data folder: conversations, what Eris keeps, screen memory | Reading what the person said, read and wrote |
| App data | One store namespace per caller, the app folders | One app reading or changing another's data or code |
| The desk's settings | `~/.desk/init.yaml`, and `init.remote.yaml` after a sync conflict | A desk that starts with apps off, or with settings someone else chose |
| Grants | The grant file in the data folder (ADR 0029) and the session's grants in memory | Every other asset: a grant is what a call needs |
| What other programs run later | `~/.claude`, `~/.codex`, `~/.claude.json`, git's hooks and settings | Code that runs later, outside any confinement |
| Paired phones' keys | `phone.json` (mode 0600); each phone's copy in its browser | Speaking to Eris as the person from the local network |

## Attackers

| Attacker | Starts with | Wants |
| --- | --- | --- |
| A malicious app | Code the person installed, calling the bridge as itself | Files, tokens or other apps' data beyond its grants; the network without `net:fetch` |
| A compromised marketplace entry | An app changed after review, or a hostile update to one the person trusts | The same, from an app the person already trusts |
| A hostile page or text | Something an app or a web view shows, or an agent reads | To run script with the app's grants, or to steer the person or an agent |
| An agent holding many grants | Tool calls, possibly prompt-injected | To use grants for something the person never meant |
| Another local user | Another account on the same machine | To read the desk's files |
| A tampered sync copy | Write access to a copy of `init.yaml` or its transport | To change how the person's desks start |
| A program an agent hands work to | Claude Code, Codex or a command in a confined run | To leave the confinement, now or through what runs later |
| A peer on the local network | The same network as the desk while the phone page is on | To speak as the person through the page |
| Sound near the microphone | Audio, a video, someone in the room, while the desk listens | To answer an approval or give a command as the person |

Not considered: someone with the person's own OS account (they can already do what endue can), a compromised
OS or hardware, and endue's closed services themselves (report those to endue). An app that slows the desk
down is handled by turning it off, not by this model.

## App pages

A `ui` app is a folder of HTML, JS and CSS, served over the desk's own scheme on a host of its own.

- Each app's page has a browser of its own that answers only that app's pages (ADR 0436), and each renderer
  runs in Chromium's sandbox on macOS (ADR 0148). A release drops the switches that weaken it.
- HTML, SVG and XML carry the policy in `crates/desk-web/src/app-csp.txt`: nothing by default; scripts, styles,
  pictures, media and connections from the app's own files; no frames, no form posts. Every answer has
  `nosniff`. An app reaches the network only through `net.fetch`.
- A call's caller is taken from the page that sent it (`crates/desk-web/src/sender.rs`), so an app calls as
  itself only. Files are served from inside the app's folder, hidden ones never.

Limits: inline script is allowed, so an app that inserts hostile text as HTML runs it with the app's grants.
The desk's own page may name the caller of a call it forwards. On Linux and Windows the renderers run without
Chromium's sandbox for now.

## Links from outside

Any page in any browser, and any program, can hand the desk an `endue://` link (ADR 0244).

- The grammar is closed: a file or folder on this computer, an app that is on, or a command without arguments.
  Anything else is refused whole before anything looks for it, a file on another computer (`//host/share`) too.
- A file and a command wait for the person's yes every time, with "no" first. A link grants nothing.
- No notice repeats a link's text. In a question it loses its control and direction characters, and is cut.

Limits: a link brings an app that is on to the front without a question.

## Web views

An app that holds `web:browse` shows a live web page in a browser the desk owns (ADR 0216).

- A remote page gets no script of the desk's and no bridge. Its cookies and storage are its own. It opens no
  window, downloads nothing and gets no camera, microphone or file chooser.
- Reading and operating a page takes `web:control`, with hosts (ADR 0272). The desk reads the page in a world of
  its own, never says a password, and marks what it read as the page's words. An act is held for approval as acts
  on the computer are.
- The built-in Browser is signed in to endue.ai with a one-time code planted in its cookie jar (ADR 0777).

Limits: what a page embeds from other hosts loads, as on the web.

## WebAssembly and tool apps

- Connectors run as WebAssembly components (`crates/desk-app-host`): 64 MiB of memory and 1 s for a call, each
  import through the same permission engine, a trap in one never affecting another (ADR 0019, ADR 0034).
- `logic` apps run in the same host under `desk app test`; the desk lists them and does not start them yet.
- `tool` apps are to run inside a lightweight VM (ADR 0002). It is not built, so none is started.

## Bridge and permission engine

Every call from an app, an agent or the runtime reaches the core through one handler
(`crates/desk-core/src/handler.rs`).

- Deny by default (`perm.rs`): a call runs only when its scope covers the target and one of the caller's grants
  covers the scope. Scopes are never widened by themselves; only the person adds a grant.
- A prompt has two answers, and Allow lasts until the person revokes it (ADR 0917). What they read is the scope
  that is granted (ADR 0438). Focus starts on Don't allow, and Allow waits a moment after the prompt appears.
- An installed app is asked for, granted and allowed only what its manifest declares (ADR 0260), also when a grant
  from an earlier version says more.
- Identical requests share one prompt, and a refusal is remembered for the session, per caller and scope.
- Paths are checked twice: as written, where `..` above the root is refused and on Windows a backslash or a drive
  after the root too, and as the disk resolves them, so a link out of a granted folder is refused (ADR 0437). The
  desk's own folders answer the runtime and the CLI alone.
- `net.fetch` checks each redirect against the scope and drops credentials when it leaves the origin. A name never
  leads to this computer's own address, except `localhost`; the address a name led to is the one connected to.
- The desk socket is its owner's, and answers prompts and approvals only when the desk was started to allow it
  (ADR 0434). A program that comes over MCP is an agent from its first call (ADR 0086).

Limits: a refusal matches one scope, so a caller that asks for another folder or host is asked about again. An
MCP client says its own agent name: two programs that give the same one share its grants.

## Agents and the brain

The core owns the conversation (ADR 0014): apps receive only their own turns, and never the brain's credentials.

- endue AI is reached over TLS, and only it gets the endue ID token. A brain that `DESK_BRAIN_URL` names gets
  none from a release.
- An agent's call runs as `agent:<id>`, with grants of its own (ADR 0072). When `agents.<id>.allow` in `init.yaml`
  holds anything, nothing outside it is granted or allowed, checked at every call.
- An agent runs unasked only the commands an app offers to agents, and never one of an app that answers the
  person's questions (ADR 0367).
- What cannot be taken back waits for the person even when a grant covers it (ADR 0078): sending, deleting,
  running programs, acts on the computer, and commands their app marks `irreversible`. The card shows the target
  and a preview the core builds from the call itself.
- Eris's level (`eris.approvals`, ADR 0464) says how often she waits: `every`, `important` (the default, where a
  change that stays the person's and a small act run) or `never`. Every other agent waits as at `every`, and
  neither runs through a card in a run nobody is there for (ADR 0664).
- File changes keep their history, so they can be undone (ADR 0373). Every call of an agent, its outcome, and
  every grant and refusal is in the permission log, with secrets masked (ADR 0463).
- Text from pages, titles and tools reaches a brain marked as data, not instructions. Characters nobody sees
  are taken out of a title, a name and a reason, and a command or a scope that holds one is refused (`desk-text`).

Limits: without an allowlist the prompts are the only cap. A brain names the agent it calls for, so a compromised
brain can use any agent's grants. The preview is bounded: a large file shows its size, a long change its first
lines. `irreversible` is the app author's word. Marking text as data does not make a model immune to it, which is
why costly acts wait.

## Confined programs

What an agent, an MCP server or a routine starts, a local agent's run, a native app, and each command line of work
in a folder (ADR 0505, ADR 0590, ADR 0892).

- On macOS each runs under the system sandbox, from a profile written out of its holder's grants: the folders it
  may read and write, a temporary folder of its own, and the network only through a local proxy that asks the
  host grants at each connection. A granted name that leads to this computer's own address reaches it only when that
  address is granted too. Its children are confined with it. Refusals are in the permission log.
- Whatever the grants say, it never reaches the keychains (unless its program keeps its sign-in there), the desk
  socket, the data folder or `~/.desk` (ADR 0926).
- What another program runs later is read and never changed: an agent program's settings, hooks, extensions and
  state, and git's hooks and settings at any depth of the folders it writes. No folder above a denied or kept path,
  nor a link on the way to one, is moved away (ADR 0926, ADR 1004).

Limits: Linux and Windows confine nothing yet, so there such a program starts only once the person lets it run
unconfined (ADR 0691). Every path's name, size and times are readable. Installed packages and build output are the
program's to change, and the next build runs what is in them. A program that works through a daemon (Docker) is not
kept in by its grants, and the person is asked before it runs (ADR 0692).

## Claude Code, Codex and work in a folder

- A run an agent, an MCP server or a routine asks for is confined to what its asker and the program were both
  granted, whatever the setting says (ADR 0665). It writes only when the person approved the work.
- In work in a folder, a line runs at once only confined to that folder, with no host unless one was let. A line
  that deletes, throws work away, sends, takes the administrator's rights or changes the computer waits for the
  person every time.
- Files that hold secrets stay shut by name and by what is in them, unless the person opened them.

Limits: the person's own runs of Claude Code and Codex are confined only when they turn that on. The words that
make a line wait are a table: a line that deletes through an interpreter's own code runs at once, inside the
folder. `/tmp` is shared with the person's other programs.

## Computer use

Eris and other agents press, type and read other apps (ADR 0123; `crates/desk-core/src/computer`).

- Every act takes one pipeline: the app and the control it reaches are found and checked against the caller's
  `computer:control`, it is said in words, and it waits for approval unless it is small and Eris's (ADR 0974) or
  part of a plan the person approved (ADR 0885). Paying, sending, deleting, passwords, installs and agreements
  always ask. Before it runs, the app, the window and the control must still be there (ADR 0897).
- Refused to agents before anyone is asked: the system's password and permission dialogs, password managers, the
  keychain, and the settings that guard the computer (ADR 0461, ADR 0896). One stop ends every act.

Limits: an app the person granted `computer:control` acts within that scope, with no card for each act. A
hands-free command and a hand gesture are the person's own acts (ADR 0444).

## Voice and the microphone

- Only the runtime listens, and only while the person has hands-free use on. "Stop" stops everything.
- A spoken answer goes through the same queue as a typed one. What costs most needs its number, said in the
  person's own voice (ADR 0613). A "yes" long after a question answers nothing, and words never give a lasting
  grant (ADR 0941). The desk takes Eris's own voice out of what it hears.

Limits: a yes to anything less is taken from any voice the microphone hears, and sound from another app is not
taken out.

## Screen memory

- Off until the person turns it on, and no agent can (ADR 0852). It keeps words only, on this computer, for 7 days.
- Never read: password managers, banking apps, apps the person lists, private browser windows, and anything while
  a password field has the focus.

Limits: Eris may search it, and so may another agent the person allows. A secret shown in plain text in an app or a
page the lists do not name is kept.

## The phone page

- Off by default. A QR code pairs one phone, once, within 5 minutes; the phone then speaks with a key it made for
  itself, so a picture of the code opens nothing. Every request and answer is sealed with ChaCha20-Poly1305 under
  that key, bound to the phone, the path, the time and a nonce seen once (ADR 0645).
- Only peers on the local network are answered, 32 at once, and a request must arrive whole within 10 s. A phone
  the person removes is refused at once.
- Every request a paired phone sealed is in the permission log. What others send is told short, in plain characters
  and at most 60 times an hour, so nobody on the network can push the rest out of the log.

Limits: the page itself loads over plain HTTP, so pair a phone on a network you trust: someone who can change that
traffic, or who recorded the pairing and has a picture of its code, can speak as the phone. A paired phone speaks as
the person.

## Markets and installs

- Code installs only from a list whose signature the desk checked with a key it ships: its own release's list of
  official apps (ADR 0861) or a signed market (ADR 0836). No market's key ships yet, so a release installs code from
  its own list alone. How such keys are kept: [market-signing-keys.md](market-signing-keys.md).
- The person reviews what an entry asks, and an install takes the bundle they reviewed, by its digest. A list older
  than the last one read, or dated more than a day ahead, is refused (ADR 0915).
- No market install takes an `endue.` or `desk.` id, or one the desk already holds (ADR 0435, ADR 0843).
- An app whose files changed on disk since its install is not loaded. A version its market withdraws is turned off.
- An official app the person asked for in this turn installs at once, with Undo (ADR 0901). A page, a file, a
  message, a routine or another agent cannot lead to that.

Limits: a desk hears of a withdrawal when it next reads the market. Review before publishing (ADR 0005) is the
market's work, not the desk's.

## init.yaml and its sync

- A copy must parse and validate against `specs/init/v0` before it replaces the local file. When both sides changed,
  the local file stays and the other is saved beside it. The file grants nothing and installs nothing.

Limits: endue does not serve sync yet; the copy stays in the data folder. Nothing shows that a copy came from the
person's own desks, which has to be answered before it does.

## The updater

- Each channel's index, each build's `release.json` and each package carry a signature of one updater key (ADR
  0054). The desk installs only bytes whose length, digest and signature it checked, bound to the version, and checks
  them again before installing. Versions only go up, and an older index is refused.
- Only the person applies a build. Where that takes an administrator, root runs one fixed script that copies the
  package where only root can write and checks it again there (ADR 0163).
- macOS builds are signed and notarised. A release's packages carry a build attestation on GitHub.

Limits: Windows builds are not signed with Authenticode, so SmartScreen warns at a first install. Changing the
updater key takes two releases. A check reads static files and carries no identifier.

## Crash reports

- Nothing is sent until the person says yes on the crash card, and never a report from before that (ADR 0826).
- A report names the version, the system and where the program stopped. Paths under the home folder, the computer's
  name, addresses and the account stay out (ADR 0795).

## Development

- `DESK_APP_DIRS`, `DESK_DEV_APPS`, `DESK_INIT` and the development market's address and key are read by a
  development build only. The remote debugging port opens in a development build only, on `127.0.0.1`.
- `just check` refuses a crate or a licence that `deny.toml` does not allow. The `security` and `codeql` workflows
  look for known weaknesses and for secrets (cargo-deny, cargo-audit, `pnpm audit`, CodeQL, gitleaks) when a
  maintainer starts them, and a release is scanned for secrets as it is handed over (ADR 1003).
- A workflow's secret reaches only the steps that use it, and what is handed one runs actions pinned to a commit
  (`scripts/ci-release-secrets.test.mjs`).

## Keeping this page true

Change this page in the change that moves a boundary: what stands moves out of the limits, and a new limit is named.
ADRs record why; this page records what stands today. A weakness that is not fixed yet is not a limit: it is
reported and fixed as [SECURITY.md](../../SECURITY.md) says.
