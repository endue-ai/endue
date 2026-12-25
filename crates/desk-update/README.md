# desk-update

endue reads signed upgrade paths and stages the highest compatible package, with the official apps
the desk holds, and checks it again before it installs (ADR 0054, ADR 0147, ADR 0291, ADR 0864).

## Public API

- `Updater::new(Config, Transport, Installer, Prefs)`: the state machine (idle, checking, up-to-date,
  available, downloading, staged, applying, failed). `check`, `download` and `apply` run in the
  background and answer at once; `*_now` run on the caller's thread. `start` checks by the schedule;
  `listen` hears every `Status`. `apply_on_start(version)` consumes the caller's exact-version choice;
  `official_source` its key, version, origin and transport (ADR 0861); `hold(Arc<dyn Held>)` what the
  desk holds (`HeldApp`), asked as a build downloads. The app supplies `Transport` (documents,
  artifacts with progress, `download_at_most`) and `Installer`, failing with `UpdateError`.
- `Channel::followed`: `desk.update.channel`, else the build's own (`Channel::of_version`).
- `policy::choose`: newer, for this target, `minFrom` met, inside the rollout, never a downgrade.
- `verify::verify`: minisign in the Tauri encoding, with the version an artifact was signed for.
- `stage::Stage`: `<data>/updates`, one staged build, the salt, the serials seen. `carry`: a build's
  held listed apps (`apps/<id>-<sha256>.desk-app`), its list as read and `held.json`, which outlive
  the clean-ups while it runs.
- `manifest`: `index.json` and `release.json` as `specs/update/v0` defines them, read through the
  types `just codegen` writes to `src/generated.rs`; `schedule`: 30 s, then 4 h ± 10 %, backing off.
- `official` (`RELEASE_BUCKET` beside `GITHUB_RELEASES`): `read(transport, pubkey, version)` or
  `Lookup::new(..).at(origin).read(..)` answers `Official` (`apps`, `kept`, `skipped`), the
  `desk.apps` of exactly this version's `release.json` (tag, then bucket) under the updater key;
  `Lookup::reread(&Kept)` checks again offline; `Official::download` takes a bundle whole, its sha256,
  asking for at most its size and one byte. `https::Https` (feature `https`): ureq, rustls, one agent.
- `install` (feature `install`): `Layout::of` (an `.app`, an AppImage, a `.deb`, an NSIS or MSI
  install), its targets, `install` (the `.app.tar.gz` swapped in, the AppImage renamed over, `pkexec
  dpkg -i`, the Windows installer run once the desk quits) and `PackageInstaller`, the `Installer` a
  desk without Tauri supplies, with its restart (`Relaunch`) and prompt (`Elevate`, `SystemPrompt`).

## Test

```bash
cargo test -p desk-update --all-features
```

Keys are made at test time; a fake origin and installer stand in. `tests/vectors.rs` holds the crate
to the spec's vectors, `tests/official.rs` to the official list, `tests/carry.rs` to a build's apps.
