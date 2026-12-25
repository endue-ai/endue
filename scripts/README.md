# scripts

Scripts that `justfile` recipes call (codegen, sign, release). Run them through `just`, not directly.
`justfile.test.mjs` dry-runs `just dev`: it must load the `DESK_DEV_APPS` folder, else app-hello-ui.

`docs-i18n.mjs` checks that each user-facing document has its ja, zh, fr, de and ko translations under
`docs/i18n/<lang>/`, linked both ways; its test runs with the other script tests in `just test-unit`.

`e2e.mjs` runs Playwright for `just test-e2e` and `just perf-opening` (ADR 0018, ADR 0144): headless
Chromium natively on every OS, four workers or, with room, eight (`e2e/plan.mjs`, ADR 0938), holding a
run lease outside CI (`e2e/lease.mjs`). `e2e/guard.mjs` runs inside both Playwright configs and on macOS refuses a run the
runner did not start, and an agent's headed, UI or debug run. `doctor.mjs` (`just doctor`) recognises a login session that
macOS has ended; `agent-hook.mjs` is the Claude Code and Codex hook (`.claude/settings.json`,
`.codex/hooks.json`) that blocks direct Playwright commands and, through `public-text.mjs`, publishing
private information. Their tests run in `just test-unit`.

`vendor-xterm.mjs` (`just vendor-terminal`) copies the terminal app's emulator, xterm.js and its
addons, from the pinned npm packages into `apps/terminal/ui/vendor/` (ADR 0037); its test fails
`just test-unit` when the committed copy differs. `vendor-novnc.mjs` (`just vendor-novnc`) does the same
for the Screen Sharing app's VNC client, noVNC, into `apps/screens/ui/vendor/novnc/` (ADR 0133).

`verify.mjs` (`just verify`) runs what a change needs of `just check`, `just test`, `just check-shell` and
`just check-targets` side by side (ADR 0946). `verify/plan.mjs` holds what each of them reads,
`verify/tracks.mjs` which may build at once; the commands themselves are the justfile's.

`lanes.mjs` decides which Task issues may run in parallel (`just lanes`, `just task-start`), and
`worktree.sh` gives each task its own worktree (ADR 0015); `warm-target.mjs` has its first build on a Mac
begin with the dependencies compiled before (ADR 0940). `sync-rulesets.sh` applies
`.github/rulesets/*.json`; maintainers run it by hand, like `sync-labels.sh`.

`release-version.mjs`, `release-collect.mjs`, `release-manifest.mjs` and `release-publish.mjs` are the
release pipeline's steps (ADR 0054, ADR 0092): the build version of a canary, a line's candidate or its
final, each target's bundles under canonical names, `release.json`, the channel indexes and their rollout
shares, and the upload to R2 in the order that keeps every listed build whole. The `release-build`,
`canary`, `release-cut`, `release`, `release-final`, `rollout` and `rollback` workflows call them
(`docs/releasing.md`); `release-assets.mjs` names what `release-macos` attaches (ADR 0229).

`upstream/` (`upstream.just`, the workflow `public-release`, ADR 1013) hands a release from the development
repository to the public `endue-ai/endue`; its README says how. It is not part of what it hands over.

`ui-lint.mjs` (in `just check`) keeps every UI on the theme's tokens: no literal colours, fonts, text
sizes, radii or durations outside `theme: content` marks, as a ratchet over
`ui-lint-baseline/<target>.json` (`docs/design-system.md`, ADR 0056). Its test runs in `just test-unit`.

`theme-textures.mjs` draws the raster tiles the built-in showcase themes lay behind the desk: a paper tile
for `apps/theme-paper` and scanlines for `apps/theme-amber`, one per scheme, from a seeded
generator and `node:zlib` only (no downloads). Run `node scripts/theme-textures.mjs` after changing it and
commit the PNGs; its test, in `just test-unit`, checks that it draws the same bytes twice, writes valid
PNGs and that the committed tiles hold the pixels it draws.

`app-icons.swift` (`just app-icons`, macOS only) renders the desk's app icons in `desktop/desk/shell/icons/`
from the brand's `brand/endue/app-icon.svg`: the tile as it is with continuous corners, edge to edge for the
PNGs and `icon.ico`, on Apple's 824-in-1024 grid for `icon.icns`. Run it after the brand's icon changes.

`theme-market.mjs` (`just check`, ADR 0060) checks `market/themes`: an index with unique ids, each bundle
beside it with its sha256, size and licence and a valid theme app. Its test runs in `just test-unit`.

`pg-versions.mjs` (`just test-pg-versions`, ADR 0351) runs the database app's live tests against
PostgreSQL 15 to 19, each in a throwaway container (`pg-versions/server.mjs`) on a port Docker picks:
as the superuser, as a role that is not one with its own `search_path`, and over TLS with a client
certificate made for the run (`pg-versions/certs.mjs`). Its unit test runs in `just test-unit`.
