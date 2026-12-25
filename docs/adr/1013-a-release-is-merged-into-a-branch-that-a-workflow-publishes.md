---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A release is merged into the branch `release`, and a workflow publishes that commit

## Context and Problem Statement

ADR 1003 hands a release over from a second repository on a maintainer's computer, prepared there and pushed by
hand. So it is read as a commit in a folder, not where every other change is read, and only that computer knows
that what was read is what was sent. The team wants a release reviewed and squashed in the development repository,
and a workflow there to push the same content to `endue-ai/endue` and make the GitHub Release. Where do the
releases live before they are public, and what sends them?

## Decision Drivers

* A person reads a release as one change before it is public, and what was merged is what goes out
* Publishing cannot be taken back, so nothing publishes by accident
* The hooks, worktrees, scripts and open pull requests all take `main` for the development branch
* The free plan: a private repository has no protected branches and no environment that waits for a reviewer, and
  its artifacts and minutes are few

## Considered Options

* `main` stays the development branch, and a new branch, `release`, holds one commit per released version
* `main` becomes `develop`, and a new `main` holds the releases
* The second repository of ADR 1003

## Decision Outcome

Chosen option: "`main` stays, and `release` is new", because it gives the same history to publish and changes
nothing for development.

* **The branch.** `release` is the public `main` before it is public: the same commits, one per version. Each names
  in `Upstream-Commit` the commit of `main` it was made from, and has its files without the paths that commit's own
  `scripts/upstream/config.json` keeps upstream, so any release can be made again and compared.
* **Its pull request.** `just public-cut X.Y.Z` makes `release-vX.Y.Z`: the last release and one commit more. A
  branch cut from `main` has no history in common with `release`: GitHub opens no pull request for it, and a forced
  merge of two releases left thousands of files in conflict. The first release has no pull request; its commit is
  pushed as the branch.
* **Merging approves the content, and a run sends it.** The workflow `public-release` starts by hand, as every
  workflow here does, on the days `publishOn` names. It compares the whole branch with `main`, asks the checks again,
  pushes the merged commit as the public `main` and its tag in one push, makes the GitHub Release from its section
  of `CHANGELOG.md` and starts release-macos there, where signing waits for a person.
* **Its token** is a fine-grained personal access token for `endue-ai/endue` alone. A GitHub App would need a key
  that never expires, a place in the public rulesets, and a change to release-macos, which takes a release that a
  bot made for a line's final and builds it without updates.
* **0.8.1 is a tag of its own.** The first commit of the public `main` is 0.9.0. The downloads older desks update
  through hang on a commit with the licence alone.
* **Old clones.** The identity hook lets only commits that name an `Upstream-Commit` be pushed to
  `endue-ai/endue` or its old name. It no longer asks whether a history is the server's, which an empty
  repository could not answer and `release` itself would fail.

### Consequences

* Good, because one commit is read, merged and published, and anyone can compare the two branches
* Good, because a computer holds no second repository, and none is needed to publish
* Bad, because something put right during the review means a new commit on `main` and a new branch
* Bad, because nothing but the workflow's own check stops a push to `release` on the free plan
* Bad, because the token expires within a year, and the first sign is a run that stops
* Bad, because a patch is made from `main` too: `release` leaves no room upstream for the lines `release/vX.Y` of
  ADR 0092, which have no place in a repository of finals either

## More Information

The steps are in `scripts/upstream/README.md`, which stays upstream with the rest of the tool. Tests:
`scripts/upstream.test.mjs`, `scripts/upstream-publish.test.mjs` and `scripts/git-identity.test.mjs`. Amends ADR
1003, which still says what goes public, where it is built and how both old addresses are kept.
