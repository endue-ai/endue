---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A package leaves official apps out only under a release's version

Amends [ADR 0939](0939-fourteen-official-apps-leave-the-installer-with-0-8-1-as-the-stepping-stone.md),
which said only release packaging reads the official list, and
[ADR 0860](0860-official-apps-ship-as-release-signed-digest-named-bundles.md) (official apps ship as
bundles on the release's signed list).

## Context and Problem Statement

`scripts/cef-package.mjs` left out every app that `scripts/release-apps.json` marks
`installer: false`, whatever it was packaging. The release build calls it, and so does
`just package-shell` on a computer. A release's package is right to leave the fourteen out: its
signed list offers them, and an update carries them. A package made to try a build on a computer
has no such list: a desk started from it has no Docker, Database, API Studio, Projects, Knowledge or
the others, cannot install them from anywhere, and reports them lost. How does the packaging know
which of the two it makes, without a change to the release workflows?

## Decision Drivers

* Leaving an app out is right only where a signed list offers it.
* When the packaging cannot tell, it must take the safe side: carry every app.
* The release workflows and the local release image must keep leaving the same fourteen out, and
  the release guard must keep reading the same list.
* No workflow changes in this step.

## Considered Options

* By the package's version
* By an explicit flag that the release build passes
* By the CI environment

## Decision Outcome

Chosen option: "By the package's version", because the version is what the package already says
about itself, every release passes its own, and a version no release can carry says the package is
no release.

* A package leaves out the apps the list takes out of the installer only when its version is one a
  release can have: a SemVer with no build metadata (`release-assets.mjs` refuses `+`), other than
  `0.0.0`, the recipe's default. `0.9.0`, `0.9.0-rc.1` and `0.9.0-pre.212` leave them out.
* `0.0.0`, a version with build metadata (`0.8.1+main.9a73879b`, `0.9.0+local`), anything else and
  no version carry every app of `apps/`.
* The list's own check runs either way, so a typo in it stops a local package as it stops a release.
* `cef-package` says which of the two it made.
* The release build and the local macOS release image pass the release's version and are
  unchanged; the release guard reads the list and is unchanged.

### Consequences

* Good, because a package to try on a computer starts with every app, as a development build does.
* Good, because a release, and only a release, ships an app either in the package or as a bundle on
  its list.
* Bad, because `just package-shell 0.9.0` on a computer makes a release's package, without the
  fourteen. That is what the local release image needs; a package to try keeps `0.0.0` or adds
  build metadata, and `docs/releasing.md` says so.
* Neutral, because a release's version is still the only thing that makes the difference, as it is
  for the updater key and the release's names.

### Confirmation

`scripts/cef-package-apps.test.mjs`: a package under `0.0.0`, under a version with build metadata or
under none stages every app, those the list takes out included; under `0.9.0` it leaves them out;
which versions are a release's, case by case; the repository's own local package holds every app id
of `apps/`, the fourteen included, and its release package leaves out exactly the ids the release
guard (`release-reach.mjs`) reads as left out. `just package-shell` on a Mac was run once and its
`.app` counted.

## Pros and Cons of the Options

### By an explicit flag that the release build passes

* Good, because it says what it means.
* Bad, because the release workflows and the local release skill would have to pass it, and until
  they do, a release would carry the fourteen both in its package and on its list.

### By the CI environment

* Good, because the release build runs in GitHub Actions.
* Bad, because the local release image is built on a computer, and every other CI job (the app e2e
  bundle, a dry run) would count as a release.
