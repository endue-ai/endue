---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# The desk reads its markets by itself and tells new versions quietly

Builds on [ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md) (a signed
market's index and withdrawn list), [ADR 0912](0912-a-market-app-keeps-the-version-an-update-replaced-to-go-back-to.md)
(going back after a bad update) and the desk's own updater schedule (`crates/desk-update/src/schedule.rs`).

## Context and Problem Statement

A market app's new version reached a desk only when the person opened Settings › Market, and nothing
told them that one existed. A signed market's withdrawn list was read at the same moment only, so a
version its market withdrew kept running until then.

Reading a market on a timer raises a privacy question. A desk that asks "is there something newer
than Clock 1.0.0?" tells the market which apps it has. How does a desk learn of new versions and
withdrawals without telling anyone what it runs, and say so without being in the way?

## Decision Drivers

* A market never learns which apps a desk has
* A withdrawn version stops soon, not when the person happens to open Settings
* Desks do not all arrive at a market at once
* One quiet word per new version, never a repeat, and a way to turn it off
* The same reads serve the automatic updates planned next

## Considered Options

* The runtime calls `market.list` on the updater's schedule and compares versions on the desk
* Ask each market about the installed apps (a query per app, or one request listing them)
* Read only when Settings › Market opens, as before

## Decision Outcome

Chosen option: "`market.list` on the updater's schedule". It fetches each market's own index and
withdrawn list by their fixed URLs, the same files whatever is installed. All comparing happens on
the desk. Asking per app would tell the market what the desk runs. Waiting for Settings leaves a
withdrawn version running.

* **When.** 30 s after start, then every four hours spread ± 10 %, and after a failed read 1, 5 and
  30 minutes before the four hours again: the desk updater's schedule (`market-watch.ts`).
* **What is read.** `market.list` as Settings › Market calls it: the signed indexes and their
  withdrawn lists, the theme markets and the desk's release list. Its withdrawn list turns a withdrawn
  version off at that read (ADR 0836).
* **What is told.** A market app whose listing says `update` and that the desk could install now. The
  notice leaves out:
  * official apps, which follow the release list;
  * an entry with `needs`;
  * unverified code;
  * the version an app went back from, which the core lists as installed (ADR 0912).

  One info notice names up to three apps and how many more, says nothing installs until the person
  chooses, and offers Show (`desk.market.open`).
* **Once.** The versions told are kept in the store (`market.updates.told`, as `id@version`): a later
  read or a restart does not tell them again, and a newer version is told. A version stays told while
  its app is not listed, so a market that did not answer does not bring it back.
* **Off.** `desk.market.update-notices` (on by default, declared by `desk.market`) is a checkbox in
  Settings › Market. Off, and in safe mode, nothing is told, but the reads go on: the withdrawn list
  protects the desk whether the person wants the word or not.

### Consequences

* Good, because the markets learn nothing about what a desk runs, and a test in the core checks the
  URLs a read fetches (`crates/desk-core/tests/market_watch.rs`).
* Good, because a withdrawn version stops within hours of its market withdrawing it.
* Good, because the person hears of a new version once, without opening Settings.
* Bad, because every desk fetches every index every four hours, whatever it has installed. Indexes are
  small, and a signed market's last good copy serves while it is away.
* Neutral, because themes, design systems and views are not told: Settings › Market still shows their
  updates.

### Confirmation

* `packages/runtime/src/market-watch.test.ts`:
  * the schedule and its spread;
  * one notice per new version, across a restart;
  * what is counted, three names and more;
  * safe mode and the setting, Korean, a failing store, disposing.
* `packages/runtime/src/settings-ui/market-notices-row.test.ts`: the checkbox, in every language.
* `crates/desk-core/tests/market_watch.rs`: a read fetches only the market's own files, the same
  whatever is installed.
* `packages/runtime/e2e/market.spec.ts`: the checkbox is on, and off stays off.

## More Information

No spec change: `market.list` already answers what the watch needs.
