---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Fourteen official apps leave the installer, with 0.8.1 as the stepping stone

Applies [ADR 0860](0860-official-apps-ship-as-release-signed-digest-named-bundles.md) (official apps
ship as release bundles; `installer` and `carryFrom` in `scripts/release-apps.json`) and
[ADR 0864](0864-an-update-carries-the-official-apps-the-desk-holds.md) (an update carries the
official apps the desk holds). The owner confirmed `carryFrom` 0.8.1 on 2026-12-24.

## Context and Problem Statement

Every official app is still in the desk's packages: the list keeps `installer` true for all
twenty-one and names no `carryFrom`, so a release bakes no bundle and every app ships twice in
spirit, once in the package and once in the catalogue. The sixteen apps of the first wave
(#1825) have bundles, a measured start check and the carry-over since 0.8.0 (#1864). Which apps
leave, and which version is the stepping stone every desk must pass through first?

An update carries an app over only while the release's list asks nothing for it that the app held
on the desk it updates from (`crates/desk-core/src/core_carry.rs`): it never grants more without
the person. An app that asks for more is not installed after the update; the person finds it
offered in the market. Two of the sixteen ask for more than they held at 0.8.1: Ports and Traffic
gained `cmd:invoke` of `desk.apps.need` and `desk.apps.install-official` afterwards (#1945, ADR 0911).

## Decision Drivers

* A desk that updates into a release without the apps in its package must carry them over, or it
  loses them; only builds with the carry-over do (ADR 0864).
* The stepping stone must be a build a desk can actually update into: a release with its files.
* One `carryFrom` serves every channel, as SemVer orders a line's canaries, candidates and final.
* An app leaves only when a desk at the stepping stone already holds everything it asks.
* The five apps added to the list later have had less time as bundles.

## Considered Options

* `carryFrom` 0.8.0, the first release with the carry-over
* `carryFrom` 0.8.1, the first release with the carry-over and its files
* A later version, such as the next canary of `main`

## Decision Outcome

Chosen option: `carryFrom` is `0.8.1`, and fourteen of the first sixteen apps of the list get
`installer: false`. The GitHub release of 0.8.0 has no files: no desk can update into it, so it
cannot be the stone a desk passes through. 0.8.1 has the carry-over and its packages, and it is the
latest release, so most desks already sit on it.

* **Leave:** Docker, Docker Studio, Database, API Studio, Projects, Network, Local models, Knowledge,
  Screens, Android emulator, Astronomy, Social Studio, Image Studio and System map.
* **Stay in the installer:** Ports and Traffic, because a desk at 0.8.1 does not hold the
  `cmd:invoke` they ask now, and Git Studio, Replay, Mac windows, Usage and Chat digest, added later.
  Ports and Traffic can leave in a release whose `carryFrom` is a desk that already held those two
  ids, the first release after this one or later; keeping them now changes no rule and loses no
  feature. Chat digest joins them: since [ADR 0948](0948-a-view-an-app-supplies-runs-with-that-apps-grants.md)
  its views read and run with its own grants (the `data:read` of messages and the two chat
  commands they use), which a desk at 0.8.1 does not hold, so it too leaves only with a later
  `carryFrom`.

From the next release that lists them, the packages lose fourteen app folders and the release lists
fourteen `.desk-app` bundles with `official-apps.json`; `minFrom` is floored at 0.8.1 by the
release scripts, so a desk below it first updates to 0.8.1 and then on. Development builds and the
app e2e bundle keep every app: only release packaging reads the list (`scripts/cef-package/apps.mjs`).

### Consequences

* Good, because the packages shrink by fourteen apps and each updates on its own (ADR 0860).
* Good, because every release from here keeps desks below 0.8.1 from skipping the carry-over.
* Good, because a test reads each leaving app's permissions against what it held at `carryFrom`,
  so an app that would not be carried cannot leave unnoticed.
* Bad, because a desk below 0.8.1 takes two updates to reach a release that lists apps.
* Neutral, because the two-hop smoke must run where it cannot touch an endue installed for the same
  user: a temporary `HOME` keeps the keychain apart, but on macOS not Foundation's home, the
  preferences daemon, Launch Services, notifications or privacy prompts. It ran with all three
  builds under an identifier of their own (see the pull request), and a macOS user account of its
  own or a virtual machine does as well.
* Neutral, because that run was on a build before the official check, the tolerant market reader
  and the undo rule landed: the smoke runs again on the release candidate itself, the build that
  ships, before it is published (`docs/releasing.md`).

### Confirmation

`scripts/release-apps.test.mjs` pins the fourteen, the seven kept and `carryFrom` 0.8.1, and a
release's bake from the checkout gives the fourteen bundles alone with `carryFrom` beside them;
`scripts/cef-package-apps.test.mjs` checks the package leaves out those folders and only those.
`scripts/release-apps-compat.test.mjs` reads that release by 0.8.1's frozen schemas and code checks,
and every leaving app's permissions against what it held at 0.8.1 (frozen in
`scripts/release-apps-compat/desk-0.8.1/permissions.json`). `e2e/smoke/update-two-hops.sh` over
0.7.0, 0.8.1 and this build checks that no official app present before a hop is missing after it;
it runs on the first release candidate that leaves the apps out, before that candidate is published.

## Pros and Cons of the Options

### `carryFrom` 0.8.0

* Good, because it is the lowest version with the carry-over.
* Bad, because its release has no files, so a desk below it would be told to update into a build
  it cannot download.

### `carryFrom` 0.8.1

* Good, because it has the carry-over and its packages, and desks already update into it.
* Neutral, because desks on 0.8.0 (none were shipped) would pass through 0.8.1 anyway.

### A later version

* Good, because it could carry later fixes to the carry-over, and Ports and Traffic could leave too.
* Bad, because no release after 0.8.1 exists yet to pass through, and every desk on 0.8.1 would take
  an extra update for the sake of two apps.
