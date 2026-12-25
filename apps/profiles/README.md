# apps/profiles

`desk.profiles`, profiles (like Emacs's `init.el`, switched while endue runs). A `policy` app: no
code, only `contributes.profiles` (ADR 0017). Formerly `apps/modes`: "mode" means something else in
Emacs, so the app set plus settings is called a profile, here and in `init.yaml` (`profile:`).

A profile has an `id`, a `name`, the apps it turns on and off (`apps.enabled`, `apps.disabled`;
apps it names neither way keep their state) and `settings`, which layer over `init.yaml`'s while it is
in force. `init.yaml`'s `profile` applies at start; `default` when it names none.

| Profile | What it does |
| --- | --- |
| `default` | Nothing: every app as installed, every setting as `init.yaml` says |
| `focus` | Do not disturb (`desk.notify.dnd`): only errors show |
| `present` | Light and high contrast, no notifications at all |

Commands: `desk.profiles.switch` (`Mod+Shift+M`, through the palette), `.list`, `.save`, which keeps
the apps on and off now and this session's settings (not the key bindings: `keys.yaml` holds those)
as `~/.desk/profiles/<id>.yaml` (ADR 0079; `specs/init/v0/profile.schema.json`), and `.remove`, which
drops a saved one and moves its file to the Trash (never the one in force, unless an app contributes one
of its id: that one comes back, in force). The shell's profile switcher renames, deletes and restores profiles from a chip's menu. The file name is the id and a file shadows a contributed
profile of its id. Edit a file and the change applies at once; a file that does not check is ignored
with a notice naming its line. Profiles an older desk kept in the store move to files once. Profiles
never turn off `desk.profiles`, `desk.palette` or `desk.keys`, so there is always a way back. Other
apps may contribute profiles of their own. Eris proposes profiles too ("make a quiet night profile
with only notes and terminal", ADR 0073): previewed as a ghost, kept with `.save`.

The runtime side is `packages/runtime/src/policies/profiles.ts` and `profile-files.ts`.

```bash
cargo run -p desk-cli -- app validate apps/profiles
```
