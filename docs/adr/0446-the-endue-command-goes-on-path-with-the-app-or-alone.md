---
status: accepted
date: 2026-12-06
decision-makers: Team endue
---

# The endue command goes on PATH with the app, or alone

## Context and Problem Statement

Every desktop package carries the endue CLI in its own `cli` folder (ADR 0333), but a terminal only
finds `endue` after the person runs the packaged `cli/activate` and puts `~/.local/bin` on PATH by hand.
macOS adds neither folder to PATH. Some people want the command without the app: a server, a CI
machine or a terminal-only setup.

## Decision Drivers

* An installed app leaves `endue` working in a new terminal, without manual steps.
* No name another program owns is replaced, and an earlier endue CLI hands over cleanly.
* No administrator rights, and every change to the person's files is named in what it prints.

## Considered Options

* Link into `/usr/local/bin`, or add an `/etc/paths.d` entry, with an administrator prompt.
* Leave PATH to the person, as before.
* Link into `~/.local/bin` and name it once in the shell's startup file when PATH lacks it.

## Decision Outcome

The third option, in one place: the packaged activator. `cli/activate --profile` links endue and desk
into `~/.local/bin` and, when PATH lacks that folder, appends one guarded line to the startup file of
`$SHELL` (`.zshenv`, `.bash_profile` on macOS or `.bashrc`, fish's `conf.d/endue.fish`, else `.profile`).
`activate.ps1 -Persist` adds the folder to the person's PATH on Windows. A link into another endue CLI
folder, or a broken link, is replaced; any other file or command stays, and activation says to run the
packaged executable directly.

* **App and CLI.** The disk image's `Install endue.command` activates the installed app's CLI after
  installing the app. `--no-cli` installs the app alone. Any other install runs **Install the endue
  command in PATH** (`desk.cli.install`) from the palette; only the person can run it.
* **CLI only.** On macOS, `Install endue.command --cli-only` copies the image's signed CLI to
  `~/.local/share/endue/cli`. On Linux, `install-cli.sh`, attached to each release from this one, downloads
  the CLI archive, checks its SHA-256 and installs it in the same folder.

### Consequences

A new terminal runs `endue` after either path, and the most recent install owns the links. A
startup-file line remains when the app is removed; it only adds a folder to PATH. A standalone macOS
archive is not published yet: the objc2 crates that macOS builds link ship no license text, so the
CLI-only path on macOS needs the disk image. `curl | sh` trusts the GitHub release over HTTPS; the
signed archive and `gh attestation verify` remain for people who verify by hand.

## More Information

ADR 0333 (one release for the app and the CLI), `desktop/desk/shell/packager/cli/`,
`desktop/desk/shell/packager/macos/install.m`, `docs/releasing.md`.
