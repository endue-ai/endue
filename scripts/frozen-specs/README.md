# The schemas of a desk tag, frozen once

`desk-<version>/specs/` holds schemas of the desk tag `v<version>`, copied byte for byte
(`git show v<version>:<path>`), laid out as that tag's `specs/`. Two checks read this checkout's
output by them, as a desk of that version would (#2000):

- `scripts/market-compat.test.mjs`: this repository's markets, `market/views`, `market/themes` and
  `market/design-systems` (`MarketIndex`, `AppBundle`, `ThemeIndex`, `ThemeBundle`; #1987, ADR 0934).
  Desks up to 0.8.1 read an index as one strict document: one field they do not know, on the index
  or on an entry, and the whole market is refused.
- `scripts/release-apps-compat.test.mjs`: the release this checkout would cut, `release.json` and
  every official bundle (`ReleaseManifest`, `OfficialBundle`, `Permission`; #1979, ADR 0939). Its
  version is the official list's `carryFrom`; what each app held at that tag is beside it, in
  `scripts/release-apps-compat/`.

`scripts/frozen-specs.mjs` loads a version's schemas and names the definitions each check reads
(`READS`). `scripts/frozen-specs.test.mjs` fails when a folder misses a schema another one refers to,
or holds one neither check reads.

Never edit these files. To serve a later desk, copy that tag's schemas into a folder of their own
with what the checks read and what it refers to, point the checks at it, and remove the old folder
once no check names it.
