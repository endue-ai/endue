# endue init v0

`init.yaml` is a person's own setup, read at every start the way Emacs reads `init.el`.
`init.schema.json` describes the data the file holds once its YAML is parsed; `init.template.yaml` is
the file endue writes when there is none. Decision: ADR 0016. The desk folder `~/.desk` holds the
person's other files too, each with its schema here: saved profiles (`profile.schema.json`) and key
bindings (`keys.schema.json`). What the person wrote is YAML in the desk folder; what the desk learned
is JSON in the app's data folder (ADR 0079).

## The file

- Lives at `~/.desk/init.yaml`, or wherever `DESK_INIT` points. It belongs to the person: endue writes
  it only from the template (when it is missing) and when sync pulls a newer copy.
- YAML, one document, a mapping. Booleans are `true` and `false` only (YAML 1.2), never `yes` or `on`.
  Comments are kept, because sync moves the file as text. An empty file, or one with only comments, is
  `{}`: every key takes its default.
- A file that does not parse or does not match the schema is never overwritten. endue starts with the
  defaults (or keeps the last setup that matched) and reports where the problem is.

| Key | Type | Default | Meaning |
| --- | --- | --- | --- |
| `version` | `0` | `0` | Format version; a newer one is refused with "update endue" |
| `profile` | profile name | `default` | The profile to start in (desk.profiles; ADR 0017) |
| `apps.disabled` | app ids | `[]` | Apps that start disabled, built-ins included; turning one on while endue runs lasts until the next start |
| `settings` | key → any value | `{}` | Settings for the core and apps; keys are lowercase and dotted by owner (`eris.voice`) |
| `agents.<id>.allow` | permissions | none | What the brain's agent `<id>` may be granted; outside a non-empty list it is refused, inside it the person is asked (ADR 0072). Read again at every agent call |
| `mcp.servers.<name>` | `command`, `args`, `env` | none | MCP servers whose tools agents may call, as the commands `mcp.<name>.<tool>` (ADR 0098). Each starts over stdio as the caller `mcp:<name>` once the person grants it `proc:spawn` for `command`; `env` names variables to pass from the desk's environment, never values. Read at start |
| `sync.enabled` | boolean | `false` | Keep this file the same on every desk, through endue |

Unknown keys are refused, so a typo surfaces instead of being ignored. New keys arrive with a new
`version`; free-form values belong under `settings`.

A value under `settings` is checked against the setting its owner declares (`contributes.settings`:
kind, choices, minimum, maximum, pattern), not against this schema, so a wrong value never keeps the
file from loading: that one value falls back to its default, and endue names its file and line
(`settings.invalid`, ADR 0080). A name the setting lists in `renamed` is read as the setting until the
file uses the new one. `vectors/valid/bad-values.json` is such a file.

Eris's brains (`desk.brain.*`, ADR 0094, ADR 0712) are the core's own and read on every turn: `use`
and `work` name a brain or `connection:<id>`, `fallback` lists them in the order to try, `local-only`
keeps every turn on this computer, and `connections` maps an id to `{ kind, name, url, model, window,
images, key }`, where `key` names the key's entry in the OS keychain (`brain/<key>`), never the key. A
value that names nothing is skipped and the default answers; the desk says so once.

## Profiles and key bindings

| File | Schema | Written by | Holds |
| --- | --- | --- | --- |
| `~/.desk/profiles/<id>.yaml` | `ProfileFile` | `desk.profiles.save` | `name`, `description`, `apps.enabled` / `.disabled`, `settings` |
| `~/.desk/keys.yaml` | `KeysFile` | `desk.keys`, when the person rebinds a key | `bindings`: `key`, `mac`, `command`, `args` |

- A profile's file name is its id (`^[a-z0-9][a-z0-9._-]{0,63}$`), so the file holds none; `name`
  defaults to the id. A file of a contributed profile's id shadows that profile; removing the file
  brings the contributed one back.
- `keys.yaml`'s bindings are the person's layer of the keymap, over every app's: a later binding of
  the same key wins and `command: ""` takes a key away.
- Both are read at start and again whenever they change on disk, so a hand edit applies at once. Like
  init.yaml, a file that does not parse or does not match its schema is ignored, never overwritten,
  and endue names the file and the line of the problem. Both carry an optional `version` (0).

## apps.lock

`~/.desk/apps.lock` (`AppsLock`, `lock.schema.json`) is the app set, written by the core alone on
every install, removal, version change and turn on or off, and only when its text changes. It is YAML:
a comment header, `version: 0` and `apps:`, one flow mapping per app sorted by id, so each app
is one line in a diff:

```yaml
version: 0
apps:
  - { id: desk.keys, version: 0.1.0, source: builtin, sha256: 9f2c…a1b2, enabled: true }
```

- `source` is `builtin`, `folder:<path>` (`~` for the home folder, so a lock reads the same on another
  computer) or `url:<https URL>` (market installs, later). An app that does not validate has no
  version to pin and is left out.
- `sha256` is the folder digest: every regular file under the app folder whose path has no part
  starting with `.`, in byte order of its path relative to the folder (forward slashes), each fed as
  path, NUL, decimal length, NUL, bytes; lowercase hex.
- `enabled` is the app's persisted flag; init.yaml's start-only holds do not change it.
- `desk app list --lock` prints the file; `desk app sync` turns apps on and off as it says,
  leaves the ones it does not name alone and reports the ones it names that are not installed. A lock
  with a `version` newer than 0 is refused.

## Sync

The unit of sync is the whole file, as text. Each desk keeps a base: the revision and digest of the last
text both sides agreed on. endue keeps one copy per person, with a revision that goes up on every
accepted push; a push names the revision it started from and is refused (stale) if endue moved on.

| The file since the base | endue's copy since the base | Result |
| --- | --- | --- |
| same text as endue | any | up to date; the base moves to endue's revision |
| unchanged | changed | pull: the file becomes endue's copy and is in force at once |
| changed | unchanged, or no copy yet | push: endue takes the file |
| changed | changed | conflict: nothing is overwritten; endue's copy is saved as `init.remote.yaml` |

A desk that never synced and whose file holds only defaults (apart from `sync`) pulls instead of
conflicting. A conflict is settled by keeping the local file (it is pushed over endue's copy) or
endue's copy (it replaces the file); the saved copy is removed once settled. A file that does not
match the schema is neither pushed nor pulled. Offline changes nothing. The wire API comes with endue's
sync service (spec first, in `specs/`); until then endue syncs with a local stand-in.

`vectors/` holds valid and invalid documents for the contract tests in Rust and TypeScript.
