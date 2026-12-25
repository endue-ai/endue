---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Development is in one repository, and releases are handed to a public one

## Context and Problem Statement

One repository, `endue-ai/endue`, holds both the daily work on `main` and the releases installed desks read. The
two want different audiences: the work in progress, its issues and branches are the team's, a release and the
source it was built from are everybody's. The team decided that the repository becomes
`endue-ai/endue-upstream`, and that a new `endue-ai/endue` receives released versions alone, with their code. How
does a release get there, and where is it built?

## Decision Drivers

* An installed desk reads its updates, their signed paths and its markets from `endue-ai/endue`, by name
* Nothing of the development history, private text or a secret may leave with a release
* Anyone can see that a release's source is what upstream tagged, and the team can prove it again later
* The free plan: a private repository has no signing environment and no rulesets, and macOS minutes cost

## Considered Options

* One commit per release, made from the upstream tag's files, and the build in the public repository
* The same commit, built upstream and its packages uploaded to the public repository
* A mirror of `main`, or of the release tags with their history

## Decision Outcome

Chosen option: "one commit per release, built in the public repository", because the tag a person downloads
from, the source, the build's log and its provenance are then all in the one place they can look.

* **The commit.** `just public-prepare X.Y.Z` takes the upstream tag `vX.Y.Z`, leaves out what
  `scripts/upstream/config.json` keeps upstream (this harness, the templates of the team's own issues and pull
  requests, and `spikes/`, whose results are in the decisions they were made for), and writes one commit on
  the public `main` with the same tag. It is made from git objects with the tag's date, so the same tag
  always gives the same commit, and it names its upstream commit in `Upstream-Commit`.
* **What stops it.** Private text (`scripts/public-text.mjs`) or a secret (gitleaks) in any file no person
  has reviewed; a tag that is not merged; a pre-release; a version that is not newer. Publishing asks the same of
  every release that has not left yet, since a rule may be newer than its commit.
* **0.8.1 is there without its source.** It was made before the source was read for the public, and installed
  desks need its downloads and `market/` alone. `partial` in `config.json` names what of such a tag goes
  public all the same. The first source there is the next release's.
* **Publishing** is a step of its own that says what it would do until `--go`: `main` and the tag in one
  push, the GitHub Release, then release-macos in the public repository. It refuses a server whose
  `main` is not a release, a build in a repository that is not public, and notes with private text.
* **What people send.** The public repository takes issues and discussions, not pull requests: a change made there
  would be lost at the next release. `CONTRIBUTING.md` says so, and no file links to an upstream issue or
  pull request, which a reader of the public repository could not open.
* **Old clones.** Every clone's `origin` names `endue-ai/endue` until someone changes it. The identity hook
  refuses to push a history that shares nothing with the server's `main`.
* **Both old addresses.** The signed path of every release up to 0.8.1 names
  `endue-ai/Desk/releases/…`, which GitHub sends on to whichever repository had that name last. The public
  repository is therefore made as `endue-ai/Desk` and then renamed to `endue-ai/endue`.

### Consequences

* Good, because installed desks keep their addresses, and the signed files of 0.8.1, the stepping stone
  of the next release (ADR 0939), are valid there as they are
* Good, because a release leaves in one command that can be read, repeated and taken back before it is sent
* Bad, because a market change reaches installed desks only with a release
* Bad, because a change proposed in the public repository is applied upstream by hand
* Bad, because the lines on beta and canary (ADR 0092) have no place in a repository of finals, and need a
  decision of their own before they are used

## More Information

`docs/releasing.md`, "Where a release comes from". Tests: `scripts/upstream.test.mjs`, and the push in
`scripts/git-identity.test.mjs`. Changes where ADR 0229's workflow runs and keeps ADR 0333's names.

Amended by [ADR 1013](1013-a-release-is-merged-into-a-branch-that-a-workflow-publishes.md): the commit is made
on the branch `release` upstream and a workflow sends it, 0.8.1 is a tag beside the public `main`, and the hook
asks whether a commit is a release's.
