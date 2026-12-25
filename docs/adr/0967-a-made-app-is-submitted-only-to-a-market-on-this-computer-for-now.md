---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A made app is submitted only to a market on this computer, for now

Builds on [ADR 0961](0961-a-made-app-leaves-the-desk-as-a-bundle-only-after-its-trial.md) (the bundle,
the publishing id, the digest tried and the private list), [ADR 0958](0958-the-desk-opens-an-apps-page-before-the-person-installs-it.md)
(the trial and its picture) and [ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md)
(a signed market, the only way code reaches another desk). The submission is `specs/market/v0`
MarketSubmission; the market's answer is MarketSubmissionResult.

## Context and Problem Statement

ADR 0961 packs an app made on the desk into a `.desk-app` a market can review, and leaves the file
with the person. The next step is to hand it to a market: send the bundle, with what the trial saw,
and hear whether the market took it. No market of endue's takes submissions yet, and who reviews
apps from outside developers is not decided. What does the desk send, where may it send it now, and
how does a test show the whole path from one desk to another without the production market?

## Decision Drivers

* Nothing in this change may reach the production market, or any market off this computer.
* What is sent is what the person looked at and what the trial opened, byte for byte.
* Another desk still gets code only through a market, after its checks and its signature.
* The test of the whole path runs on one computer, with keys made for the run.
* A person on a release gets nothing they cannot use; the command line works everywhere.

## Considered Options

* app.submit in the core, to a market on this computer only, checked by resolved address
* Let the runtime post the bundle with the bridge's net.fetch
* Submit to any https market, the production one included, behind a setting

## Decision Outcome

Chosen option: "app.submit in the core, to a market on this computer only, checked by resolved
address", because the core already packs and checks the bundle, and only the core can hold the
request to an address rule that a name, a proxy or a redirect cannot get around.

* **The same bundle, from one reading.** app.submit packs the app again with every check of
  app.export: the files the trial opened (their digest, `tried`), a trial the core ran of them, the
  publishing id, the key shapes and the market's bundle reader. It also takes the `sha256` app.export
  answered. The person looked at that bundle and its list of what looks private, and the core refuses
  when the bundle it packs is not that one. The runtime's `desk.apps.submit` reads, tries and
  exports, and sends nothing while something looks private until the caller says `yes`.
* **Only this computer.** The market is an http or https address ending in `/`; the core posts
  `<market>submissions`. Before the app is read, every address the host resolves to must be
  loopback: 127.0.0.0/8, `::1`, or 127.0.0.0/8 written as an IPv4-mapped IPv6 address. desk-sys's
  `fetch_loopback` resolves the name, refuses any other answer and connects through a resolver that
  refuses the same, so a name cannot lead elsewhere between the check and the connection. It uses no
  proxy, since a proxy would take the request off the computer, and follows no redirect: a 3xx is
  the market's failure, said as such. `localhost` is on this computer because it resolves there, not
  because of its name.
* **What is sent.** A MarketSubmission: the bundle's text, its sha256, the digest tried, the trial's
  report and picture with its size, and the desk's version. The trial is for the reviewer: a market
  runs its own checks and never takes the desk's report as its verdict.
