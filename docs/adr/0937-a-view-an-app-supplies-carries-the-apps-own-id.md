---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A view an app supplies carries the app's own id

Amends [ADR 0032](0032-items-views-and-connectors.md) (view apps) and
[ADR 0103](0103-universal-views-are-the-one-view-language.md) (universal views). Follows
[ADR 0936](0936-an-undo-names-the-apps-own-command.md) (what an app names is its own).

## Context and Problem Statement

A `view` or `pack` app supplies views: its inline `view` and its `views` files. The core lists each
under its own id, gives an id to the first app in `app.list` order that supplies it, and lets the
person's file of that id shadow them all. Nothing tied a supplied view's id to the app. Everywhere
else an app names only what is its own: its commands, settings, themes, profiles and palette
providers, its undo (ADR 0936). A view under another id could stand in for one the person expects
from another app.

## Decision Drivers

* One rule for everything an app contributes: its own id, or one under it
* Every view app in this repository, its views market and its examples keeps working
* A view left out says why, as any other view the core cannot take

## Considered Options

* Leave out a supplied view whose id is not the app's id or one under it, and report it
* Keep any id, and only let built-in apps win an id
* Rename a supplied view under the app's id when it is not

## Decision Outcome

Chosen option: "Leave out a supplied view whose id is not the app's id or one under it, and report
it", because it is the rule the rest of the manifest follows and it changes nothing for the views
that exist.

* `read_app_views` (`crates/desk-core/src/core_app_views.rs`) takes a view only when its id is the
  app's id or starts with the app's id and a dot. Another view is left out, and `view_problems`
  says `<app>: <file>: view <id> is left out: <app> supplies views under its own id (<app> or
  <app>.*)`. The app stays ready, and its other views count.
* The built-in apps (`desk.item`, `desk.today`, `endue.chat-digest`), `market/views`
  (`market.week-ahead`, `market.review-queue`) and `examples/app-hello-view` all supply views under
  their own ids.
* `specs/app/v0/README.md` says so in the `view`, `views` row. No schema change.
* Two apps can still supply one id when one app's id is under the other's (`example.board` and
  `example.board.b` both own `example.board.b`); the first in `app.list` order keeps it, as before.

### Consequences

* Good, because a supplied view can no longer stand in for another app's or a built-in's.
* Good, because nothing that exists changes.
* Neutral, because desks before this one take any id; a bundle that keeps to the rule reads the same
  on both.
* Neutral, because who a supplied view's sources and actions run as is a separate question, left
  for its own change.

### Confirmation

`crates/desk-core/tests/app_views.rs`: an app supplying views under `desk.today`, `example.board`
(beside `example.boards`) and, inline, `example.notes` (from `example.loose`) has each left out and
named with its file, while its view under its own id is listed and opened; the built-in apps list
their views with no problem; the older tests keep their meaning with fixtures under their apps' own
ids.

## Pros and Cons of the Options

### Keep any id, and only let built-in apps win an id

* Good, because no third-party view app could ever be refused
* Bad, because one outside app could still take an id another outside app or the person expects

### Rename a supplied view under the app's id when it is not

* Good, because the view would still show
* Bad, because anything that opens it by its written id would find nothing, without a word why
