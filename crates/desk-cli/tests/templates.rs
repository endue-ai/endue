//! The app templates, end to end, as CI runs them in `just test-unit`: `create-app` scaffolds
//! every kind into a temporary folder, the Wasm kinds build with `cargo build --release` for
//! wasm32-wasip2 as their READMEs say, and `desk app validate` and `desk app test` pass on
//! each. The examples pass `desk app test` too.
//!
//! Needs `node` with the workspace's packages installed (`pnpm install`). Outside CI, the Wasm kinds
//! are skipped with a note when the pinned toolchain lacks the wasm32-wasip2 target, which
//! `rust-toolchain.toml` lists; in CI (`CI` set) that fails instead.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use serde_json::Value;

const KINDS: [&str; 6] = ["ui", "logic", "connector", "view", "policy", "theme"];
const WASM: [&str; 2] = ["logic", "connector"];

fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(2)
        .unwrap()
        .to_path_buf()
}

/// Where this binary keeps what it builds: target/tmp, which cargo keeps between runs.
fn scratch() -> PathBuf {
    PathBuf::from(env!("CARGO_TARGET_TMPDIR"))
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

fn run(command: &mut Command) -> Output {
    let out = command.output().expect("the command runs");
    assert!(
        out.status.success(),
        "{command:?}\n{}\n{}",
        text(&out.stdout),
        text(&out.stderr)
    );
    out
}

fn desk(args: &[&str]) -> Output {
    run(Command::new(env!("CARGO_BIN_EXE_desk")).args(args))
}

/// The create-app command, built from packages/create-app with its own vite into `out`.
fn create_app(out: &Path) -> PathBuf {
    let package = repo().join("packages/create-app");
    run(Command::new("node")
        .arg(package.join("node_modules/vite/bin/vite.js"))
        .args(["build", "--logLevel", "warn", "--outDir"])
        .arg(out)
        .current_dir(&package));
    out.join("create-app.js")
}

/// The toolchain `rust-toolchain.toml` pins, for builds outside the repository.
fn toolchain() -> String {
    let file = fs::read_to_string(repo().join("rust-toolchain.toml")).unwrap();
    let line = file.lines().find(|l| l.starts_with("channel")).unwrap();
    line.split('"').nth(1).unwrap().to_owned()
}

/// Whether the pinned toolchain can build for wasm32-wasip2.
fn wasm_target() -> bool {
    let out = run(Command::new("rustc")
        .args(["--print", "sysroot"])
        .env("RUSTUP_TOOLCHAIN", toolchain()));
    let sysroot = PathBuf::from(text(&out.stdout).trim());
    sysroot.join("lib/rustlib/wasm32-wasip2").is_dir()
}

/// `create-app <dir> --kind <kind>` into a fresh folder named after the kind. Built outside the
/// repository, the command learns where it is from `DESK_REPO`: a theme's test imports from it.
fn scaffold(command: &Path, root: &Path, kind: &str) -> PathBuf {
    let dir = root.join(format!("my-{kind}"));
    run(Command::new("node")
        .arg(command)
        .arg(&dir)
        .args(["--kind", kind])
        .env("DESK_REPO", repo()));
    dir
}

/// `cargo build --release` in the folder, as its README says, on the pinned toolchain. Both kinds
/// share one target folder so wit-bindgen builds once; the component is copied where the entry is.
fn build(dir: &Path) {
    let target = scratch().join("app-templates");
    run(Command::new("cargo")
        .args(["build", "--release", "--quiet"])
        .current_dir(dir)
        .env("RUSTUP_TOOLCHAIN", toolchain())
        .env("CARGO_TARGET_DIR", &target));
    let manifest: Value =
        serde_json::from_str(&fs::read_to_string(dir.join("app.json")).unwrap()).unwrap();
    let entry = dir.join(manifest["entry"].as_str().unwrap());
    let built = target
        .join("wasm32-wasip2/release")
        .join(entry.file_name().unwrap());
    fs::create_dir_all(entry.parent().unwrap()).unwrap();
    fs::copy(built, entry).unwrap();
}

/// A folder for the scaffolds, removed when dropped, a failed test's too.
struct Folders(PathBuf);

impl Drop for Folders {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn every_kind_scaffolds_validates_and_passes_its_test() {
    let folders = Folders(scratch().join(format!("templates-{}", std::process::id())));
    let root = &folders.0;
    let _ = fs::remove_dir_all(root);
    let command = create_app(&root.join("create-app"));
    let wasm = wasm_target();
    assert!(
        wasm || std::env::var_os("CI").is_none(),
        "the toolchain lacks wasm32-wasip2: `rustup toolchain install` adds what rust-toolchain.toml lists"
    );
    for kind in KINDS {
        if WASM.contains(&kind) && !wasm {
            eprintln!("note: {kind} skipped: `rustup target add wasm32-wasip2` to build it");
            continue;
        }
        let dir = scaffold(&command, root, kind);
        if WASM.contains(&kind) {
            build(&dir);
        }
        let folder = dir.to_str().unwrap();
        let validated = text(&desk(&["app", "validate", folder]).stdout);
        assert_eq!(
            validated,
            format!("ok local.my-{kind} 0.1.0 ({kind} app)\n")
        );
        desk(&["app", "test", folder]);
    }
}

#[test]
fn the_examples_pass_their_tests() {
    for example in ["ui", "view", "wasm", "connector", "theme"] {
        let dir = repo().join(format!("examples/app-hello-{example}"));
        desk(&["app", "test", dir.to_str().unwrap()]);
    }
}