* **What comes back.** A MarketSubmissionResult with status 200: `listed` (the market's index lists
  it), `held` (it waits for the market's review) or `refused` with reasons. A refusal is an answer,
  not an error, so the caller shows the market's words. Another status, a body of another shape, a
  refusal without reasons, or an answer for another id or sha256 is the market's failure. The core
  reads at most 64 KiB of the answer and keeps 20 reasons of 500 characters at most.
* **The local market lives in the test code.** `crates/desk-core/tests/common/local_market.rs` is an
  HTTP server on a loopback address. It checks a submission (its shape, the bundle's sha256, the
  bundle as a desk reads it, the publishing id, a PNG of the trial and the trial's report), lists it,
  and signs its index and withdrawn list with a key made for the run. The headline test: desk A
  exports and submits, the local market checks and signs, and desk B installs. Desk B trusts that
  key alone; a desk that trusts another installs nothing from it. No key, address or market of
  endue's is in the change.
* **The person's command, and a developer's buttons.** `endue app submit <app> <id> [--market
  <url>] [--yes]` works in every build. Without `--market` it sends to the market the setting
  `desk.market.submit` names (empty by default, and only the person sets it). In Settings › Apps a
  made app's page shows Export… and Submit… only in a development build, and only while that
  setting names a market on this computer. A person on a release sees neither. The publishing id is
  asked as publisher and name, the name filled in from the app and the publisher left empty. Export…
  lists what looks private and saves where the person picks; Submit… lists it before it sends.
* **No new way in.** Installing an unsigned file stays the developer path it is (`DESK_DEV_APPS`).
  The file Export… saves is for a market's review, and no desk opens it.

### The picture

The picture sent is the trial's, as ADR 0961 keeps it: the page in the shell's off-screen browser
with an empty store, every permission refused and the pretend desk, never a window of the person's.

### Consequences

* Good, because the whole path, from one desk through a market's checks and signature to another
  desk, is tested on one computer with nothing of endue's production in it.
* Good, because the address rule holds against a name that resolves elsewhere, a proxy and a
  redirect, and is said before the app is read.
* Good, because the market gets the digest tried and can hold its own trial to the same files.
* Bad, because no person can submit to a real market yet: opening one is a decision of its own
  (who reviews, how people report an app), which this change leaves open.
* Bad, because a market on another machine of the developer's own network is refused too. A
  developer runs the market where the desk runs.
* Bad, because the trial is kept only while the desk runs: a submission after a restart tries the
  page again.

### Confirmation

* `crates/desk-core/tests/app_submit.rs` covers the core:
  * Desk A exports and submits to the local market, which receives one POST with the bundle looked
    at, the digest tried, the trial's report and picture. It lists the app, and desk B installs it.
    A desk that trusts another key does not.
  * Markets at 203.0.113.9, 10.0.0.1, 2001:db8::1 and 0.0.0.0 are refused before the app is read.
    So are addresses that are not a market's.
  * `[::1]` is on this computer.
  * A redirect is not followed, and the market saw one request.
  * Each of these is refused, and nothing is sent: another sha256, files changed after the trial,
    files never tried, a key shape, and a caller without app:manage.
  * A refusal comes back with its reasons, and nothing is listed.
  * Status 500, a body that is not a result, an answer for another bundle and a refusal without
    reasons are the market's failure. A `held` answer comes back as it is.
* Unit tests:
  * `core_app_submit.rs`: the answer rules and the market's address.
  * `desk-sys` `net/loopback.rs`: which addresses are loopback, and that a name with any other
    answer is refused. Addresses elsewhere are refused before they are connected to, and a redirect
    comes back as it is.
* `packages/runtime/src/eris-make/submit.test.ts` covers the runtime command:
  * the digest and sha256 sent;
  * nothing sent without `yes` while something looks private;
  * the market named, or else the setting's;
  * the person's callers only.
* `crates/desk-cli/tests/app_submit.rs` covers the CLI: the answer printed, the private list and
  `--yes`, a refusal's reasons with exit 1, and the flags.
* `packages/runtime/src/settings-ui/apps-publish.test.ts` covers Settings:
  * the buttons only for a made app, in a development build, with a market on this computer;
  * the publisher asked and the name filled in;
  * the private list, the save where the person picks, and Submit anyway;
  * the market's answer and its reasons, in Korean too.

## Pros and Cons of the Options

### Let the runtime post the bundle with net.fetch

* Good, because the core would not change.
* Bad, because the runtime would send bytes it read earlier, not the bundle the core packs and checks.
* Bad, because net.fetch follows redirects and proxies, and checks hosts by name, not by address.

### Submit to any https market behind a setting

* Good, because a developer could try a market of their own on another machine.
* Bad, because one setting would stand between a person's app and the production market, before
  anyone decided who reviews what it receives.

## More Information

Outside developers, who reviews submissions and how people report an app are a proposal of their own,
not decided here. A market's own server would re-run the same checks on what it receives: the
bundle reader, the id rules, the private shapes and the trial on the digest it was given.
