---
status: accepted
date: 2026-12-05
decision-makers: Team endue
---

# What Eris learns is kept as versions two computers can merge

## Context and Problem Statement

Hands-free use (ADR 0442) gets better only if Eris keeps what she learns: a word the recogniser
keeps mishearing, a phrase the person named, the path that works for a verb in an app, a default the
person keeps choosing. The person asked that this live on the computer now and be able to sync
online later (#970). Memory today is `facts.yaml` and monthly episode files (ADR 0095). What shape
lets two computers merge later without a rewrite, and without building sync now?

## Decision Drivers

* Local files first; nothing leaves the computer in this change
* A later sync is a transport, not a migration
* Two computers that changed the same thing must end up reading the same state
* Forgetting must hold: a forgotten thing never comes back from another computer
* Some things mean nothing elsewhere (a path by element index) or are private to a device (timings)

## Considered Options

* One `lessons.yaml`, edited in place like `facts.yaml`
* A database file
* Append-only version logs, one file per device, with a rule for which version stands

## Decision Outcome

Chosen option: "append-only version logs per device", because merging is then taking both
computers' files, and no two computers ever write the same file.

* **Lessons** (`specs/memory/v0` `MemoryLesson`). A change appends a full version to
  `lessons/<device>.jsonl`. Every version carries a device-independent id, the device that wrote it,
  `at`, `updated`, a logical `clock` (one more than the highest this device has seen), a `scope`
  (`portable` or `device`) and `trust`. For an id the highest clock stands, then the latest
  `updated`, then the greater device id.
* **Forgetting** appends a version with `gone` and without the learned words. Forgetting a fact or
  an episode also appends a `MemoryTombstone` to `gone/<device>.jsonl`.
* **Trust.** A lesson starts at 50, gains 10 when learned or used again and loses 25 when it fails
  or is corrected; at 0 it is no longer used. These are starting values, not measured ones.
* **Scores** (`MemoryScore`) are how each kind of path did for a verb in an app. They stay in
  `local/`, which never syncs, with the device id. The ranking reads the newest 50 tries.
* **One interface.** The desk reaches lessons through the `Lessons` trait; `LocalLessons` is the
  only implementation.

### Consequences

* Good, because a file sync or a service can carry the folder as it is, minus `local/`.
* Good, because existing memory folders read unchanged; the new files appear on first use.
* Bad, because logs grow until `compact` rewrites a device's own file.
* Bad, because `facts.yaml` is still one file edited in place: a sync must merge it per id, using
  the ids, `updated` and the tombstones written from now on. Facts forgotten before this change
  left no tombstone.
* Bad, because last-writer-wins drops one side of a true conflict.

## More Information

Issue #970. Not here: any network sync, encryption, the endue ID account link, the loop that
proposes lessons (#971), UI. `crates/desk-memory/src/learned.rs`, `tests/learned.rs`.
