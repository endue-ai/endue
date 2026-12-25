---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Code apps install from a market whose signature the desk checks

Builds on [ADR 0107](0107-one-market-format-for-every-kind.md) (one market format; code only from the
endue index) and [ADR 0435](0435-an-install-never-takes-an-id-the-desk-holds.md) (an install never
takes an id the desk holds). Carries out the signing half of
[ADR 0005](0005-marketplace-review-and-signing.md) for endue's app market, with the same signature
format as the updater ([ADR 0054](0054-releases-on-r2-and-a-staging-updater.md)).

## Context and Problem Statement

endue's app market (apps.endue.ai) serves community and sample
apps the desk does not ship: a `desk-market-index/1` index, a bundle per version, and a list of the
versions it withdrew. The market checks each version and signs its index and its withdrawn list with
minisign. The desk trusted an index only by its URL prefix (ADR 0107): anything that could answer for
that URL could put code on the desk, an old index replayed by a network in between brought back a
version the market had withdrawn, and at start every app in the market folder was installed again
without a look at its files. How does a desk decide that code from a market may run?

## Decision Drivers

* Code runs only when the market that reviewed it says so, in a way a network in between cannot fake
* A key can change without waiting for a release, and a stolen market key cannot reach the desk's own
  apps
* No new periodic call: the desk talks to the market when the person or Eris looks at it
* The index format stays as it is, so the theme and view markets and older desks keep working

## Considered Options

* Sign the index with minisign and check it against keys the desk ships, with the signed time against
  replay
* Pin the market's TLS certificate
* Keep trusting the URL prefix and rely on the market's review

## Decision Outcome

Chosen option: "minisign, keys the desk ships, the signed time against replay", because it protects
the files themselves, whoever serves them, with the format and library the updater already trusts.

* **Signed markets.** The desk ships, per signed market, its URL prefix and the keys it may sign with:
  the current key and the next one, so a key changes in two steps without a release in between. Today
  it ships none; the production market joins with its keys when it opens, and until then a release
  lists no app market.
* **The index.** An index under a signed market's prefix is read only with its `index.json.minisig`.
  The signature must be prehashed Ed25519 by one of the market's keys; its trusted comment must name
  `file:index.json` and carry `timestamp:<seconds>` no older than the last one the desk accepted from
  that URL (kept in `<data>/apps/.market/signed/seen.json`). Anything else makes the market a problem
  in `market.list`, with none of its entries listed. A signed market's entries are `verified`: code
  installs from them with the permissions the person accepted, as from the endue index.
* **Not the desk's names.** A signed market is no endue index: it installs no `endue.` or `desk.` id
  (ADR 0435), so its key cannot stand in for the desk's own apps.
* **Withdrawals.** `withdrawn.json` beside the index is checked the same way (`file:withdrawn.json`).
  An entry whose bundle sha256 it names is not listed and does not install. An installed app whose
  sha256 it names is turned off; its record keeps why, `app.setEnabled` refuses to turn it on, and
  `market.list` says so. Another version installing replaces it and turns it on.
* **When away.** The last index and withdrawn list a market served are kept beside `seen.json` and used
  again, checked again, when the market cannot be reached.
* **At start.** A market install records the hash of its folder as it landed. At start a market app
  whose folder no longer matches is not installed, and the desk says why; an install from before this
  decision has no hash and loads as before.
* **Development builds.** A development build lists the market `DESK_APP_MARKET` names after
  `desk.market.indexes`, and trusts it with the key in `DESK_APP_MARKET_KEY`. A release reads
  neither. Until 2026-12-25 every build shipped the development market's address and key; a release
  now holds no key but the ones of a market it is meant to read.

### Consequences

* Good, because code reaches a desk only as the market signed it, and a replayed index cannot undo a
  withdrawal or an update.
* Good, because a withdrawn app stops on every desk that looks at the market again, without a call the
  person did not make.
* Good, because the index format, the theme markets and the endue index are unchanged.
* Bad, because a withdrawal reaches a desk only when it next reads the market (the market page, an
  install, Eris's search), not at a set time.
* Bad, because adding the production market needs a release that ships its key; a lost key needs the
  next key already shipped.
* Neutral, because the endue index keeps its prefix trust (ADR 0107) for the views it serves; official
  apps that leave the installer get their own release-signed path.

## More Information

`crates/desk-core/src/market_sign.rs` (the signed markets, the check, the withdrawn list),
`core_market_signed.rs` (reading, keeping, withdrawing, the folder check), `core_marketplace.rs`
(where `market.list` and `app.install` use them), `crates/desk-boot/src/boot.rs` and
`crates/desk-env/src/table/desk.rs` (`DESK_APP_MARKET`, `DESK_APP_MARKET_KEY`). Tests: `crates/desk-core/tests/market_signed.rs`.
The market side signs with `timestamp:<seconds>\tfile:<name>` in the trusted comment. How the market keys are
made, kept, changed and given up, and who confirms each step: `docs/security/market-signing-keys.md`.
