---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# Withdrawn market apps are told, and lists dated ahead of the clock are refused

Builds on [ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md) (a signed
market's index and withdrawn list, the newest time kept), [ADR 0912](0912-a-market-app-keeps-the-version-an-update-replaced-to-go-back-to.md)
(going back) and [ADR 0913](0913-the-desk-reads-its-markets-by-itself-and-tells-new-versions-quietly.md)
(the desk reads its markets every four hours). Closes the gap `docs/security/market-signing-keys.md`
listed under Limits.

## Context and Problem Statement

Since ADR 0913 a withdrawn version is turned off within hours, but silently. The app is just off.
`market.list` says why in its `problems`, but Settings › Market kept only the entries, so nothing a
market reported reached the person. The person may think the desk broke it.

A desk keeps the newest signing time it accepted from each market and refuses anything older, so an
old list cannot be replayed. A time in the future was accepted, though. A list dated far ahead, from
a market's wrong clock or a leaked key, then made the desk refuse every genuine list as older until
that date passed. Nothing told the person why the market stopped updating.

## Decision Drivers

* A withdrawn app's owner hears why it is off, once, and can go back to the version before
* No read misses a withdrawal, whichever call first applied the list
* A list dated ahead cannot lock a desk out of its market for long
* A wrong clock on the person's computer is named as the cause where the person sees it, and the
  market keeps working
* Replay protection stays as it is for every ordinary case

## Considered Options

* Refuse a list signed more than a day ahead; let go of a kept time that far ahead; name withdrawn apps at every read and tell each once
* Clamp a time ahead to the clock and accept the list
* Leave the times as they are and only tell withdrawals

## Decision Outcome

Chosen option: "refuse a day ahead, let go of far kept times, name withdrawals at every read".
Clamping would accept a list that claims a future time, and would hide a wrong clock. Leaving the
times as they are keeps the lock-out.

* **Dated ahead** (`market_sign::ahead`, `core_market_signed.rs`). An index or withdrawn list whose
  signed time is more than a day ahead of the desk's clock is refused. Its time is not kept. The
  words name both times and say to check this computer's date and time. The copy read before serves
  meanwhile, as when the market is away, and the words say so. With no copy, the market lists nothing
  and says why. A day covers ordinary drift and a wrong time zone.
* **A far time kept earlier.** A time kept more than a day ahead of the clock is let go when the file
  is read. It was kept before this change, or while the clock was wrong. The next genuine list is
  accepted and its time replaces the old one. That one read accepts an older genuine list too, a
  replay the kept time would have stopped. A withdrawn app stays off whatever a later list says, so a
  replay cannot turn it back on.
* **Withdrawn, named** (`MarketListResult.withdrawn`). `market.list` names every installed market app
  that is off because its market withdrew the version: the app, version, market, reason and the
  version kept to go back to. It is the state of the records, the same at every read until another
  version installs or the app goes back. So it does not matter which call applied the list:
  Settings, an install, or the watch.
* **Withdrawn, told** (`market-withdrawn.ts`). After each read of ADR 0913 the desk tells each app and
  version once, as a warning: "Clock 1.1.0 is turned off", "Its market withdrew this version: …".
  The notice offers Go back to the kept version (`desk.market.go-back`, ADR 0914) when there is one,
  and Show. It tells with update notices off and in safe mode too, because the app is off either way.
  The versions told are kept in the store (`market.withdrawn.told`). One no longer named is
  forgotten.
* **What the markets reported** (`settings-ui/market-problems.ts`). Settings › Market shows
  `market.list`'s problems above its list, on the warning surface: each market's host and what it
  said, in the core's words. That covers a market that cannot be read, a list dated ahead with both
  times and what to check, and a version withdrawn at that read. It shows them when the list is
  empty too, which is how a first read of a list dated ahead looks.

### Consequences

* Good, because a leaked key or a market's wrong clock can lock a desk out of its market for at most
  a day, and a far time kept before this change no longer locks it out at all.
* Good, because a person whose clock is wrong is told so, and the market keeps working from the copy
  read before.
* Good, because a withdrawn app's owner hears why it is off and can go back in one step.
* Bad, because a desk whose clock is more than a day behind takes no new market lists until the clock
  is set right.
* Bad, because letting go of a far kept time opens one read to a replay of an older genuine list.

### Confirmation

* `crates/desk-core/tests/market_clock.rs`:
  * an index or withdrawn list a day ahead is refused, naming both times, while the copy read before
    serves and the kept time is not raised;
  * one minutes ahead reads;
  * with no copy, nothing is listed;
  * a far kept time is let go and replaced.
* `crates/desk-core/tests/market_withdrawn.rs`:
  * a withdrawn app named with its reason and kept version, at every read;
  * no longer named once it goes back or another version installs;
  * no kept version, no `previous`.
* `packages/runtime/src/market-withdrawn.test.ts`:
  * one warning per app and version, with Go back only when a version is kept;
  * the store across starts, and forgetting;
  * Korean;
  * a failing store.
* `packages/runtime/src/market-watch.test.ts`: told with update notices off and in safe mode.
* `packages/runtime/src/settings-ui/market-problems.test.ts`:
  * each market's host and what it said, above the list;
  * shown with an empty list too, and nothing when there are none;
  * Korean, long words.

## More Information

Spec change, additive (`specs/bridge/v0/market.schema.json`):
* `MarketWithdrawn`;
* `MarketListResult.withdrawn`.
