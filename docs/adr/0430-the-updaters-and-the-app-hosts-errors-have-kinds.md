---
status: accepted
date: 2026-12-01
decision-makers: Team endue
---

Part of the Rust hardening (#911, #916). Keeps ADR 0019, 0034, 0054, 0147 and 0163.

# The updater's and the app host's errors have kinds

## Context and Problem Statement

42 functions of desk-update and 25 of desk-app-host answered `Result<_, String>`, and so did the
traits they call: `Transport`, `Installer` and `IndexSink`. The text is a sentence for a person. A
caller could show it or drop it. To tell a network that is down from a signature that does not
check, it would have had to read the sentence, and then no one could change its words.

The app host's own two hosts already answered `AppError`, an enum. Its test harness and its
`IndexSink` did not.

## Decision Drivers

* Code can tell failures apart without their sentence
* The person reads the sentences they read before
* The bridge answers the codes it answered before
* No new dependency, as the workspace's other error types are written by hand

## Considered Options

* An enum of kinds, each with its sentence
* An enum of kinds, each with what its sentence is made from
* One struct with a kind and a sentence

## Decision Outcome

Chosen option: "an enum of kinds, each with its sentence". A sentence is made where its failure is
found, from what is known there: a path, a version, what the OS said. One kind has many sentences,
so an enum with the parts would have about as many variants as there are sentences. The struct would
do the same as the enum, and a match on a kind would need one more step.

**desk-update answers `UpdateError`.** `Display` writes the sentence and nothing else. `about` puts
what the failure is about before the sentence ("the channel index: …") and keeps the kind.

| Kind | What it is for |
| --- | --- |
| `Network` | The release origin is not reached, or does not answer as it should: another status, or more than a document or an artifact may take. |
| `Manifest` | An index, a release manifest or GitHub's list does not read, or is not the one it should be: another channel's, another version's, or an index older than one already seen. |
| `Signature` | A signature does not check or does not read, or the updater's key does not read. |
| `Digest` | An artifact's length or sha256 is not the one in its manifest. |
| `Version` | An artifact is signed for another version or for none, a release needs a newer desk or has nothing for this one, or this desk's own version does not read. |
| `Package` | An artifact is no package that can take this desk's place, or this desk is not where one can. |
| `Disk` | A file or a folder cannot be read or written. |
| `Refused` | The OS or the person refused: a place this desk may not write, an administrator's prompt that was cancelled, an administrator's step or an installer that failed, or an update that macOS keeps quarantined. |
| `Restart` | The desk could not restart into the build. This desk's own restart never answers it, as it only asks the desk to quit. |
| `Nothing` | There is nothing to download or to install. |

**`Status` has the kind too.** A check, a download or an install that runs by itself tells its
failure only in the status. `Status::failure` is the `UpdateError`, and `reason` is still its
sentence. One function sets both, and the next step clears both. The bridge has no field for a kind,
so it gets the sentence as before, and no spec changes.

A check or a download that fails while a build is staged sets neither, as before. The status goes
back to that build.

`Installer::last_attempt` still answers text: what the note says that the Windows installer's script
left. The updater makes it `Refused`.

**desk-app-host answers two types.** `AppError` is as it was. A grant that is missing is not a kind
of its own there: it is the code `permission-denied` in the `Error` of `Guest` or `Host`.
`HarnessError` is the harness's, as most of its failures are about a test and not about an app:

| Kind | What it is for |
| --- | --- |
| `Read` | The `tests` folder or a test's file cannot be read. |
| `Case` | A file is no test case, or has a step for another kind of app. |
| `Manifest` | app.json cannot be read, or is of an app the harness does not run. |
| `Answer` | An answer in the script does not fit its method. |
| `App` | The app does not install, or a step fails. It has the `AppError` and which step it was. |
| `Instance` | A step leaves a connector's instance in error. |
| `Missing` | An expected call or item did not come. |

**`IndexSink` answers the WIT's `Error`**, a code and a message, as `Host` does. desk-core's sink
takes the code from the index's error, or from the bridge's where there is no index. The connector
host does not use that code yet. A sync it fails still has the same sentence in its instance's
status, and a removal it fails is still `AppError::Host` with `internal`.

**The bridge's codes.** `update.download` and `update.apply` answer `invalid_params`, as before,
whatever the kind is. Only `Nothing` gets there. Any other failure of theirs is in the status. The
code does not depend on the sentence.

### Consequences

* Good, because a caller can tell failures apart, and the sentences can be changed without breaking
  it.
* Good, because a kind cannot be without its sentence.
* Bad, because a kind holds only text. A caller that needs the status an origin answered, or the
  path that could not be written, would need a kind that has it.
* Bad, because `Refused` is for a person's no and for a step or an installer that failed. A caller
  that needs to tell those apart needs two kinds.
* Bad, because a full disk is `Package` when it stops an archive from unpacking. What the archive
  reader says is not looked at.
* Bad, because `Status` has the sentence twice. A caller outside the crate can make a `Status` in
  which the two differ, as its fields are public.
* Neutral, because only one place reads a kind of these two types yet, in the updater itself: where
  an AppImage may not be replaced, `Refused` gets the advice on how to do it by hand.

### Confirmation

* `crates/desk-update/tests/kinds.rs` and `crates/desk-app-host/tests/kinds.rs` have at least one
  failure of every kind, with its sentence or a part of it. They include what the two crates' other
  tests provoke. Where the status has the failure, they also check that `reason` is its sentence.
  They do not build without the change.
* The other tests of the two crates, and of desk-core, desk-cli and the shell, pass. Some of them
  now make the error text before they look at it, and their stand-ins answer the new types. What
  they expect is word for word what it was.
* `scripts/shipped-lints.test.mjs` finds no `Result<_, String>` in either crate's sources, public or
  not. Before the change it found 43 in desk-update and 27 in desk-app-host. It counts types of
  closures and aliases too, so these are more than the functions above.
* **Each kind matters to a test.** Each place in the sources that names a kind was given another
  one, one place at a time. Then the `kinds` tests were run, and where they still passed for
  desk-update, also the unit tests of its `install` module's own file and of `quarantine.rs`. A
  first run had only the `kinds` tests as they were then, and 18 of desk-update's 55 places and 2 of
  the harness's 14 made no difference. With more tests it is 2 and the same 2. A helper that several
  places use is one place here. `HarnessError::App`, which is written in another way, is none. The
  four that are left:
  * Three have a kind that nothing can see, as the code that calls them always makes another from
    the sentence: `info` in `install/app.rs`, and two in `harness/answers.rs`.
  * The fourth is the `Disk` of an unpacked update whose folder cannot be read. No test provokes it.

### What is not known

* The sentences of the failures that no test provokes were compared by reading the change.
* The code for Windows and Linux was read. Some of it, such as the checks of each package, also runs
  in the tests on macOS.

### Accepted (2026-12-23)

Checked against `main` 64c98210: the decision is in the code. `crates/desk-update/tests/kinds.rs` and
`crates/desk-app-host/tests/kinds.rs` check the error kinds.

## Pros and Cons of the Options

### An enum of kinds, each with what its sentence is made from

* Good, because a caller could get at the parts.
* Bad, because it would have about as many variants as sentences, and nothing uses the parts now.

### One struct with a kind and a sentence

* Good, because the sentence is there in the same way for each kind.
* Bad, because a kind that needs something else, as `App` does, would need a field that the others
  leave empty.
