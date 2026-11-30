//! `desk app test <dir>`: an app's tests, on the host that matches its kind. Logic apps
//! and Wasm connectors run each `tests/<name>.test.json` on the desk-app-host harness (a
//! scripted desk); every other kind runs `tests/*.test.{js,ts}` with vitest on the SDK's test host,
//! from the endue checkout. Exit codes: 0 every test passed, 1 otherwise.

use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};

use desk_app_host::harness;
use desk_bridge::{AppKind, AppManifest, ConnectorBinding};

use crate::kind_name;

pub fn run(dir: &Path, manifest: &AppManifest) -> ExitCode {
    let wasm_connector = manifest
        .connector
        .as_ref()
        .is_some_and(|connector| connector.binding == ConnectorBinding::Wasm);
    match manifest.kind {
        AppKind::Logic => wasm(dir),
        AppKind::Connector if wasm_connector => wasm(dir),
        AppKind::Connector | AppKind::Tool => fail(&format!(
            "{} is a {} app on MCP, which has no test host yet",
            manifest.id,
            kind_name(manifest.kind)
        )),
        _ => sdk(dir),
    }
}

fn fail(why: &str) -> ExitCode {
    eprintln!("{} app test: {why}", crate::name());
    ExitCode::from(1)
}

/// Every JSON test on the harness: `ok <name>` or `FAILED <name>` (why on stderr), then a count.
fn wasm(dir: &Path) -> ExitCode {
    let ran = match harness::run_folder(dir) {
        Ok(ran) => ran,
        Err(why) => return fail(&why.to_string()),
    };
    if ran.is_empty() {
        let tests = dir.join("tests");
        return fail(&format!(
            "no tests in {}: add <name>.test.json",
            tests.display()
        ));
    }
    let mut failed = 0;
    for (name, outcome) in &ran {
        match outcome {
            Ok(()) => println!("ok {name}"),
            Err(why) => {
                failed += 1;
                println!("FAILED {name}");
                eprintln!("{name}: {}", why.to_string().replace('\n', "\n  "));
            }
        }
    }
    println!("{} passed, {failed} failed", ran.len() - failed);
    if failed == 0 {
        ExitCode::SUCCESS
    } else {
        ExitCode::from(1)
    }
}

/// An explicitly selected SDK checkout, or the checkout containing this Cargo build.
fn repo() -> Option<PathBuf> {
    if let Some(root) = std::env::var_os("DESK_REPO") {
        return Some(root.into());
    }
    let executable = std::env::current_exe().ok()?;
    executable
        .ancestors()
        .find(|dir| dir.file_name().is_some_and(|name| name == "target"))
        .and_then(Path::parent)
        .filter(|root| root.join("packages/app-sdk/vitest.app.config.ts").is_file())
        .map(Path::to_path_buf)
}

/// vitest on the SDK's test host (`packages/app-sdk/vitest.app.config.ts`): the app's
/// folder as the root, `@endue-ai/app-sdk` and its `testing` resolved in the checkout, jsdom.
fn sdk(dir: &Path) -> ExitCode {
    let Some(repo) = repo() else {
        return fail("set DESK_REPO to the endue checkout containing the installed app SDK");
    };
    let vitest = repo.join("node_modules/vitest/vitest.mjs");
    let config = repo.join("packages/app-sdk/vitest.app.config.ts");
    if !vitest.is_file() || !config.is_file() {
        return fail(&format!(
            "the SDK's test host is not in {}: set DESK_REPO to an endue checkout where `pnpm install` ran",
            repo.display()
        ));
    }
    let dir = match std::path::absolute(dir) {
        Ok(dir) => dir,
        Err(why) => return fail(&format!("{}: {why}", dir.display())),
    };
    let status = Command::new("node")
        .arg(&vitest)
        .arg("run")
        .arg("--config")
        .arg(&config)
        .env("DESK_APP_DIR", &dir)
        .current_dir(&repo)
        .status();
    match status {
        Ok(status) if status.success() => ExitCode::SUCCESS,
        Ok(_) => ExitCode::from(1),
        Err(why) => fail(&format!("node did not run vitest: {why}")),
    }
}
