---
status: accepted
date: 2026-12-15
decision-makers: Team endue
---

# The desk reaches macOS apps through its own scripts, asked app by app

Builds on [ADR 0640](0640-the-persons-macos-shortcuts-are-commands-in-the-tier-they-pick.md) (the person's Shortcuts run by
macOS's own program), [ADR 0642](0642-stop-everything-ends-the-shortcut-runs-too.md) (stop
everything) and [ADR 0643](0643-eris-lists-the-permissions-she-needs-and-what-each-is-for.md) (what Eris
needs). Epic #1493, issue #1497.

## Context and Problem Statement

Much of what the person keeps lives in macOS's own apps: mail in Mail, notes in Notes, the pages
they read in Safari. These apps have no data API the desk can read, but each answers Apple Events,
and JavaScript for Automation (JXA) can drive them through `/usr/bin/osascript`. A script can do
anything the person can in an app, and much more (`doShellScript`), so who writes the script and
when macOS asks the person decide whether this is safe. macOS asks once per app ("endue wants to
control Mail") and only at the first Apple Event; a hardened app may not ask at all without an
entitlement. How does Eris read and write these apps without a way to run arbitrary scripts, and
with the person's consent asked at a moment they understand?

## Decision Drivers

* No caller ever sends script text: a script is code the desk ships and reviews
* macOS's prompt comes after Eris has said why she needs the app, never out of the blue
* Reading changes nothing in the app: no app is launched, nothing is marked read
* Every run ends: a time limit per script, and "stop everything" ends it at once
* The same consent answer for every run, whoever asked: the desk's

## Considered Options

* The desk's own JXA scripts, one per verb, run by osascript; macOS's answer read first (chosen)
* A generic "run this AppleScript" command that agents fill in
* Scripting Bridge or raw Apple Events from Rust in the desk's process
* Accessibility (reading the apps' windows) only

## Decision Outcome

Chosen option: "the desk's own JXA scripts", because a fixed script per verb is as narrow as a data
API, JXA reaches every scriptable app with one runner, and osascript is macOS's own program, as
`/usr/bin/shortcuts` is for ADR 0640.

* **desk-sys `scripting`.** A `Script` (id, app, time limit, whether it writes) is compiled into
  the desk; its source starts with a prelude whose `run` takes the params as one JSON argument and
  answers one line of JSON, `{ok}` or `{error: {code, message}}`. osascript runs it by its full
  path with no shell (`-l JavaScript -e <source> <params>`); its answer is at most 1 MiB. Apple
  Event errors keep their meaning: -1743 denied, -1744 not asked, -600 and -609 not running,
  -1728 not found.
* **Consent per app, read first.** `AEDeterminePermissionToAutomateTarget` tells macOS's answer for
  an app without asking. Granted: the script runs. Never asked: the command fails with words that
  tell Eris to say in one line why the request needs the app and to call again with
  `allow: true`, which asks with macOS's own prompt and waits for the person. Denied: the words
  name System Settings > Privacy & Security > Automation, and the runtime offers that page once a
  day. Not running: the words say the app is closed; a read never launches one.
* **Commands, not a runner.** The core registers one command per verb (first `desk.safari.tabs`),
  answered on a thread of its own. A read is read only and Eris runs it without a scope prompt, as
  she runs `desk.contacts.find`; a write is irreversible, so it waits for the person's approval;
  any other agent needs its `cmd:invoke` scope. Each answer says `from`, so a brain takes it as data
  ([ADR 0440](0440-text-from-others-reaches-a-brain-marked-as-data.md)).
* **Writes make, never send or remove (#1498).** The writes are a new note
  (`desk.apple-notes.add`) and a message opened in Mail for the person to send
  (`desk.apple-mail.draft`); nothing sends, deletes or moves. A write names no risk, so it waits
  for the person at the default approval level too
  ([ADR 0464](0464-eris-asks-only-before-what-matters.md)), whichever agent
  calls it. A read changes nothing in its app: Mail's messages keep their read state.
* **Kept out of memory.** A turn that read Mail, Notes or a Safari page keeps none of the answer in
  its episode, as a contacts find keeps none
  ([ADR 0482](0482-contacts-are-read-only-person-items-and-eris-finds-a-few.md)); the episode says which
  app answered. Each item a read answers names its source (`mail:<id>`, `notes:<id>`,
  `safari:<url>`).
* **Stopped and held.** Every run is kept with its `Stop` (shared with Shortcuts, in
  `desk_sys::stop`); `brain.halt` raises them all, and none starts while halted.
* **Automation in `system.access`** is read from the same answer: granted once any scripted app is
  allowed; `unknown` while the apps are closed, since macOS tells only of a running app.
* **Release build.** The app carries `com.apple.security.automation.apple-events` and
  `NSAppleEventsUsageDescription`; without them the hardened runtime refuses every Apple Event of
  the desk and its children, and macOS never asks.

### Consequences

* Good, because nothing outside the desk's reviewed scripts can drive an app, and adding a verb
  is a script, a test against fake apps in Node, and one row of the verbs table.
* Good, because the person meets macOS's prompt right after Eris says why, and a refusal is
  explained in words with the page to change it.
* Bad, because a script can break when an app changes its dictionary; each script is small and
  tested, and a failure says what went wrong.
* Bad, because JXA is slow per property (one Apple Event each), so scripts cap how much they read.
* Bad, because macOS keeps consent per app for the desk as a whole: once Mail is allowed, any agent
  the person lets run a Mail verb reaches it; the desk's own scopes and approvals stay the gate.

## More Information

* desk-sys `src/scripting.rs`, `src/scripting/` (runner, consent, prelude, scripts, fake);
  desk-core `core_scripting.rs` and `core_scripting/verbs.rs`.
* Tests: `crates/desk-sys/tests/scripting.rs` (runs with a stand-in osascript) and
  `scripting_apps.rs` (every script in Node against fake apps, `tests/scripting/harness.mjs`);
  `crates/desk-core/tests/scripting.rs`, `scripting_apps.rs` and `scripting_episode.rs`.
* Verbs (#1497, #1498): `desk.safari.tabs`, `desk.safari.read`, `desk.apple-mail.find`, `.read`,
  `.draft`, `desk.apple-notes.find`, `.read`, `.add`.
