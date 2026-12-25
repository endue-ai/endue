---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# The desk turns macOS file quarantine off, so the programs it starts are not stopped by Gatekeeper

## Context and Problem Statement

The CEF desk's Info.plist and its five helpers' carried `LSFileQuarantineEnabled`, as Chromium's and
CEF's sample apps do (ADR 0145; `cef`'s own bundler writes it into development bundles too). With it,
macOS puts quarantine on the desk's process, and every program the desk starts inherits it: a local
agent's run (Claude Code, Codex, ADR 0580), a terminal's shell, an MCP server. Every file any of them
writes carries `com.apple.quarantine`. A program that writes code and then loads or runs it meets
Gatekeeper. Claude Code's native build is a single-file Bun executable: it unpacks its embedded native
libraries into `$TMPDIR` as `.<16 hex digits>-00000000.dylib` (or `.node`) and `dlopen`s them. Marked
and not notarized on their own, they stop at "'.1bfbffbffffbffeb-00000000.dylib' Not Opened: Apple
could not verify it is free of malware", the load fails, and the agent's work with it. Each run
unpacks under a new name, so allowing it once never helps. A tool an agent builds and runs, or a
package's native module, meets the same. Programs that Chrome's native messaging starts and the git
that Sourcetree runs show the same thing.

Chromium sets the key so that the files a page downloads are quarantined; on macOS its quarantine
service only adds where a file came from and leaves the mark to the key. The desk's pages download
nothing: no browser of the desk's has a download handler (ADR 0216). The updater already lifts the
mark from an update it unpacked (ADR 0147).

## Decision Drivers

* An agent or a terminal in the desk works as it does in Terminal: what it writes, it can load and run
* No file a page of the desk saves escapes Gatekeeper
* No private macOS interface, and no change to how a run is started and found again (ADR 0580)

## Considered Options

* Leave the key out of the app's and the helpers' Info.plist, in packages and development bundles
* Keep it and take the mark off what the programs write (watching `$TMPDIR`, `xattr -d` after the fact)
* Keep it and start every program outside the desk's processes (a launchd job or an XPC service)
* Keep it and clear the inherited quarantine in each child before it runs (libquarantine's `qtn_proc_*`)

## Decision Outcome

Chosen option: "Leave the key out", because the one thing it is for, a page's downloads, does not
happen in the desk, and it is the only option that frees every program the desk starts at once. Taking
the mark off afterwards races a program that writes a library and loads it in the same breath, and
cannot know every path. Starting programs through launchd would rebuild every place the desk starts
one. `qtn_proc_*` is private and undocumented.

### Consequences

* Good, because a local agent's run, a terminal's shell and an MCP server write files without the mark,
  so Claude Code loads its own libraries and what an agent builds runs.
* Good, because the updater's lift stays: an update unpacked by a desk from before this decision still
  loses the mark.
* Bad, because a feature that saves a file from the internet for the person (a page's download, a mail
  attachment) must mark it itself with `NSURLQuarantinePropertiesKey`: macOS no longer does it for the
  desk, and Chromium's quarantine service relies on the key.
* Bad, because files already written with the mark keep it; the person clears a folder with
  `xattr -dr com.apple.quarantine <folder>`.

## More Information

`desktop/desk/shell/packager/macos/Info.plist`, `macos/helper.plist`; `desk-shell-bundle` writes
no such key for the development app and its helpers. Tests: `scripts/cef-package/macos-plists.test.mjs` and
`desk-shell-bundle`'s own. ADR 0145 (the bundle), ADR 0147 (the update's lift), ADR 0216 (no
downloads), ADR 0580 (a run's program).
