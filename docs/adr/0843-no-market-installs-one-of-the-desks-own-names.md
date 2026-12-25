---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# No market installs one of the desk's own names

Amends [ADR 0435](0435-an-install-never-takes-an-id-the-desk-holds.md) (an install never takes an id the
desk holds). Keeps everything [ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md)
(signed markets, withdrawals, the folder hash at start) and
[ADR 0839](0839-eris-offers-a-market-app-through-the-review-and-uses-it-in-the-same-turn.md) (the review
and the same-turn answer) decided.
Amended by [ADR 0861](0861-official-apps-install-only-from-the-desks-own-signed-release-list.md): an
`endue.` or `desk.` id that is not built in is installed only from the official list of the desk's own
release.

## Context and Problem Statement

Grants, settings and stores follow an app's id. The desk's own apps carry ids under `endue.` and
`desk.`. ADR 0435 kept those names from a market that is not endue's, and ADR 0836 from a signed market,
but the endue index, trusted by its URL prefix and not signed (ADR 0107), could still install a
`desk.` or `endue.` id the desk did not hold; and at start a market folder naming such an id was
installed unless a built-in held it. Official apps are to leave the installer: once one has, its id is
free on the desk, and a market app under it would inherit the settings, stores and grants the person
gave the official one. Every entry the endue index lists today is a `market.` id. Who may hold an id
under the desk's own names?

## Decision Drivers

* An id under the desk's own names means the desk's own app, and what the person gave it stays with it
* An id that leaves the installer is not up for the taking by any market
* No network and no list compiled into the core to decide it
* Nothing the person has on disk is deleted

## Considered Options

* Refuse the two prefixes from every market, at install and at start
* Refuse only the ids on the running release's official list
* Keep the endue index's exception and rely on its review

## Decision Outcome

Chosen option: "refuse the two prefixes from every market, at install and at start", because it needs
no network and no list, and the endue index lists none of them.

* An id under `desk.` or `endue.` is held only by the installer's app or by the official app of the
  release the desk runs. A name that leaves the installer is inherited only by that release's official
  app.
* `app.install` refuses such an id, for the entry and every app its pack brings, from every market:
  unsigned, signed and the endue index alike, with `permission_denied` and a sentence that says the
  name is the desk's own. Nothing lands and no record is written.
* At start the desk does not install a market folder whose manifest names such an id, whatever its
  record says, and logs one line naming the id and why. The folder and its record stay on disk.
* Theme and design-system imports, `app.save` (`local.` only) and temporary apps are unchanged. The
  official apps' own source, separate from every market, is not a market entry and is not refused here.

### Consequences

* Good, because a name that leaves the installer cannot be taken by a market app and inherit what the
  person gave the official one.
* Good, because the rule is the same for every market, so trusting a market more never widens it.
* Bad, because the endue index cannot ship an app under the desk's own names; those reach the desk
  only with its release.
* Neutral, because a market folder already on disk under such a name stays there, unused, until a later
  release says what to do with it.

## More Information

`crates/desk-core/src/install_guard.rs` (`id_free_for_market`, `kept_from_market_folder`),
`core_marketplace.rs` (`app.install`, `install_market_apps`). Tests:
`crates/desk-core/tests/market_desk_ids.rs`.
