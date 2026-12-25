---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# An Apple-signed release alone uses the OS keychain

## Context and Problem Statement

ADR 0730 moved a development build's secrets to `keychain.json`, because the login Keychain ties an
item to a partition and a build without a Team ID gets `cdhash:` of itself: every rebuild asks for
the person's password, even after "Always Allow". It drew the line at `debug_assertions`. A release
compiled on the person's own Mac (`just package-shell`, a bundle built to compare before and after)
has none, so it still reads the OS keychain. It is signed ad hoc, so it asks for the password at every
build. It also shares the data folder and the keychain item (`ai.endue.desktop`, `endue-id`) with the
installed endue, whose item has a `teamid:` partition, so a single run of such a build asks again. The
installed, notarized endue never asks.

## Decision Drivers

* Only the builds a person installs from a release keep the session in the OS keychain.
* No build made on this Mac asks for the keychain password, whatever its profile.
* The installed endue keeps its session, and its updates keep reading it without a prompt.
* Nothing to set up per Mac. Windows and Linux are unchanged.

## Considered Options

* Ask macOS at start whether the running program is signed with a certificate Apple issued
  (`anchor apple generic`). Only such a build gets a `teamid:` partition, which lasts across builds and
  updates.
* Mark the official build at compile time, with the release workflow's updater key or a flag of its own.
* Sign every local build with an Apple Development certificate of the team (`DESK_SIGNING_IDENTITY`).

## Decision Outcome

Chosen option: "ask macOS how the running program is signed". Its signature is what decides whether
the keychain prompts. A flag set at compile time can be copied into a local build, or left out of an
official one. A fork signed with its own Developer ID also keeps its keychain.
`desk_sys::keychain::lasting()` checks itself against the requirement once at start. On macOS it answers
yes for a program signed with a certificate Apple issued, and no for an ad-hoc, linker-signed or
self-signed program. When macOS gives another answer it counts as yes, so the release behaves as it did
before. On the other systems it always answers yes. desk-boot (`secrets.rs`) gives a release whose
answer is yes the OS keychain, and that release never reads `DESK_KEYCHAIN`. Every other build, a
development build or a release built on this Mac, keeps `keychain.json` unless `DESK_KEYCHAIN=os`.
This supersedes ADR 0730, which covered development builds only.

### Consequences

* Good, because no local build asks for the keychain password again, and the installed endue works as
  before.
* Good, because a build signed with the team's Apple Development certificate is treated like the release.
  Its access lasts, so trying the real keychain path needs no new flag.
* Bad, because a release built on this Mac keeps its tokens in a plain file kept to its owner, like a
  development build (ADR 0730).
* Bad, because such a build no longer reads the session the installed endue keeps. It starts signed out,
  and the person signs in once more there.
* Bad, because every release start makes one code-signing check, which is cheap: it checks only what
  establishes the program's identity.

## More Information

ADR 0239 (the session in the OS keychain), ADR 0730 (development builds), ADR 0401 (the identifier),
`scripts/dev-sign-macos.sh` (the self-signed development identity).
