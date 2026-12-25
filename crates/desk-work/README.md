# desk-work

Work in one folder, without the desk (ADR 0892): what Eris's `desk.work.*` commands do to files, as
plain functions on paths and text. `desk-core` holds the person's permission, the questions and the
turns; this crate never asks and never leaves the folder it was opened on.

## What it does

- `Folder`: a folder to work in; `place` resolves a path with its links and refuses one outside.
- `lines`, `list`: a part of a file with its line numbers, a folder's names, each within a `Room`.
- `search`, `find`: inside files by regular expression, and by name pattern; `.gitignore` is kept to,
  files that hold secrets are left out.
- `edit`, `patch`: text replaced where it stands exactly, or nearly (white space, quotes), and
  patches over several files in the `*** Begin Patch` format.
- `command`: what a shell line does as far as its words tell (`Line`: its programs and what of it
  cannot be taken back), and the person's `allow`, `ask` and `deny` rules for lines.
- `Kept`: a long text kept whole in a file as it comes, and shown in parts, from both ends or by the
  lines a pattern matches;
  `printed` makes such a text of what a program prints.
- `Sight`: what of a folder's files a program added, changed or deleted, from before to after.
- `guides`: the folder's `AGENTS.md` or `CLAUDE.md`, from the repository's root down.
- `secret`: which files hold secrets, by name, shared with the confinement of programs.
- `Text`: a file as text and back, in the coding and line ends it had.

## Test

```bash
cargo test -p desk-work
```

The tests are beside the source and need no desk, no network and no model.

Ideas come from Codex (`apply_patch`, Apache-2.0), OpenCode (MIT) and Hermes (MIT); the code is the
desk's own.
