---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# Market apps are found by what they can do

Builds on [ADR 0107](0107-one-market-format-for-every-kind.md) (one market format for every kind),
[ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md) (signed markets)
and [ADR 0913](0913-the-desk-reads-its-markets-by-itself-and-tells-new-versions-quietly.md) (a read of
the markets names no app).

## Context and Problem Statement

A person asks Eris for "something that finds a meeting hour", or types "컨테이너" into Settings ›
Market. Both searched only the letters of an entry's id, name, description and publisher. An app
whose name and blurb do not hold those letters was not found, though one of its commands does exactly
that. Korean found nothing, since market entries are written in English.

The words to find an app by already exist. The official apps' catalog has every command's title in
six languages and their keywords. Eris's own command search ranks them (`tool_rank`). The endue app
market serves each app's commands in a detail beside its index (`apps/{id}.json`, `commands_list`).

## Decision Drivers

* An app is found by what it can do, in the person's language where its words exist
* One way to score, shared with the official apps' search, not a second one
* A read of the markets still names no app (ADR 0913), and what is installed changes no request
* A market that serves no details, or one that is down, still finds by the letters

## Considered Options

* Rank in the core (`market.search`), reading a signed market's details only when searching
* Rank in the runtime over `market.list`, with the details fetched by the runtime
* Have `market.list` carry every app's commands

## Decision Outcome

Chosen option: "Rank in the core", because the scoring the official apps use (`tool_rank`) and the
catalog live there, and the core already reads the markets.

* **market.search** takes the query, an optional kind and language, under `app:manage`. It answers
  every entry `market.list` gives, the best first, with a `score` and up to three titles of the
  commands its words met (`does`). An empty query lists everything at 0.
* An entry scores on its own words: name, id and tags where they name it; description and publisher
  where they describe it. It also scores on its commands. For an official app these are the catalog's
  titles in every language and its keywords; for a signed market's app, the commands its market's
  detail serves. The score is the best of these. What only the letters meet still comes, at 0, after
  the word matches.
* The desk reads a signed market's details only in a search, never in `market.list`. It asks every
  listed app's detail it lacks for that version, whatever is installed. It keeps them by the bundle's
  sha256 under the signed markets' state, and asks one that failed again after an hour. Only an app's
  own commands count, 64 at most, their words cut to length.
* A search asks at most 32 details; the next search asks the rest. When a market gives no answer at
  all (not even an error status), the search asks it nothing more. Its other apps wait the hour too,
  so a market that is down costs a search one wait at most.
* A detail is not signed. Its commands only rank a search; they never trust, grant or install.
* `desk.market.search` and Settings › Market ask the core, falling back to the letters when it cannot
  answer. Settings filters by the letters until the answer comes, drops an answer for an older query,
  and shows under an app "It can: …" with the commands met.

### Consequences

* Good, because "컨테이너" finds Docker, and a market app is found by the commands it gives agents.
* Good, because Eris and Settings rank the same way, and both still work on a core without it.
* Bad, because a market app is found in Korean only when its market serves its commands' `titles`.
  The endue app market serves English only today; serving titles by language is its follow-up.
* Bad, because the first searches after a market lists new versions ask one detail per new version,
  up to 32 a search. A market with many apps ranks by commands only after a few searches.
* Neutral, because a market that names commands an app does not have can only move it up a search.
  The install still asks every permission, as before.

### Confirmation

`crates/desk-core/tests/market_search.rs` pins the ranking, the details read once per version, the
same requests whatever is installed, the hour after a failure, a detail's own commands only, 32
requests a search and one for a market that cannot be reached.
`packages/runtime/src/policies/app-tools-search.test.ts` and
`packages/runtime/src/settings-ui/market-search.test.ts` pin Eris's tool and Settings, with the
letters as fallback. `packages/runtime/e2e/market.spec.ts` checks Settings in Korean.
`crates/desk-core/tests/market_watch.rs` still holds: `market.list` reads no detail.

## Pros and Cons of the Options

### Rank in the runtime over market.list

* Good, because the core stays as it is
* Bad, because it would copy the scoring and the catalog the core has into a second place

### Have market.list carry every app's commands

* Good, because one read would hold everything
* Bad, because every read of the markets would ask every app's detail, which ADR 0913 keeps to the
  index and withdrawn list
