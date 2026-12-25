# The one command entry point for people, CI and AI agents. See AGENTS.md.

set shell := ["bash", "-euo", "pipefail", "-c"]

# What only the development repository does; a release's source is without that file (ADR 1003)
import? "upstream.just"

# Between folders in DESK_APP_DIRS and DESK_DEV_APPS, as in PATH
path_sep := if os_family() == "windows" { ";" } else { ":" }

# The dev apps `just dev` loads when DESK_DEV_APPS names none
dev_examples := (justfile_directory() / "examples/app-hello-ui") + path_sep + (justfile_directory() / "examples/app-hello-view")

# The commit a build is made from, for crash reports and what Eris knows of her build (ADR 0795)
build_commit := env("DESK_BUILD_COMMIT", `git rev-parse HEAD 2>/dev/null || true`)

# What a development build of the CEF shell compiles: on macOS its bundler too, in the same command.
# Built by itself, it would have cargo unpack CEF and compile what the two share once more
shell_packages := if os() == "macos" { "-p desk-shell -p desk-shell-bundle" } else { "-p desk-shell" }

# List recipes
default:
    @just --list

# A worktree that has built nothing yet begins with the dependencies this Mac has compiled (ADR 0940)
[private]
warm-target:
    @node scripts/warm-target.mjs take

# Build and run the desk (the CEF shell, ADR 0143) in development: built-in apps from apps/ and,
# as dev apps, the folders in DESK_DEV_APPS, else app-hello-ui and app-hello-view; saving
# an app file reloads only that app
dev: build-shell
    #!/usr/bin/env bash
    set -euo pipefail
    export DESK_APP_DIRS="{{justfile_directory()}}/apps"
    export DESK_DEV_APPS={{quote(env("DESK_DEV_APPS", dev_examples))}}
    if [ "$(uname -s)" = Darwin ]; then exec bash scripts/dev-macos.sh; fi
    exec target/debug/endue-desk

# `just dev`, by the name it had while the Tauri shell was the default (Stage 1 of #32)
alias dev-shell := dev

# Run examples/<name> inside the desk in compositor mode, with the built-in apps: a native app
# (`just example app-native-wgpu`, #59) is built for this machine first
example name: build-shell
    #!/usr/bin/env bash
    set -euo pipefail
    node scripts/example.mjs build {{quote(name)}}
    export DESK_APP_DIRS="{{justfile_directory()}}/apps"
    export DESK_DEV_APPS={{quote(justfile_directory() / "examples" / name)}}
    export DESK_COMPOSITOR=1
    if [ "$(uname -s)" = Darwin ]; then exec bash scripts/dev-macos.sh; fi
    exec target/debug/endue-desk

# Run examples/brain-echo, the smallest brain, where the app's echo brain looks (http://127.0.0.1:8787/v0)
brain-echo port="8787":
    node examples/brain-echo/server.mjs --port {{port}}

# `summary <report>` prints a kept report again, `compare <a> <b>` what changed (docs/qa/eris-errands.md).
# A run and a summary say whether the share done meets the target (`--target 90%`, else the recorded
# one) and exit 1 when it does not
# Run Eris's errands (`--set work`: her jobs in a folder) against a real brain (endue-ai[:model], endue, codex, claude, local[:model], echo) and print how she did
[positional-arguments]
eval-eris *args:
    node scripts/eval-eris.mjs "$@"

# Ten small things in a practice window (docs/qa/eris-errands.md, "The computer tasks"): what was done,
# the wrong acts and the needless stops are counted apart. On macOS it takes the pointer and the
# keyboard, in its own window alone, as `just practice` does
# Ask a real brain (endue-ai[:model], endue, codex, claude, local[:model]) to use this computer and count how it went
[positional-arguments]
eval-computer *args:
    node scripts/eval-eris.mjs --set computer "$@"

# `just signed-in just eval-eris endue-ai`: you approve the sign-in once, in your browser, and it holds
# for as long as the command runs. The command never holds your token (docs/qa/eris-errands.md)
# Run a command that asks endue AI as you
[positional-arguments]
signed-in *command:
    cargo run -q -p desk-core --example signed_in -- "$@"

