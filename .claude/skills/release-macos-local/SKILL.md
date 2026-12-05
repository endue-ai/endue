---
name: release-macos-local
description: Build and verify a first-install macOS DMG on Apple silicon and attach it to the requested GitHub release.
---

# Release macOS locally

Use this procedure on an Apple silicon Mac for a requested first-install image. The signed updater,
rollout and release manifests use [the release guide](../../../docs/releasing.md).

1. Check the requested version, the remote tag and any existing release and assets. For a published
   version build its tagged commit in a clean detached worktree. For a new version record the
   requested commit. Keep a published tag at its existing commit.
2. In the build worktree run `pnpm install --frozen-lockfile` and `just package-shell <version>`
   with the numeric version. The recipe uses the pinned CEF runtime and packages the release
   binaries. The supported distribution is Apple silicon (ADR 0402). Developer ID signing and
   notarization use the protected release environment described in the release guide.
3. Collect the installer with `node scripts/release-collect.mjs --bundle
   target/packager/aarch64-apple-darwin/bundle --version <version> --target darwin-aarch64
   --out <dist> --shell cef --installers`. Verify the resulting DMG with `hdiutil verify <dmg>`
   and `just smoke <dmg>`. Inspect the app signature and record the actual signing and notarization
   status in the release notes.
4. In the distribution directory run `shasum -a 256 endue_<version>_darwin-aarch64.dmg`,
   substituting the version. For an existing release verify any retained assets against their
   published digests before updating the manifest. Preserve the existing notes and checksums for
   retained assets.
5. For a new release, upload the installer, checksum file and reviewed notes to a draft at the
   requested commit. For an existing mutable release upload the missing asset, verify GitHub's
   digest, then update the checksums and the relevant installation notes. Stage and verify a new
   checksum asset before replacing its predecessor and keep a rollback copy until verified.
6. Verify the tag, published asset names, download links and SHA-256 digests. Remove the temporary
   build worktree and its outputs after verification.
