---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# A confined program changes nothing another program runs later

Amends [ADR 0505](0505-programs-run-confined-by-the-os-sandbox.md) (programs run confined by the OS
sandbox) and [ADR 0590](0590-terminal-runs-local-agents-and-native-apps-run-confined.md) (local agents'
runs are confined), and the desk's own folders of
[ADR 0437](0437-a-file-call-reaches-only-where-its-scope-really-is.md).

## Context and Problem Statement

A review of the boundaries added since the 2026-11-21 hardening found three ways out of a confined
run on macOS, and one through the bridge:

* The profile denied only the default data folder, the local agents' data and the socket. `~/.desk`,
  whose `init.yaml` holds the agents' allowlists and MCP servers, and a data folder kept elsewhere,
  were open to a program whose holder may write the home folder, though `fs.*` refuses them to it.
* Claude Code and Codex write their own settings folders in a confined run. Their settings, hooks
  and extensions there run the next time the person starts the program, outside any confinement.
* The sandbox checks paths. A program that may write the folder above a denied one renames it,
  reaches what it holds under the new name, and renames it back; the same undoes a kept file.
* Through the bridge, a caller that may write the home folder moves, copies or trashes a folder that
  holds the desk's own (`~/Library/Application Support`): `reach` checks the path, not what it holds.

## Decision Drivers

* A confined program reaches no less than the bridge would refuse its holder
* Nothing a confined run leaves behind runs later with more than it had
* The programs keep working: their sign-in, sessions and caches stay writable
* One rule in the profile, kept last, so no grant lifts it

## Considered Options

* Deny every folder the bridge keeps (`private_dirs`), keep listed paths read-only, and never move a
  folder above a denied or kept path; refuse whole-folder calls on a folder that holds the desk's own
* Make each program's whole settings folder read-only but for a list of what it writes
* Give confined runs a settings folder of their own, copied in

## Decision Outcome

Chosen option: the first, because it closes each way with one rule and leaves the programs' own
state where they keep it.

* `desk_folders()` denies every folder of `private_dirs` too, wherever the boot put them.
* `Policy::keep` lists paths read and never written, after every write grant: for Claude Code
  `settings.json`, `settings.local.json`, `hooks`, the folder of its installed extensions, `commands`,
  `agents`, `skills`, `output-styles` and `CLAUDE.md` in its settings folder; for Codex `config.toml`, `AGENTS.md`,
  `AGENTS.override.md`, `hooks.json`, `rules`, `prompts` and `skills`. When two policies meet, what
  either keeps or denies both do.
* Every folder above a denied or kept path, up to the root, gets `deny file-write-unlink` on itself:
  it is not renamed or removed, while what is in it is written as before (measured on macOS 26; a
  hard link to a kept file is already refused).
* `fs.rename`, `fs.copy` and `fs.trash` of a folder that holds one of the desk's own folders are
  refused to every caller but the runtime and the CLI.

### Consequences

* Good, because a confined run's holder reaches through the sandbox no more than through the bridge,
  and a confined agent program cannot leave a hook or an extension for its next unconfined run.
* Good, because the work runs of ADR 0892 and every other confined program get the folders-above
  rule for the keychains and the desk's folders.
* Bad, because a program that changes its own settings in a confined run is refused (on the
  permission log); allowing it in the grants window does not lift `keep`.
* Bad, because only the listed files are kept: what else in the folder a setting names is not.

## More Information

`crates/desk-confine/src/profile.rs`, `crates/desk-core/src/confine/holder.rs`,
`crates/desk-core/src/local_agents/needs.rs`, `crates/desk-core/src/fs_reach.rs`;
`docs/security/threat-model.md` (Confined programs).
