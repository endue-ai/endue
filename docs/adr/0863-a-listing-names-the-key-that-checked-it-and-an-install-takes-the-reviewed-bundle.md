---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# A listing names the key that checked it, and an install takes the reviewed bundle

Builds on [ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md) (a
signed market's index, checked with its key), [ADR 0861](0861-official-apps-install-only-from-the-desks-own-signed-release-list.md)
(the official apps of the desk's own release list, checked with the updater key) and
[ADR 0107](0107-one-market-format-for-every-kind.md) (one market format, `market.list` and
`app.install`). Changes none of them.

## Context and Problem Statement

`market.list` answers each entry with `verified: true | false`. It is true for an entry of the desk's
official list, for an entry of a signed market whose signature passed and for an entry of the endue
index, trusted by its URL prefix; nothing says which. The only name beside an entry is
`entry.publisher`, a string the index writes. The release list carries each official app's `groups`
(`ReleaseApp.groups`), and the core dropped them. `app.install` took the bundle the list named at the
moment of the install, so a list that changed after the person reviewed it installed another bundle
as long as its permissions were accepted. How does the desk say who stands behind an entry, which
groups an app is in, and that an install is the bundle the person reviewed?

## Decision Drivers

* Who stands behind an entry is what the desk checked, never what the entry or its index wrote
* A group puts several apps in one review: only the desk's own release may make one
* An install puts on the desk the bundle the person reviewed, or nothing
* Additive to bridge v0: a reader that ignores the new fields works as before

## Considered Options

* The kind of key the desk checked (`signer: "release" | "market"`), groups from the release list
  only, and an optional install pin (`app.install`'s `sha256`)
* A signer name per entry (the publisher, or the market's name)
* Groups from an index field or from `entry.tags`
* No pin: compare the permissions only, as before

## Decision Outcome

Chosen option: "the kind of key, groups from the release list, and an optional pin".

* `MarketListing.signer` is `release` for an entry of this desk version's own release list, read only
  after the updater key's signature checked (`listed_with_official`), and `market` for an entry of a
  signed market whose index was read as its signature allows (`market_entries`, the signed branch).
  The code path that made the check sets it; nothing in an entry or an index can. The endue index,
  trusted by its URL prefix, and any other index have no `signer`; a theme market has none either.
* It is the kind of key, not a name. The market's place is already `MarketListing.market`, and a
  publisher has no key of its own: ADR 0836 signs a whole index.
* `MarketListing.groups` is copied from the verified list's `ReleaseApp.groups`, only on a listing
  whose `signer` is `release`, each id kept once when it matches `^[a-z][a-z0-9-]{0,47}$`, sixteen at
  most. No index field makes a group: `MarketEntry` has none (`specs/market/v0`, an index that writes
  one fails its schema), and `entry.tags` stays the publisher's words.
* `verified` keeps its meaning; its description names the three things that make it true today.
* `app.install` takes an optional `sha256`, the bundle the person reviewed (the listing's
  `entry.sha256`). When it is given and the list now names another bundle, the install is refused
  with `invalid_params` and a line that says the app changed since it was reviewed
  (`core_market_pin.rs`). The check runs right after the entry is found, before anything is
  downloaded, landed, recorded or granted: for an official install in `official_install`, for a
  market app, view or pack in `app_install`. A theme or design system keeps its own digest check and
  is compared too when a pin is given. Without `sha256` an install is as before.

### Why the pin refuses before the download

A download that the list's digest checks proves the bytes are the list's, not the person's review.
Comparing the pin with the list first costs nothing, makes no request a changed list could observe,
and leaves no folder, record or grant behind to clean up. The person sees the new bundle's listing
and reviews it again.

### Consequences

* Good, because a reader can tell the desk's own release from a signed market and from an index
  trusted by its place, without trusting any word an index writes.
* Good, because a list that changes between review and install cannot install another bundle when
  the caller pins it.
* Neutral, because nothing a person sees changes yet: Settings › Market, `desk market list` and
  `desk market install` neither show nor send the new fields.
* Bad, because the pin is optional: a caller that does not send it installs what the list names now.

## More Information

`specs/bridge/v0/market.schema.json` (`MarketListing.signer`, `MarketListing.groups`,
`MarketSigner`, `AppInstallParams.sha256`), `crates/desk-core/src/core_market_listing.rs` (`Found`,
the listing), `core_marketplace.rs` (`market_entries`, `app_install`), `core_official.rs`
(`listed_with_official`, `official_install`), `core_market_pin.rs`. Tests:
`crates/desk-core/tests/market_signer.rs`. Issue #1835.