# All tests: unit and runtime e2e
test: test-unit test-e2e

# Unit, contract and integration tests: Rust crates, TypeScript and repository scripts
test-unit: test-rust
    pnpm exec vitest run
    node --test scripts/*.test.mjs

# With cargo-nextest every test is a process of its own and those of all programs run at once, by
# .config/nextest.toml; without it cargo runs one program after another. One file's tests:
# `cargo test --all-features --test <file>`, on what this compiled (`-p` would compile half of it again)
# The Rust crates' tests, all but the CEF shell's (`just check-shell`)
test-rust: warm-target
    node scripts/test-rust.mjs

# How many of each crate's lines the Rust tests run, the least first (#929): the table, also in
# coverage/table.md, and every line in coverage/html. Builds in target/coverage
coverage:
    node scripts/coverage.mjs

# For a change to a file that allows unsafe_code. macOS on Apple silicon; it names the nightly compiler
# it needs. The shell is left out: its tests need the engine. `--planted` shows that each sanitizer
# catches the fault in scripts/sanitized/planted.
# The tests of the crates that call the OS, under the address and the thread sanitizer (#926)
[positional-arguments]
test-sanitized *args:
    node scripts/sanitized.mjs "$@"

# A practice window of its own writes down what reached it (ADR 0900): first what the driver sends,
# then what Eris's calls come to, with the computer tasks as they should be done, and how long each
# act takes (docs/qa/computer-latency.md). On macOS it takes the pointer and the keyboard for about
# three minutes, in its own windows alone, and needs Accessibility and Screen Recording for the
# terminal; on Linux it runs on a display of its own (Xvfb).
# Real clicks, drags, wheel turns and keys through this computer's own driver
practice:
    cargo test -p desk-computer --test practice -- --ignored
    cargo test -p desk-core --test practice -- --ignored
    cargo test -p desk-core --test computer_tasks -- --ignored scripted

# For a change to the hand-off: crates/desk-handoff, the shell's render_thread.rs, composed_retired.rs
# and frame.rs. Its flag would build the workspace again, so it builds in target/loom, and in release:
# there a ranked lock's test is that it checks nothing.
# The frames' way to the render thread in every order its threads can run in, under loom (#925)
test-loom:
    RUSTFLAGS="--cfg loom" cargo test -p desk-handoff --test loom --test ranked --release --target-dir target/loom

# For a change to a parser of bytes from outside the desk, a minute each (fuzz/README.md). It names the
# nightly compiler it needs.
# A search for bytes that break one parser (`just fuzz event_stream 60`); without a target, the list (#927)
[positional-arguments]
fuzz *args:
    node scripts/fuzz.mjs "$@"

# Runtime tests in headless Chromium on the browser bridge stub, four workers or, on a large computer
# with room, eight (ADR 0938); Playwright arguments pass through (`just test-e2e e2e/shell.spec.ts
# --update-snapshots`, `--trace on` for a failed test; ADR 0018, ADR 0144)
[positional-arguments]
test-e2e *args:
    node scripts/e2e.mjs test "$@"

# The database app's live tests against real PostgreSQL 15 to 19, each in a throwaway container
# (PG-101, ADR 0351): as the superuser, as a role that is not one with its own search_path, and over
# TLS with a client certificate. `--versions 17,18`, `--variants main,app,cert`, file names narrow it;
# skipped with one line where no container runtime answers
[positional-arguments]
test-pg-versions *args:
    node scripts/pg-versions.mjs "$@"

# The second clippy run is over the code that ships, also the crates in crates/compat. There, an
# unwrap, an expect or a panic needs an #[expect] that says why (#914), and so does reading the
# environment past desk-env (#922, clippy.toml). Tests may use them.
# Static checks: formatting, dependencies, lints, types, workflows, specs, theme market (not the CEF shell)
check: warm-target
    cargo fmt --all -- --check
    node scripts/deny.mjs bans licenses sources
    cargo clippy --all-targets --all-features -- -D warnings
    @node scripts/warm-target.mjs give -- clippy --all-targets --all-features
    cargo clippy --workspace --exclude desk-shell --lib --bins --all-features -- -D warnings -D clippy::unwrap_used -D clippy::expect_used -D clippy::panic -D clippy::disallowed_methods
    pnpm exec biome ci .
    pnpm exec tsc -p tsconfig.json
    pnpm exec tsc -p tsconfig.apps.json
    pnpm exec tsc -p e2e/tsconfig.json
    @if command -v actionlint >/dev/null; then actionlint; else echo "actionlint not installed: skipped here, CI runs it"; fi
    node scripts/spec-lint.mjs
    node scripts/ui-lint.mjs
    node scripts/ds-lint.mjs
    node scripts/type-lint.mjs
    node scripts/icon-lint.mjs
    node scripts/copy-lint.mjs
    node scripts/catalog-lint.mjs
    node scripts/strings-lint.mjs
    node scripts/cast-lint.mjs
    node scripts/theme-market.mjs
    pnpm exec spectral lint specs/brain/v0/openapi.yaml --fail-severity=warn --quiet

# Takes `--plan` (say what would run), `--all` (as if every file had changed)
# What a change needs of `just check`, `just test` and `just check-shell`, side by side (ADR 0946)
[positional-arguments]
verify *args: warm-target build-sdk build-ui
    node scripts/verify.mjs "$@"

# The Rust code, the shell's too, linted for Linux and Windows from any machine (#924): for a change
# under a cfg of an OS. Once: rustup target add x86_64-unknown-linux-gnu x86_64-pc-windows-msvc
check-targets: build-sdk build-ui
    node scripts/check-targets.mjs

# Before a release. It needs the network, where the list of advisories and of versions taken back from
# crates.io grows.
# The known faults of what the Rust workspace depends on (#921, ADR 0452)
deny-advisories:
    node scripts/deny.mjs advisories

# The desk's command line tool (target/debug/endue, desk) comes with it: two crates more here, where
# by itself it compiles what it shares with the shell again. The app e2e runs it.
# Build the CEF shell (ADR 0143) with the web runtime it serves, knowing the commit it is built
# from (ADR 0795); on macOS also assemble target/bundle/endue.app, which opens with its built-in
# apps outside `just dev` too (the CEF framework, its helper apps and a link to apps/)
build-shell $DESK_BUILD_COMMIT=build_commit: warm-target build-sdk build-ui
    pnpm --filter @endue-ai/desk-app build
    cargo build {{shell_packages}} -p desk-cli --bins
    @node scripts/warm-target.mjs give -- build {{shell_packages}} -p desk-cli --bins
    @# A fresh bundle each time: macOS kills a signed binary that was rewritten in place (SIGKILL at launch).
    @if [ "$(uname -s)" = Darwin ]; then "${CARGO_TARGET_DIR:-target}/debug/desk-shell-bundle" target/bundle debug; fi
    @# Signed so macOS keeps its permissions across rebuilds: with `just dev-signing`'s identity, else ad-hoc (#1174).
    @if [ "$(uname -s)" = Darwin ]; then bash scripts/dev-sign-macos.sh app target/bundle/endue.app; fi

# Once per Mac: a code-signing identity of this Mac's own for development builds, so macOS keeps the
# permissions given to `just dev` (Screen Recording, Accessibility, the microphone) across rebuilds.
# macOS asks for your password once, to trust it; DESK_SIGNING_IDENTITY names another identity instead
dev-signing:
    bash scripts/dev-sign-macos.sh setup

# They download and build CEF, so `just check` leaves them out; the shell embeds the app SDK and the
# UI bundle, so those build first
# Lint and test the CEF shell crate and its bundler
check-shell: warm-target build-sdk build-ui
    cargo clippy {{shell_packages}} --all-targets --all-features -- -D warnings
    @node scripts/warm-target.mjs give -- clippy {{shell_packages}} --all-targets --all-features
    cargo clippy -p desk-shell --lib --bins --all-features -- -D warnings -D clippy::unwrap_used -D clippy::expect_used -D clippy::panic -D clippy::disallowed_methods
    cargo test {{shell_packages}}
    @node scripts/warm-target.mjs give -- test --no-run {{shell_packages}}

# App e2e: WebdriverIO on the CEF desk (`just build-shell` first) through chromedriver on its remote
# debugging port, one app and fresh HOME per spec file; arguments pass to wdio. macOS, Linux under a
# display (`xvfb-run`), Windows (ADR 0144)
[positional-arguments]
test-app-e2e *args:
    pnpm exec wdio run e2e/wdio.conf.ts "$@"

# Install smoke: launch the CEF desk's build with a temp HOME, wait 60 s for the ready line, quit it
# with SIGTERM. Given a package (`just package-shell` makes them), install that and check its
# signatures and sizes first. Linux under a display, macOS, Windows
[positional-arguments]
smoke *package:
    e2e/smoke/install-and-launch.sh "$@"

# Package the CEF desk for this machine with cargo-packager (#46, ADR 0145): the pinned CEF (fetched
# and hash-checked into ~/.cache/desk/cef), a release build against it, then the .app, .dmg and
# .app.tar.gz (macOS), NSIS and MSI (Windows) or .deb and AppImage (Linux) in
# target/packager/<triple>/bundle. Ad-hoc signed on macOS unless APPLE_SIGNING_IDENTITY is set
# A release's version (0.9.0, 0.9.0-rc.1) leaves out the official apps its signed list offers; the
# default 0.0.0 or a version with build metadata (0.9.0+local) carries every app (ADR 0962)
package-shell version="0.0.0": build-sdk build-ui
    #!/usr/bin/env bash
    set -euo pipefail
    triple="$(rustc -vV | sed -n 's/^host: //p')"
    CEF_PATH="$(node scripts/cef-fetch.mjs --target "$triple")"
    export CEF_PATH
    pnpm --filter @endue-ai/desk-app build
    # Linux: the desk finds libcef.so beside itself.
    if [ "$(uname -s)" = Linux ]; then export RUSTFLAGS='-C link-arg=-Wl,-rpath,$ORIGIN'; fi
    export DESK_VERSION="{{version}}"
    export DESK_BUILD_COMMIT={{quote(build_commit)}}
    # Build separately so desktop features do not enter the standalone CLI.
    source scripts/package-build-env.sh
    cargo build -p desk-shell --bins --release
    if [ "$(uname -s)" = Linux ]; then source scripts/package-cli-build-env.sh; fi
    cargo build -p desk-cli --bins --release
    node scripts/cef-package.mjs --target "$triple" --version "{{version}}"

# Generate Rust and TypeScript types from specs/ (deterministic; CI checks for drift)
codegen:
    node scripts/codegen.mjs

# Write the official apps' catalog from scripts/release-apps.json and their manifests (committed; a test checks drift)
official-catalog:
    node scripts/official-catalog.mjs

# Render the API reference from specs/ into a folder (the docs site builds it; never committed)
docs-api out:
    node scripts/spec-docs.mjs {{out}}

# Bundle the app SDK that the app serves to app frames
build-sdk:
    pnpm --filter @endue-ai/app-sdk build

# Bundle @endue-ai/ui (its elements and the two sheets) that the app serves to app frames under
# /_desk/, and refresh the committed copy of the generated tokens.css the shell imports
build-ui:
    pnpm --filter @endue-ai/ui build
    cp packages/ui/dist/tokens.css packages/ui/src/tokens.css

# Copy the terminal app's emulator (xterm.js and its addons) from the pinned npm packages into
# apps/terminal/ui/vendor; scripts/vendor-xterm.test.mjs checks the copy matches (ADR 0037)
vendor-terminal:
    node scripts/vendor-xterm.mjs

# Copy the Screen Sharing app's VNC client (noVNC's core and the pako files it imports) from the
# pinned npm package into apps/screens/ui/vendor/novnc; scripts/vendor-novnc.test.mjs checks it (ADR 0133)
vendor-novnc:
    node scripts/vendor-novnc.mjs

# Render the desk's app icons (desktop/desk/shell/icons: the PNGs, icon.ico, icon.icns) from the brand's
# app icon, brand/endue/app-icon.svg. macOS only (AppKit and iconutil)
app-icons:
    swift scripts/app-icons.swift

# Measure the opening frame time (pass "record" to make it the new baseline in e2e/perf/budgets.json).
# Headless Chromium, one worker (ADR 0144); record on a quiet machine
perf-opening mode="check":
    node scripts/e2e.mjs perf {{mode}}

# The database app's budgets (#498, ADR 0362): a million-row read, 10,000 tables, 1,000 columns and
# a 1 MB script, each judged against a calibration run just before it, so load does not fail it; the
# live cases need ENDUE_DB_TEST_POSTGRES (a scratch database: their tables are made and dropped there).
# Baselines and reasons in e2e/perf/database.json ("record" sets them), lines in
# e2e/test-results/perf-database/results.json
perf-database mode="check":
    PERF_MODE={{mode}} pnpm exec vitest run --config e2e/perf/database/vitest.config.ts --silent=false

# WebdriverIO on the CEF desk as in `just test-app-e2e`, results in e2e/test-results/perf, baselines in
# e2e/perf/budgets.json; nightly in the e2e workflow's perf job. Measure the app's start-up, idle
# memory and input latency ("record" sets the baselines)
perf-app mode="check":
    PERF_MODE={{mode}} pnpm exec wdio run e2e/perf/wdio.conf.ts

# The compositor's budgets (#58): the compose bench (15 surfaces at 1440p within 4 ms, the compositor's
# start) and the CEF desk's surface probe (memory per live surface against #35, the start to the first
# composed web surface), judged against e2e/perf/budgets.json; results in e2e/test-results/perf-compositor.
# `just build-shell` once first; a quiet machine ("record" sets the baselines)
perf-compositor mode="check":
    node e2e/perf/compositor.ts {{mode}}

# The motion gate (#247, ADR 0208): the optimized shell (development commands on) with its
# apps' windows open, one shaken by its title bar at 2 Hz ±200 px, a move every 8 ms, headless
# (no screen, pointer or keyboard of the machine's), three runs; fails on dropped frames, a window
# showing pixels not its own, a page that stops painting, a window softer at rest than at a whole
# pixel. Then the sway (#258, ADR 0213): the app window grown and shrunk on a sine (±300×±200 points, a
# frame every 8 ms) while that window shakes, judged on the pictures' sizes, the desk's own page and the
# windows once it rests. Last the resize loop (#248, ADR 0210): the app window resized by four sizes and
# an app window maximized or restored, a turn every 100 ms for 100 turns, judged on pages that stop
# painting and restarts. Limits, known failures and the baseline in e2e/perf/motion.json ("record" sets
# the baseline); `--debug` measures the development build for the record, `--screen` presents to the
# window, `--runs N`, `--no-build`. macOS. Run it before every window change lands (docs/qa/TESTING.md)
[positional-arguments]
perf-motion *args: build-sdk build-ui
    node e2e/perf/motion.ts "$@"

# It also names a tool this machine does not have that a recipe needs or is slow without.
# Check that this session still has its macOS login session (a WindowServer crash ends it; ADR 0018)
doctor:
    node scripts/doctor.mjs

# Parallel tasks (ADR 0015): show lanes, or pick the ready issues that can start now ("next")
lanes *args="status":
    node scripts/lanes.mjs {{args}}

# Applies under ~/Project/endue by default. Use `--root <folder>` to select another folder.
# Install the commit identity endue-team and its hooks on this machine (AGENTS.md, Boundaries)
[positional-arguments]
identity *args:
    scripts/git-identity/install.sh "$@"

# Claim an ai:ready issue and start it in .claude/worktrees/ai-<issue> on ai/<issue>-<slug>, identity first
task-start issue:
    node scripts/doctor.mjs
    scripts/git-identity/ensure.sh
    branch="$(node scripts/lanes.mjs claim {{issue}})" && scripts/worktree.sh start {{issue}} "$branch"

# Remove task worktrees whose PR merged and that hold no uncommitted work
task-gc:
    scripts/worktree.sh gc
