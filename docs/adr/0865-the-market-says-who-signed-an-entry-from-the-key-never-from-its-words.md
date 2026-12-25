---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# The market says who signed an entry from the key, never from its words

Builds on [ADR 0863](0863-a-listing-names-the-key-that-checked-it-and-an-install-takes-the-reviewed-bundle.md)
(`signer`, `groups` and the install pin), [ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md)
(a signed market's index), [ADR 0839](0839-eris-offers-a-market-app-through-the-review-and-uses-it-in-the-same-turn.md)
(Eris's install through the review) and [ADR 0107](0107-one-market-format-for-every-kind.md) (one
market, the review before an install). Changes none of them.

## Context and Problem Statement

Settings › Market drew each entry as a row with a "Verified" or "Not verified" badge from `verified`
and, beside it, `entry.publisher`. `verified` does not say whether a key or a URL made it so, and the
publisher is a string the index writes: an entry named "endue official Docker", or a signed market's
entry whose publisher is "endue official", read as official as much as the desk's own release. Since
ADR 0863 `market.list` says which kind of key checked an entry (`signer`) and the release's bundle
groups (`groups`), and `app.install` takes the bundle the person reviewed (`sha256`), but nothing a
person sees used them. There was no detail of an entry before its install, no group, and the review
sent no pin. What does a person read as "official", where do they see an entry before installing it,
and which bundle does the review install?

## Decision Drivers

* What a person reads as "official" is a trust decision: it follows the key the desk checked
* An entry's words (name, publisher, description, tags) and its market's URL cannot make it official
* An install puts on the desk the bundle the person reviewed, or nothing
* One place shows an app before its install, beside the review it leads to

## Considered Options

* One signer line per entry read from `signer` and `verified`, a detail in Settings, groups from
  release listings only, and the review pinning the bundle it showed
* Keep the badge and add an "official" mark when `signer` is `release`
* The detail in the launcher's "Get more apps"

## Decision Outcome

Chosen option: "one signer line from the key, a detail in Settings, groups from the release, a pinned
review".

* The signer line replaces the badge, on every kind's row and in the detail, as one of four:
  "endue official" when `signer` is `release`; "“{publisher}” · signed by {market host}" when it is
  `market`, the publisher in quotation marks because the market's key vouches for its index, not a
  publisher's key (ADR 0836); "From the endue index" for a verified entry no key signed; "Not
  verified · {host}" otherwise. Only `signer: "release"` draws the official words: never
  `entry.name`, `entry.publisher`, `entry.description`, `entry.tags`, the market's URL or `verified`
  alone. Whatever the index wrote is set as text, never as markup (`market-signer.ts`). The quoted
  publisher loses its own quotation marks, the line's separator and every character that is not
  drawn (direction overrides among them) and is cut at 60 characters, so its words cannot close the
  quotation and write "endue official" after it.
* A press on an entry's name opens its detail in the panel (`market-detail.ts`): name, signer line,
  version, size in MB (one decimal, 1 MB = 1,000,000 bytes, in the desk's number format), licence,
  the description under "From the publisher" for what the release did not sign and without a heading
  for an official app, the release's groups it is in, and what installing it allows in the review's
  words (`permissionText`). Its Install opens the same review as the row's, with the focus on Cancel;
  Back returns to the list, its search text kept and the focus on the name it left from.
* A bundle group is made only from listings whose `signer` is `release` (`market-groups.ts`); a
  listing without it is in no group, whatever its `groups` or `tags` say. The groups stand first in
  Apps, one row each: the group's name from the settings catalogs (`settingsUi.market.group.<id>`,
  the id's dashes read as camel case since a message id takes none, so `dev-tools` is `devTools`;
  an id the catalogs do not name shows as the id), its apps by name, each opening its detail, how many
  are installed and the size of the others. Installing a whole group came later, with one review
  (Installing a group, below).
* The review pins the bundle it showed: when it opens, from a row, a detail or Eris's
  `desk.market.install`, it keeps the listing's `entry.sha256`, and Allow (or Install) sends it as
  `app.install`'s `sha256`, even when the list was read again in between. A refusal reads as the
  row's alert, as any failed install, and the list is read again.
* `desk.market.get` opens Settings › Market at an app's detail (`{ app }`) or a group's row
  (`{ group }`), and an id the markets do not offer opens the list with a line that says so. It
  answers a run without a caller (the person) and the desk's own launcher, palette and first run
  (`endue.launcher`, `endue.palette`, `endue.onboarding`), and refuses every other caller, agents and
  routines included, before anything opens (`market-get.ts`). It has no agent description: Eris's
  way to an install stays `desk.market.install` and its review (ADR 0839). A market that is already
  open is not mounted again, so a review the person is in stays open.

### Consequences

* Good, because nothing an index writes can make an entry read as the desk's own, and a signed
  market's publisher is shown as the market's claim, not the desk's.
* Good, because a list that changes between the review and the press cannot install a bundle the
  person did not see: the core refuses it before any download (ADR 0863).
* Good, because a person sees an app's size, signer and permissions before the question, in one place.
* Neutral, because until a release lists apps no official line and no group shows on a real desk.
* Bad, because a pinned install of an entry that changed meanwhile fails and has to be reviewed
  again, where it used to install the new bundle.

## Installing a group (#1842)

A group's row has Install while any of its apps is not installed, so a person adds "Developer tools"
with one approval instead of eight reviews.

* **One review.** Install opens one review in the group's row (`market-group-review.ts`): the group's
  name; each app not installed with its name, signer line, size and what installing it allows in the
  review's words (`entry.permissions ?? added`, or "It asks for no permissions."); the apps already
  installed, listed as installed; the total size; and "Install {n} apps" and Cancel, the focus on
  Cancel. It is drawn from the listings the row reads, and only from a group made of listings whose
  `signer` is `release` (`groupsOf`).
* **What the approval covers.** When the review opens it captures, per app, the id, the market, the
  permissions it shows and its `entry.sha256`. One press approves exactly those apps, bundles and
  permissions, and nothing else; it lives as long as the panel that showed the review.
* **The comparison before a run, and the pin.** Each run (Install, or Try again) reads
  `market.list` again once, before its first app, and installs an app only when its listing is still
  there, still `signer: "release"`, still in the group, with the same `sha256` and the same
  permissions (compared as sets of serialized permissions, order not counting). Otherwise that app
  fails with "It changed since you reviewed it. Review again." and no `app.install` is called for
  it. The call sends the shown permissions as `accept` and the shown digest as `sha256`, so the core
  refuses a bundle (its pin, ADR 0863) or a wider permission that changes after the comparison. The
  list is not read again before every app: each read asks every market, so one market that answers
  slowly would hold up the whole group, and the core's own refusals already cover what changes
  during a run. An app that joined the group after the review is never installed. When the list
  cannot be read, nothing installs and every app of the run says why.
* **One app at a time.** The apps install in the review's order, as one item of the panel's queue,
  so a single app's review and a group never run two `app.install` calls at once, and Eris's
  `desk.market.install` waits for the group as it waits for one app (ADR 0839). The runtime drives
  the group with one `app.install` per app: there is no new bridge method, and each app lands, is
  recorded and is checked at start as one official app is (ADR 0861). No time limit of its own: each
  download keeps the core's stall limit.
* **Progress per app.** The row says "Installing {k} of {n}: {name}" in one status line
  (`role="status"`) that changes once per app, not on every redraw, and a bar for the bytes of the
  apps done over the total. No event in the bridge says how far one download has come, so the bar
  moves per app.
* **Stop.** Stop lets the app being installed finish (`app.install` is one call) and starts no more;
  the row says how many were installed. Closing Settings does the same; opened again, the row counts
  what is installed, as before.
* **Failures and Try again.** One failure does not stop the others and undoes nothing. At the end the
  row says "{n} apps installed", or "{k} of {n} installed" with each failed app and its reason, and
  Try again for those. Try again installs only the failed apps, with the pinned values the review
  captured and without a second review, and only while the panel that showed it is mounted; after
  the panel was closed, Install opens the review again. An app that changed fails again on Try again;
  Install beside it opens a new review.
* **`desk.market.get { group }`** opens the group's review at once when the group has an app not
  installed, so the launcher's group tile lands on it; a group with every app installed shows its
  row. It installs nothing by itself, and its caller rule is unchanged: the person and the desk's
  launcher, palette and first run; agents, routines and other apps are refused before anything opens.
* **`wait: true`** beside `group` makes `desk.market.get` answer once the review it opened is settled:
  Cancel, the end of the run its Install started (every app installed or failed, or Stop), the panel
  going away (Settings closed or another section), or another review or `desk.market.get` taking its
  place. Where no review opens (every app installed, a group the list does not hold, a list that
  could not be read) it answers once the list is drawn. Without `wait` it answers once the review is
  drawn, as before. The first run's "Get developer tools" uses it, so the walk through the
  permissions starts after the review (ADR 0809, ADR 0813, #1845).
* **`desk.market.get { apps }`** (#1848, ADR 0869), read only without `app` and `group`, answers the
  person alone (the launcher, the palette and the first run keep `{ app }` and `{ group }`). It keeps
  the ids the build's catalog lists, each once, in the catalog's order, and is refused before
  anything opens when none is left. The panel draws one more group first in Apps, "Apps you had"
  (`HAD_GROUP`, an id outside the release groups' pattern): for each id the first listing whose
  `signer` is `release` and whose kind is `app`, so a market's or an unsigned listing of the id is
  never in it, and opens its review at once with its own ask line. Its run compares as a group's
  does, membership read as "still a release listing of that id". Where the release lists none of
  the ids, a line says so and no review opens.

## More Information

`packages/runtime/src/settings-ui/market.ts` (the panel, the pin), `market-row.ts`, `market-ask.ts`,
`market-detail.ts`, `market-signer.ts`, `market-groups.ts`, `market-get.ts` and `window.ts` (where
`desk.market.get` is defined). `market-group-review.ts` and
`market-group-install.ts` (a group's review and its install run). Tests: `market.test.ts`,
`market-signer.test.ts`, `market-detail.test.ts`, `market-groups.test.ts`, `market-get.test.ts`,
`market-group-install.test.ts`. Issues #1838 and #1842.
