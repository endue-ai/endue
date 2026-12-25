# What the stepping stone's desk held

`desk-<version>/permissions.json` holds what each official app's manifest declared at the desk tag
`v<version>` (`apps/<folder>/app.json` there), by id: what a desk of that version held, which an app
leaving the installer may not exceed, or the update does not carry it. The schemas that desk reads a
release's official apps by (`release.json`, `OfficialBundle` and what they refer to) are frozen once,
for this check and the market's, in `scripts/frozen-specs/desk-<version>/` (#2000).
`scripts/release-apps-compat.test.mjs` reads the release this checkout would cut by them, and by the
checks that desk's code adds, so a change it could not read fails here instead of on people's desks
(#1979, ADR 0939).

The version is the official list's `carryFrom` (`scripts/release-apps.json`): every desk that takes
a release listing official apps is at least that version. Never edit these files. When `carryFrom`
moves, freeze the new tag's schemas under `scripts/frozen-specs/`, check the code's rules the test
names against that tag, write its `permissions.json` the same way, and remove the old folders.
