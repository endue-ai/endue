---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A new worktree on a Mac begins with the dependencies compiled

## Context and Problem Statement

Every task has a worktree of its own (ADR 0015), and each compiles everything in its own `target/`. From
nothing the Rust tests' build takes four and a half minutes here, more beside other work. It compiles 643
crates, and 596 of them are from crates.io, the same in every worktree of the computer. Several worktrees
begin in a day, often at the same time.

How does a worktree begin without compiling what this computer has compiled already?

## Decision Drivers

* The first build of a worktree is near the speed of a later one
* A worktree never runs another one's code
* No disk is taken for the copies: a `target/` holds 10 to 30 GB, and the disk filled up with them once
* Nothing to install, and nothing to remember

## Considered Options

* A clone of the dependencies' files into a worktree that has not built yet
* One target folder for all worktrees (`CARGO_TARGET_DIR`)
* A compiler cache (sccache)

## Decision Outcome

Chosen option: "a clone of the dependencies' files", because it needs nothing but `cp` and is right by cargo's
own rules: cargo names what it makes of a crate from a registry by the crate, its features, the profile and the
compiler, not by the folder, and looks at the same record of it wherever it lies.

* Once a build of `just test-rust`, `just build-shell`, `just check` or `just check-shell` has passed,
  `scripts/warm-target.mjs give` asks cargo which files of registry crates it used and clones the new ones into
  the seed, `~/.cache/desk/target-seed/<Rust release>-2/`. For one build of the same versions it asks once a day.
* Before one of them starts in a worktree without `target/debug`, `take` clones the seed there. On APFS a clone
  takes neither time nor space until one side changes a file.
* Our own crates are never kept: a test program holds the path of the folder it was built in. Nor are the five
  registry crates that depend on one of ours in place of the published one (`russh`, `cosmic-text`, and CEF's
  `download-cef`, `cef-dll-sys` and `cef`): cargo compiles them again wherever ours is newer, which is in every
  new worktree. Only the CEF that a build script downloaded goes along, 135 MB, for the script to find.
* What no build has used for 14 days leaves the seed. Each Rust release has a seed of its own, which goes whole
  once no build has added to it for as long.
* The seed holds one copy of each crate, and takes nothing that was built on another copy (added 2026-12-25).
  Cargo's name does not tell two copies apart: a crate that includes what its build script wrote, `serde_core`
  among them, holds that file's path, and the path has the worktree in it. rustc loads what was built on such a
  crate beside that very copy alone. So `give` compares the libraries the seed has with the build's own, byte by
  byte, and leaves out every crate that depends on one that differs. A worktree that began with the seed has the
  seed's copies and gives the rest.
* It is for macOS alone, outside CI. `DESK_TARGET_SEED` names another folder, and an empty one turns it off.

One target folder for all is no option: cargo gives a crate of the workspace the same name in every worktree and
judges it by its files' times, so one worktree linked the newer code of another. sccache is one more program to
install, and it does not keep a build script's work, CEF's download among them.

### Consequences

* Good, because in a new worktree the Rust tests' first build takes 2 minutes instead of four and a half, with 47
  crates left to compile instead of 643, and the desk's a minute and a half instead of 5.
* Good, because the clones share their blocks: a worktree has 5 GB of dependencies in 2 seconds, and they take
  next to no disk of their own.
* Bad, because the seed is a folder outside the repository that stays, 5 GB once every command has kept its
  dependencies. Deleting it costs the next worktree one build from nothing.
* Bad, because the first build after a new Rust release or a changed profile finds nothing.
* Bad, because a worktree that built from nothing beside a full seed can give it little: 447 of the desk's 686
  crates where the seed began with another worktree's 231. The next worktree that began with the seed gives them.

Until 2026-12-25 `give` took every crate whose name was new to it, so the seed filled with crates of several
worktrees: 71 of its 1,370 libraries did not load, and the desk's build in a new worktree ended in "can't find
crate for `objc2_app_kit`". It ended so where the crate was newer than the other copy it stood beside; an older
one cargo compiled again. The seed has a folder of another name since, `<Rust release>-2`; the old one leaves
with its age, and a worktree that began with it needs `cargo clean`.

## More Information

`scripts/warm-target.mjs` and its tests. Measured on an M4 Max with sixteen cores while other work ran on it.
