---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Computer use starts only installed apps and opens only documents

## Context and Problem Statement

`computer.apps.launch` starts an app and `computer.files.open` opens a document in one. Either way
the app runs as the person, with everything the person may do: it is not confined to the grants of
the agent that asked, as the programs of ADR 0505 and ADR 0690 are. ADR 0477 limited what may be
opened to documents. A launch had no such limit: a path could name any `.app` bundle, a Linux
desktop id was looked up in every folder of `$XDG_DATA_DIRS`, and a Windows name could be a command
shell. The epic's second audit (#1094, ED-42, #1336) asks that no process an agent starts run with
more than its grants. Which apps may computer use start, and why is it acceptable that they run as
the person?

## Decision Drivers

* An app computer use starts is one the person installed, not one an agent put in place
* A document is shown by its app, never run by it
* The checks that do not need the system are pure, so Linux and Windows rules are tested on any OS
* Launching and opening the apps a person uses every day keeps working

## Considered Options

* Confine every app computer use starts to the agent's grants
* Start apps as the person, and limit which apps and which openers there can be
* Leave launch as it is, with the person's approval card as the only limit

## Decision Outcome

Chosen option: "start apps as the person, and limit which", because an app the person installed is
one they chose to run with their rights, while an app confined to an agent's grants would not work:
apps read the person's settings, documents and keychain, and the OS starts them through Launch
Services, the shell or the session's launcher, outside any confinement the desk can apply. The card
alone does not say where an app came from.

* **Where an app comes from** (`apps.rs`, `macos/apps.rs`). On macOS a path names a bundle in the
  application folders: `/Applications` and its subfolders, `/System/Applications`,
  `/System/Library/CoreServices`, the system cryptex that Safari resolves to, and the person's own
  `~/Applications` and its subfolders, where per-user installs and web-app shortcuts live. The path
  is checked as given (no `.` or `..` part) and again after its links are followed, and a bundle id
  is checked the same way once Launch Services resolves it; the app a document opens in is checked
  likewise. An app in a download, another folder of the home or a mounted disk is refused.
* **Linux** (`apps::linux_entry_dirs`, `linux/desktop.rs`). Desktop entries are read from the
  person's data folder and from shared folders under `/usr`, `/var/lib/flatpak` and
  `/var/lib/snapd`; a folder `$XDG_DATA_DIRS` adds elsewhere is left out. Entries that run in a
  terminal stay refused.
* **Windows** (`apps::SHELLS`, `windows/launch.rs`). A launch never names a command shell, script
  host or interpreter (`cmd`, PowerShell, `wscript`, `mshta`, `rundll32`, `msiexec`, Python, …).
  A terminal app such as Windows Terminal may be started, as Terminal may on macOS: it shows a shell
  the person drives, and the agent's typing into it is approved act by act.
* **What an agent may write** (`desk-core` `core_computer.rs`). A launch is refused when the caller,
  or the agent whose invocation it serves, holds `fs:write` reaching the bundle named or the folders
  this system starts apps from. Those include the person's own folders (`~/Applications` on macOS,
  `~/.local/share/applications` on Linux), which the person can write: this check, not the folder
  list, keeps an agent's own bundle out of them. An agent with `fs:write` over `~/Applications` or
  the whole home folder starts no app.
* **What opens a document** (`open.rs`). More types are refused as programs: interpreted scripts
  (`py`, `rb`, `pl`, `php`, `lua`, `mjs`, …), Windows shell files (`scf`, `inf`, `appref-ms`,
  `settingcontent-ms`, …), installers (`msp`, `mobileconfig`, `apk`, `xpi`, `vsix`, `flatpak`, …)
  and libraries and loadable modules (`dll`, `so`, `dylib`, …). And a document never opens in an app whose
  role is running what it opens: terminals, Script Editor, Automator, Shortcuts, the installers,
  Python Launcher, the Windows shells and script hosts. Both checks run before the card and again
  just before the system is asked.

### Consequences

* Good, because an app computer use starts is one the person installed, and a document cannot be
  turned into a program by the app chosen to open it.
* Good, because the Linux folder filter, the Windows shell list and the opener check are pure and
  tested on every OS.
* Bad, because an app the person runs from a disk image or a download cannot be started by
  computer use; the person starts it, or installs it.
* Bad, because an agent holding `fs:write` over the home folder can start no app at all; it is
  given a narrower write grant to launch apps.
* Bad, because the lists of script types and runners are names, not roles the system reports; an
  app not on them is judged by its document types alone. They grow as such apps are found.
* Neutral: a Windows launch still finds its program by name through App Paths and `PATH`; the
  shell list keeps shells and script hosts out of it whichever folder they are found in.

## More Information

Builds on [ADR 0477](0477-eris-opens-documents-never-programs.md) (documents, never programs) and
[ADR 0690](0690-a-confined-program-gets-only-what-it-needs-to-run.md) (what a confined program gets),
and on [ADR 0662](0662-eris-hides-an-app-empties-the-trash-and-ejects-a-disk.md) for the app acts.
Issue #1336. Tests: `crates/desk-computer/tests/limits.rs`, `crates/desk-core/tests/computer/launch.rs`.
