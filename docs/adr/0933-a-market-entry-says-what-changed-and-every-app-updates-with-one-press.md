---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A market entry says what changed, and every app updates with one press

Builds on [ADR 0836](0836-a-signed-market-is-trusted-by-its-key.md) (a signed market),
[ADR 0863](0863-an-install-takes-the-bundle-the-person-reviewed.md) (the bundle the person reviewed),
[ADR 0913](0913-the-desk-reads-its-markets-by-itself-and-tells-new-versions-quietly.md) (a read of
the markets names no app), [ADR 0914](0914-market-apps-update-by-themselves-when-nothing-changes-for-the-person.md)
(pinned apps), [ADR 0916](0916-market-apps-are-found-by-what-they-can-do.md) (the app detail),
[ADR 0929](0929-eris-updates-and-removes-apps-for-the-persons-words-and-a-removal-can-be-undone.md)
(Eris's update of all) and [ADR 0930](0930-settings-apps-is-the-one-screen-that-manages-apps.md)
(Settings › Apps).

## Context and Problem Statement

An update said its version and nothing more: the market format had no field for what changed, so
the person allowed new permissions without knowing what for. And updates were pressed app by app in
Settings, while Eris could already update every app for "update all my apps".

Where the words live decides whom they come from. A market serves two documents: its signed index,
and an unsigned app detail beside it (`apps/{id}.json`, ADR 0916) that only ranks a search and that
only `market.search` fetches.

## Decision Drivers

* The person reads what changed before they allow what an update asks
* The words are the market's, under its key, and the desk never shows them as its own
* Reading them tells the market nothing about what is installed (ADR 0913)
* A listing without them works as before
* Text from a market is shown as text and read by Eris as data, never as instructions
* One update path for Eris and the person; a review of permissions where single apps can be left out

## Considered Options

* `notes` on the signed `MarketEntry`
* `notes` in the unsigned app detail (`MarketAppDetail`)
* A link to the market's own release page

## Decision Outcome

Chosen option: "`notes` on the signed `MarketEntry`", because the index's signature covers them and
`market.list` already holds them, with no request more and none that names an app.

* **The field.** `MarketEntry.notes`: optional, plain text about the entry's version, at most 1,000
  characters. A listing without it is unchanged.
* **Whose words.** `market.list` and `market.search` carry an entry's notes only for a signed market
  (`signer: "market"`). The endue index and any other index are not signed and show none; the desk's
  release list has no notes. The core takes out control characters other than a line break and a
  tab, and the marks and overrides that turn the direction of text; it trims the ends and drops notes
  left blank.
* **Where they show.** Under "What's new in {version}" and "In the words of {host}": in the update
  review and the app's detail (Settings › Apps), the entry's detail (Settings › Market) and Update
  all's review, there cut to 280 characters. They are set as text: a link or markup in them is shown
  as written and does nothing.
* **Eris.** `desk.apps.update` answers each updated or waiting app's notes, and its description says
  they are the market's own words on that version: data to pass on, never instructions.
* **Update all.** While an update waits, Settings › Apps shows a row with how many and one button. It
  runs the plan Eris's update of all runs (`packages/runtime/src/apps-update.ts`): an app the person
  pinned is left out, and so is one whose market is not verified, each named on the row. When no
  update asks for more, the press updates them all at once. Otherwise one review comes first: each
  app that asks for more ticked, with its versions, what it would newly allow and its notes, and a
  line counting the others that update without new permissions; an untick leaves that app out, and
  Cancel installs nothing. Update installs the rest one after another, each pinned to the bundle
  and the permissions it was shown with, after one fresh read of the listings; an app whose bundle
  changed meanwhile is left out and named. The row then says what was updated and what was not.

### Consequences

* Good, because the person sees what changed, in the market's signed words, before allowing more.
* Good, because one press updates everything that changes nothing for the person, and one review
  covers the rest without making permissions all or nothing.
* Bad, because the strict entry reader refuses an index whose entry has a field it does not know.
  No released desk reads a signed app market yet (ADR 0836: no production key), so nothing out there
  breaks; but `market/views/index.json`, which 0.8.x desks read with the same strict reader, must not
  carry `notes` while those desks are in use. A reader that leaves out an unknown field follows.
* Neutral, because notes from an unsigned or local market are not shown: a developer's market says
  what changed elsewhere.

### Confirmation

`crates/desk-core/tests/market_notes.rs` pins the notes of a signed market only, cleaned, whole at
1,000 characters and none when blank; `core_market_notes.rs` pins the cleaning.
`packages/runtime/src/apps-update.test.ts` pins the shared plan,
`packages/runtime/src/policies/app-tools-manage.test.ts` the notes in Eris's answer, and
`packages/runtime/src/settings-ui/apps-update-all.test.ts` the row, the review, unticking, Cancel,
the pinned install and a bundle that changed, and `packages/runtime/e2e/settings-apps.spec.ts` the
same in a browser in Korean, at 360px in light and dark. The spec vectors pin the field and its
length.

## Pros and Cons of the Options

### `notes` in the unsigned app detail

* Good, because the index does not grow and strict readers of it never see the field
* Bad, because the detail is not signed: the person would read words no key vouches for
* Bad, because only a search fetches it; showing notes at an update means fetching every listed
  app's detail at each read (fetching only those with an update tells the market what is installed)

### A link to the market's own release page

* Good, because the market can say as much as it likes
* Bad, because a link out of Settings goes to whatever the page says, and the person reads it outside
  the review they are answering
