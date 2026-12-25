---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# Eris reaches for an installed app, then an official one, then the market, then making one

Builds on [ADR 0807](0807-eris-makes-apps-and-sketches-with-the-desks-own-tools.md) (Eris makes
apps), [ADR 0839](0839-eris-offers-a-market-app-through-the-review-and-uses-it-in-the-same-turn.md)
(the market's review), [ADR 0867](0867-eris-offers-a-missing-official-app-only-for-the-persons-own-words.md)
(the official candidates) and [ADR 0901](0901-an-official-app-the-person-asked-for-installs-at-once-with-undo.md)
(an official app installs at once).

## Context and Problem Statement

A person asks Eris for something the desk can do in four ways: an installed app's command, an
official app the desk offers (ADR 0867, installed at once since ADR 0901), an app from the market
(reviewed once, ADR 0839), or an app she makes (ADR 0807). Nothing said which comes first. Each
tool described itself alone, so a brain could make an app for what an installed app already does,
or go to the market for what an installed command answers. And since ADR 0901, a person who
says "도커 컨테이너 보는 앱 만들어 줘" (make me an app that shows my docker containers) could get
Docker installed at once, the opposite of what they asked. Where is the order written, and how do
the person's own words override it?

## Decision Drivers

* One order, written once, read by every brain the same way, on every tool it concerns
* The person's explicit words win over the order, and the at-once install never goes against them
* Deterministic: no model decides whether the words asked to make or to search
* A tool's description stays within the registration contract (1000 characters,
  `specs/bridge/v0/cmd.schema.json`)

## Considered Options

* The order in the runtime, at the end of the three tools' descriptions, and the overriding words in
  the core
* The order in the core, added to the tools a turn offers
* The order in Eris's persona
* Each tool saying its own part of the order

## Decision Outcome

Chosen option: "The order in the runtime, at the end of the three tools' descriptions, and the
overriding words in the core".

* **The order.** `packages/runtime/src/policies/app-order.ts` holds one sentence, `ORDER`: an
  installed app's command first, then the official app `desk.market.install` offers, then
  `desk.market.search`, then `desk.eris.app.make`; the person's own words come first: asked to make
  an app, she makes it; asked to look in the market, she searches it. The descriptions of
  `desk.eris.app.make`, `desk.market.search` and `desk.market.install` each end with it, and no
  other runtime source holds its words (`app-order.test.ts`). A brain that finds one of the three
  through `desk_tools` reads the order there too.
* **Room for it.** The make and sketch tools said what a page may use (the design tokens, the kit's
  classes, `desk.load` and `desk.save`, no network) in their descriptions, which left the make tool
  104 characters under the limit, too few for the order's 270 (896 + 271 = 1167); the make tool is 637
  now, the sketch tool 395. That text now describes the `html` argument, where the answer parts
  already are; both descriptions say that `html` tells what a page may use.
* **The person's words, in the core.** `crates/desk-core/src/official_tools/order.rs` reads the
  person's own words of the turn (ADR 0867) in the six languages the desk speaks:
  * Asked to make an app ("앱 만들어 줘", "make me an app that…", "アプリを作って", "帮我做一个应用",
    "fais-moi une appli", "bau mir eine App"): the turn offers no official app, so an install of an
    `endue.` id is refused as any id the words did not bring, and nothing installs at once. "Make"
    counts only with an app word next to it (app, tool, tracker, widget; 앱, 프로그램, 도구, 툴,
    트래커, 위젯 and their like), so "사진을 흑백으로 만들어 줘", "make a collection of requests" or
    "Build a Docker image of this app" change nothing.
  * Asked to look in the market ("마켓에서 찾아 줘", "find it in the market", "in the app store"):
    the turn offers no official app either, and the gate lets an official app she installs from her
    search through to the runtime, where it gets the card and the review of Settings › Market as a
    market app does (ADR 0839). The desk's own `desk.` ids stay refused. The words "store" or
    "market" alone ("store this note", "the stock markets") are not the market.
  * Making wins over the market when a line says both ("마켓에 없으면 앱 하나 만들어 줘").
  * The measurement of the candidates (`Core::official_scores`) answers none for such a line, as the
    turn does; no line of ADR 0867's two sets is one, so its tables do not move.

### Consequences

* Good, because every brain reads the same order on each tool it concerns, from one sentence.
* Good, because the at-once install of ADR 0901 cannot answer "make me an app" with an install, and a
  search the person asked for ends in their review, not in an install they did not ask for.
* Bad, because three descriptions carry the same 270 characters, which a turn that offers all three
  pays for three times.
* Bad, because the words are lists: a way of asking to make an app or to search the market that the
  lists do not hold falls back to the order and the descriptions, and a turn with "the market" for a
  stock market offers no official app.
* Neutral: a brain can still go against the order inside what the gate allows; the order is what it
  is told, the two overrides are what the desk holds.

## Pros and Cons of the Options

### The order in the core, added to the tools a turn offers

* Good, because there is no limit to a turn's tool descriptions.
* Bad, because a tool found through `desk_tools` or run through desk-run carries the registry's
  description, without it.

### The order in Eris's persona

* Good, because it is said once per turn.
* Bad, because it sits apart from the tools it concerns, and a brain picking among tools reads their
  descriptions.

### Each tool saying its own part of the order

* Good, because each says only what concerns it.
* Bad, because the order would be written three times and drift.

## More Information

Issue #1932. Tests: `packages/runtime/src/policies/app-order.test.ts`; the unit tests of
`crates/desk-core/src/official_tools/order.rs`; `crates/desk-core/tests/official_order.rs`; the
errand desk's market descriptions against the runtime's in `crates/desk-core/tests/errands_offered.rs`.
