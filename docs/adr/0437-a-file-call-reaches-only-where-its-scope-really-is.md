---
status: accepted
date: 2026-11-21
decision-makers: Team endue
---

# A file call reaches only where its scope really is, and never the desk's own files

## Context and Problem Statement

A file call passes when one of the caller's grants covers its scope and the scope covers its path,
both read as text (ADR 0029). The disk follows links the text does not show, so a link inside a
granted folder that points elsewhere let a call read and write outside the grant. The desk's own
state lives in the person's home folder (the grants, the secrets, the stores, the market folder,
init.yaml), so an app holding the home folder held those too. And opening a file that lies directly
in the home folder lent its opener the whole home folder (ADR 0131). Where may a file call reach?

## Decision Drivers

* A grant names a folder on the disk, not a spelling of one
* The links a Mac has above a person's folders (`/tmp`, `/var`, a synced Documents) keep working
* The desk's own files are the desk's, whatever folder an app or an agent holds
* Opening a file lends its opener the file's folder, never everything under home or a root

## Considered Options

* Refuse every link a path goes through
* Compare where the path really is with where the scope's folder really is

## Decision Outcome

Chosen option: "compare where the path really is with where the scope's folder really is", because a
link above the folder moves both alike and changes nothing, while a link inside it that leaves is
exactly what a grant never covered.

* After the grant check, every `fs.*` call, a file URL, a watch and a history read or restore
  resolve their path on the disk (`fs_reach::real`): a path whose real place is outside the real
  folder of every scope pattern that covers it is refused.
* The data folder and `~/.desk` (`Core::with_private_dirs`, set at boot) are refused to every caller
  but the runtime (`desk`) and the CLI (`cli`), as written or as the disk resolves them.
* Opening a file directly in the home folder or a root grants its opener that file alone.
* Another app's opener rule names that app itself, never another.
* A call on a whole folder (a copy or a move of a folder, its trash, a watch of its sub-folders)
  needs a scope over all it holds (`dir/**`), not only the folder's path.
* A path holding a NUL never normalizes; on Windows neither does one holding a backslash or a drive
  after its root.

### Consequences

* Good, because a link planted in a granted folder reaches nothing the grant did not name
* Good, because no app or agent reads or rewrites the desk's grants, secrets or init.yaml
* Bad, because a person's own link from a granted folder to another folder needs that folder granted
* Bad, because each file call asks the disk where its path is

## More Information

Narrows ADR 0131. `crates/desk-core/src/fs_reach.rs`, `handler.rs` (`authorize`),
`crates/desk-boot/src/boot.rs`, `packages/runtime/src/policies/files-open.ts`,
`packages/runtime/src/policy.ts`.
