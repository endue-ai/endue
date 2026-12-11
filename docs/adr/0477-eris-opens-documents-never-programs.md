---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris opens a document in its app, and never a program that way

Amends ADR 0047 ("a path is never opened") for documents opened through computer use.

## Context and Problem Statement

`shell.open` opens http, https and mailto links and reveals a path, and never opens one, because
a file's default app can be the system running it: a `.command` opens in Terminal and runs, an
`.app` starts, a `.dmg` mounts, a `.pkg` installs (ADR 0047). `endue.computer.open` started an
app with no document, and `desk.files.open` opens a file inside endue only. "Open this spreadsheet
in its usual app" and "open the report in the editor I named" had no path short of Eris clicking
through Finder. Eris's desktop epic (#1094, ED-09, #1103) asks for one. How can a document reach
another app when a program must not, and what does the person see first?

## Decision Drivers

* Nothing that runs code starts this way, whichever app is named
* The person sees the file and the app that will open it, the default app included, before it opens
* Opening reads a file: only a caller that may read it can ask
* The same allowances as every computer act (ADR 0123, ADR 0375)

## Considered Options

* Widen `shell.open` to open paths, with a list of allowed types
* Leave it to Eris: Finder, a double-click, the Open dialog
* A computer act, `computer.files.open`, that opens a checked document in a named or default app

## Decision Outcome

Chosen: `computer.files.open`, offered to Eris through `endue.computer.open` with `file`.

* **Only a document.** desk-computer's `check_document` refuses, before anyone is asked: a
  relative path, a missing file, a symbolic link, a folder (an app bundle is one), any file with an
  execute bit, and by extension apps, scripts (shell, AppleScript, Automator, batch, PowerShell,
  WSH, `.desktop`), shortcuts and links (`.lnk`, `.url`, `.webloc`), disk images and installer
  packages. The answer is `permission_denied` with the kind in words. `Control` checks again just
  before the system is asked, so a file swapped while the card was up is still refused.
* **A read of the file.** Whoever acts must be able to read it: the agent behind the invocation
  (its own grants, an attachment's turn read too; otherwise the person is asked for that one file
  for the session, as shell.open asks), or the calling app, which must hold `fs:read` for it.
* **The app first.** The core asks the platform which app opens the file (macOS Launch Services:
  the bundle named, or `URLForApplicationToOpenURL`) before the card, so the card reads "open
  <path> in Numbers" and its target is that app. The act is a computer act of that app under its
  allowance; the app is launched or brought forward, and the answer names it.
* **Why this is safe where shell.open of a path is not.** shell.open hands any path to the OS's
  opener, which decides by type and may run it. Here the type, the execute bit and the kind of
  file are checked first, the app is named before the person answers, and the open goes to that
  app (`openURLs:withApplicationAtURL:`), not to whatever the system would pick.

### Consequences

* Good, because "open the budget in Numbers" is one call and one card that says exactly what will
  happen.
* Good, because a script cannot be run by naming Terminal as the app, nor an installer by its
  default.
* Bad, because a script the person wants to read in an editor is refused too; they open the editor
  and the file from it.
* Bad, because the extension list is a list: a type that runs code and is missing from it is only
  stopped by the execute bit. Additions are a one-line change.
* Bad, because Linux and Windows answer `unsupported` until their drivers learn `opener` and `open`.

## More Information

Issue #1103. `crates/desk-computer/src/open.rs`, `crates/desk-core/src/computer/open.rs`,
`specs/bridge/v0/README.md` (computer.files.open). ADR 0047 still holds for `shell.open`.
