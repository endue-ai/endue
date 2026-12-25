---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A market's index is read entry by entry

Builds on [ADR 0060](0060-the-theme-market-is-an-index-in-this-repository.md) (the theme market),
[ADR 0107](0107-one-market-format-for-every-kind.md) (one market format),
[ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md) (a signed market),
[ADR 0915](0915-withdrawn-market-apps-are-told-and-lists-dated-ahead-are-refused.md) (dates) and
[ADR 0933](0933-a-market-entry-says-what-changed-and-every-app-updates-with-one-press.md) (notes,
whose consequences named this reader).

## Context and Problem Statement

A desk read a market's index as one strict document. The app market's `desk-market-index/1` and the
theme market's `desk-theme-index/1` were checked whole against their schemas, which allow no field
they do not name. So one field a newer market added, on the index or on any entry, or one entry the
desk could not read (a kind, a permission or a URL it does not know, a digest cut short), refused the
whole market. Every view, app, theme or design system of it was gone from that desk's Settings ›
Market, and the market could never add a field without emptying itself on the desks before it.

No released desk reads a signed app market yet: 0.8.1 and older carry no production market key
(desk-boot `dev_app_market()` answers none for a release). So that format can still change at no
cost. Released desks do read this repository's own unsigned indexes, `market/views`, `market/themes`
and `market/design-systems`, with the strict reader.

## Decision Drivers

* A field the market adds must not cost the whole market
* One entry the desk cannot read costs that entry only, and the person can see which and why
* What answers for the whole market (its format, its size, its signature and dates) and for an
  install (the digest, the URL, the bundle and its manifest) stays as strict as it is
* A field that matters for safety has a way to make a desk that does not know it pass the entry by
* The desks already out there keep their market

## Considered Options

* Read entry by entry, with `needs` for a field that must not be ignored
* Read entry by entry, ignoring every unknown field
* Keep the strict reader and bump the format for every new field

## Decision Outcome

Chosen option: "Read entry by entry, with `needs`", because it costs a desk only what it cannot read
and still lets a market say that a field must be understood.

* **Unknown fields.** A field the desk does not know is taken out before the index is checked, on the
  index and on each entry. A market may add its own.
* **An entry it cannot read.** Checked against `MarketEntry` (or `ThemeIndexEntry`), an entry with an
  error, or one whose upgrade from an earlier format fails, is left out alone. `market.list` and
  `theme.market.list` name it in `problems` (its id when that is a plain one, else its place) with the
  path and the error; past 20 such entries, one more line counts the rest. The other entries are
  listed.
* **`needs`.** An entry may name, in `needs`, fields of itself a desk must read to offer it: unique
  names, 16 at most. A desk that does not know one of them leaves the entry out with "it needs
  {field}, which this desk does not read". A field that changes what an install may do goes there.
* **Still strict.** An index that is not a JSON object, has another `format`, lacks its list or holds
  more than its limit (1,000 entries, 500 themes) is refused whole, as before. A signed market's
  signature and dates are checked on the bytes before any of this. Each entry's `sha256`, `size` and
  `url` must pass its definition, and an install takes only the bundle with that digest, checked as
  strictly as ever with its manifest.
* **The schemas.** They keep describing what a market writes, `additionalProperties: false`, so a
  market checks its index against them. Ignoring what is unknown is the reader's rule, written in
  `specs/market/v0/README.md` and `specs/app/v0/README.md`.
* **This repository's indexes.** Desks 0.8.1 and older read them strictly. Until those desks are gone,
  `market/views`, `market/themes` and `market/design-systems` and their bundles add no field 0.8.1
  does not know, `needs` included. `scripts/market-compat.test.mjs` checks them against that tag's
  schemas, frozen under `scripts/market-compat/desk-0.8.1` (since #2000 under
  `scripts/frozen-specs/desk-0.8.1`, one copy for this check and the release's), and each folder's
  README says so.

### Consequences

* Good, because a market can grow and a desk before it loses only the entries it cannot read.
* Good, because the person sees which entry was left out and why, where a market's problems show.
* Good, because what makes an install safe is checked exactly as before.
* Bad, because a desk now offers an entry while ignoring a field the market meant to matter, unless
  the market named it in `needs`. A market that adds a field changing what an install may do must
  name it there.
* Neutral, because desks older than 0.8.1 are not guarded: they update to a later desk through the
  release line, and the guard moves with the oldest desk still served.

### Confirmation

`crates/desk-core/tests/market_tolerant.rs` pins unknown fields ignored on an unsigned and a signed
market, an unreadable entry and one whose `needs` the desk does not read left out alone and named,
twenty of many left out named and the rest counted, the whole market still refused for its format,
its limit, a document that is not an index or a signature that does not match, an install that takes
only the listed digest, and the theme market read the same way.
`crates/desk-core/src/market_read.rs` pins where an error belongs and how an entry is named.
`scripts/market-compat.test.mjs` pins this repository's three markets against 0.8.1's schemas and
proves they refuse an unknown field, `needs` and a newer manifest field. The spec vectors pin
`needs`.

## Pros and Cons of the Options

### Read entry by entry, ignoring every unknown field

* Good, because it is the smallest reader
* Bad, because a market could not keep a desk from offering an entry whose new field it ignores

### Keep the strict reader and bump the format for every new field

* Good, because a desk never offers an entry with a field it does not read
* Bad, because every new field needs a new format, and a market serves one index per format or
  empties itself on every desk before it
* Bad, because one unreadable entry still costs the whole market
