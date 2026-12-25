# endue market v0

One market format for every kind a desk installs (ADR 0107): themes, design systems, views, packs and
apps. It generalises the theme market (ADR 0060, `specs/app/v0/theme-index.schema.json`), which
keeps serving themes and design systems as it does. v0 may break on any minor release (ADR 0004).

| Definition | What it is |
| --- | --- |
| `MarketIndex` | A market's `index.json`: `format: desk-market-index/1` and its `entries`, each id once |
| `MarketEntry` | `id`, `kind`, `name`, `version`, `description`, `publisher`, `license` (SPDX), `tags`, `url` (relative to the index, or https), `sha256` and `size` of the bundle, `permissions` it asks, `notes` on what changed (plain text, 1,000 characters at most, shown only for a signed market), `engines.desk` (`>=0.1.0`), `needs`: the fields a desk must read to offer it |
| `MarketKind` | `theme`, `design-system`, `view`, `pack` (ADR 0108: its nested apps come with it) or `app` (anything that runs code) |
| `AppBundle` | A `.desk-app`: JSON, 16 MiB at most, `format: desk-app/1`, the `manifest` and every other file of the folder base64 by its path (`BundleFiles`, no dot files), 500 files at most |
| `MarketAppDetail` | A market's `apps/{id}.json` beside its index (ADR 0916): the app's `id` and `commands_list`, the commands its bundle gives agents (`MarketAppCommand`: `id` under the app's id, `title`, `description`, `titles` by language), 64 at most; other fields are the market's own. Not signed: it ranks `market.search`, never trusts or installs |
| `OfficialBundle` | An official app of the desk's own release (ADR 0861): `AppBundle`'s shape with up to 2,000 files, taken only from the release's signed list (`specs/update/v0`), never from a market |
| `MarketSubmission` | An app sent to a market for its review (ADR 0967): `format: desk-submission/1`, the `.desk-app`'s text as `bundle`, its `sha256`, the digest of the files the desk's trial opened (`tried`), what the trial saw (`trial`: the page's report, its picture as a PNG and its size) and the desk's version |
| `MarketSubmissionResult` | A market's answer: `state` listed, held (for its review) or refused; `id`, `version` and `sha256` as it read the bundle; `reasons` for a refusal, plain text. Other fields are the market's own |

- A desk reads the indexes the setting `desk.market.indexes` lists (default: this repository's
  `market/views/index.json`), and lists the theme markets' themes and design systems with them; the
  first index that lists an id wins.
- The endue index is what `https://raw.githubusercontent.com/endue-ai/endue/main/market/` serves. Code
  (`app`) installs from it only; anything from another index is shown as not verified (signatures
  later, ADR 0005).
- Before an install the desk shows the permissions the entry asks that the installed version was not
  given (`added`); `app.install` needs every one accepted, and grants them. A bundle whose bytes do
  not match `sha256` and `size`, or whose manifest is not the entry's id, version and kind, is refused.
- An install is recorded in apps.lock as `url:<bundle URL>`.
- No market installs an id under the desk's own names (`endue.`, `desk.`, ADR 0843); only the official
  list of the desk's own release does, as `market.list` entries whose market is the list's URL (ADR 0861).

## How a desk reads an index

A desk reads an index entry by entry (ADR 0934), so an index can grow without emptying the market on
desks that came before it:

- A field it does not know is ignored, on the index and on an entry. A market may add its own.
- An entry it cannot read (it fails `MarketEntry`, say a kind, a permission or a URL it does not
  know) is left out alone, and `market.list` names it in `problems`. The other entries are listed.
- An entry whose `needs` names a field the desk does not read is left out the same way. A field a
  desk must not ignore, because offering the entry without it would be unsafe, goes in `needs`.
- The rest stays as strict as ever. Another `format`, more than 1,000 entries, or a signed market's
  signature or dates wrong (ADR 0836, ADR 0915) refuse the whole index. A `sha256`, `size` or `url`
  that fails its definition leaves its entry out, and a bundle that does not match its entry, or
  whose manifest fails, refuses the install.

The schema describes what a market writes (`additionalProperties: false`), so a market checks its
index against it; ignoring what it does not know is the reader's rule. Desks 0.8.1 and older read an
index as one strict document: one field they do not know refuses the whole market. This
repository's `market/views` keeps to what they read while they are served
(`scripts/market-compat.test.mjs`).

## Submitting an app

A desk sends an app made on it with `POST <market>submissions`, a MarketSubmission as JSON
(`app.submit`, ADR 0967). The market answers status 200 with a MarketSubmissionResult; a refusal is
an answer with its reasons. It is a market's own to check what it receives (the bundle as a desk
reads it, the publishing id, the trial again on the digest given) and to sign its index after.

- For now a desk sends only to a market on this computer: every address its host resolves to is a
  loopback one. It uses no proxy and follows no redirect.
- A desk sends the bundle the person looked at, whose sha256 they saw, and the files its trial opened.
- No market of endue's takes submissions yet. The tests' market is in `crates/desk-core/tests/common/
  local_market.rs`, with a signing key made for each run.

`vectors/` holds valid and invalid indexes, entries, bundles and submissions.
