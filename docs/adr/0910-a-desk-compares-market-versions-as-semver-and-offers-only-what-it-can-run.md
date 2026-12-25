---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# A desk compares market versions as SemVer and offers only what it can run

Amends [ADR 0107](0107-one-market-format-for-every-kind.md) (one market format for every kind).

## Context and Problem Statement

market.list called an entry an update whenever its version or digest differed from the copy
installed, so a market that listed an older version than the person had offered it as an update,
and app.install took the desk back to it. Every market entry may also say which desks it runs on
(`engines.desk`, `>=x.y.z`, `specs/market/v0`), but no desk read it: a desk too old for an app
offered and installed it anyway. Desk versions are not plain releases either: canaries are
`X.Y.Z-pre.N` built from `main`, candidates `X.Y.Z-rc.N`, finals `X.Y.Z`, and a build nobody gave a
version (`DESK_VERSION` unset, as `just dev` runs) is `0.0.0`. How does a desk order what a market
lists against what it has, and against itself?

## Decision Drivers

* A desk never moves an app down because a market lists an older version
* An official app stays exactly what this release's signed list names (ADR 0861)
* A desk does not offer or install what it cannot run, and says what it would need
* The builds that test a release run the apps written for it

## Considered Options

* SemVer for market entries; a desk's own version meets `engines.desk` as the release it leads to
* SemVer everywhere, the desk's own version included
* Ignore `engines.desk` and keep comparing versions as text

## Decision Outcome

Chosen option: "SemVer for market entries; a desk's own version meets `engines.desk` as the release
it leads to".

* **Older is not an update.** A market's entry whose version is older than the copy installed, by
  SemVer precedence (pre-release below its release, build metadata left out), lists as `installed`
  with the installed version, and app.install refuses it with both versions named. An equal version
  with another digest stays an update, as before, and so does anything that is not SemVer. theme.market.list
  follows the same rule.
* **Official apps follow their list.** An entry of the desk's own release list stays an update
  whenever the installed copy differs from it, lower or higher, and installing it takes the listed
  version. The list is what this release was signed with; a newer copy than it names is not this
  release's.
* **Too old a desk neither offers nor installs.** When an entry's `engines.desk` floor is above the
  desk, market.list keeps the entry, with its state, and adds `needs`: the floor's version. Settings ›
  Market shows "Needs endue x.y.z or later" in place of Install or Update, Eris's market search
  returns `needs`, a pack is not proposed from such an entry (the note names the version), and
  app.install refuses it as unsupported, naming the version it needs and this desk's.
* **Candidates, canaries and development builds.** The desk's version meets a floor by its release
  numbers alone: `0.7.0-rc.3` and `0.7.0-pre.140` meet `>=0.7.0` and not `>=0.7.1`. A desk at `0.0.0`,
  or whose version is not SemVer, is a development build and meets every floor. A version given
  with a leading `v` or build metadata compares as the release it names.

### Consequences

* Good, because no market can move an app down, and an official app is still exactly its list's.
* Good, because the person learns which endue an app needs before anything downloads.
* Good, because candidates and canaries of a release run what that release will run, so apps
  written for it can be tried before it ships.
* Bad, because a canary built from `main` before a feature landed meets a floor that names that
  feature's release; publishers name the release that ships the feature, and a canary that lacks it
  is a test build.
* Neutral: a development build offers apps no release can run yet; it is built from the newest
  code.

## Pros and Cons of the Options

### SemVer everywhere, the desk's own version included

* Good, because one order serves every comparison.
* Bad, because `0.7.0-rc.3` orders below `0.7.0`, so the candidates of 0.7.0 would hide every app
  written for 0.7.0, and a development build at `0.0.0` would hide every app that names a floor.

### Ignore `engines.desk` and keep comparing versions as text

* Good, because nothing changes.
* Bad, because a desk offers what it cannot run and a market can move an app down.

## More Information

Issue #1940. The order is `crates/desk-core/src/apps/semver.rs` (ADR 0908); the rules are
`crates/desk-core/src/core_market_versions.rs`. Tests: `crates/desk-core/tests/market_versions.rs`,
`packages/runtime/src/settings-ui/market-needs.test.ts`,
`packages/runtime/src/policies/app-tools-needs.test.ts` and `packages/runtime/src/propose/pack.test.ts`.
