//! The endue command line for people and AI agents. Exit codes: 0 ok, 1 check or call failed, 2
//! usage, 3 `ask` still waiting for the person. `app validate`, `app test`, `doctor`, `doctor --trace`, `env`, `export` and `import` work
//! offline. `run` uses a configured brain without the desktop. Live app commands use its socket, including `mcp` (ADR
//! 0086).

mod app_test;
mod args;
mod ask;
mod doctor;
mod env;
mod export;
mod files;
mod headless;
mod health;
mod lock;
mod open;
mod remote;
mod shown;
mod theme;
mod undo;
mod usage;

use std::path::Path;
use std::process::ExitCode;

use desk_bridge::{AppKind, AppManifest};
use serde_json::json;

use crate::args::Action;

/// The public crate name.
pub const NAME: &str = env!("CARGO_PKG_NAME");

/// Which installed entry point the user invoked. Internal IDs and JSON never use this name.
fn name() -> &'static str {
    if std::env::args_os()
        .next()
        .as_deref()
        .and_then(|arg| Path::new(arg).file_stem())
        .is_some_and(|stem| stem.eq_ignore_ascii_case("endue"))
    {
        "endue"
    } else {
        "desk"
    }
}

/// The package release that built both the app and the CLI.
pub fn version() -> &'static str {
    option_env!("DESK_VERSION").unwrap_or(env!("CARGO_PKG_VERSION"))
}

/// Run one CLI invocation and return its documented process status.
pub fn run() -> ExitCode {
    desk_env::say_with(|_, line| eprintln!("{}: {line}", name()));
    let words: Vec<String> = std::env::args().skip(1).collect();
    if name() == "endue" && words == ["--version"] {
        println!("endue {}", version());
        return ExitCode::SUCCESS;
    }
    let args = match args::parse(words) {
        Ok(args) => args,
        Err(wrong) => {
            eprint!("{}", usage::wrong(&wrong));
            return ExitCode::from(2);
        }
    };
    match args.action {
        Action::Help => {
            println!("{}", usage::help());
            ExitCode::SUCCESS
        }
        Action::Run(prompt) => headless::run(prompt, args.json),
        Action::Validate(dir) => validate(&dir, args.json),
        // Tests run on an app that validates; one that does not says why, as validate does.
        Action::Test(dir) => match checked(&dir) {
            Ok(manifest) => app_test::run(&dir, &manifest),
            Err(problems) => report(&dir, problems),
        },
        Action::Trace(file) => doctor::trace(&file, args.json),
        Action::Doctor(data) => health::run(data, args.json),
        Action::Env { all } => env::run(all, args.json),
        Action::Lock => lock::list(args.json),
        Action::Export {
            target,
            with_data,
            data,
        } => export::export(&target, with_data, data),
        Action::Import {
            source,
            with_data,
            data,
        } => export::import(&source, with_data, data),
        Action::LastCrash(data) => health::last_crash(data, args.json),
        Action::Remote(remote) => remote::run(remote, args.json),
        Action::Mcp { agent, apps } => mcp(agent, apps),
        Action::Open(target) => open::run(&target),
        Action::Ask(ask) => ask::run(ask, args.json),
    }
}

/// `desk mcp`: serve the running desk to another app over MCP until it closes stdin (ADR 0086).
/// Only MCP goes to stdout; what goes wrong goes to stderr.
fn mcp(agent: Option<String>, apps: Vec<String>) -> ExitCode {
    let defaults = desk_mcp::Options::default();
    let options = desk_mcp::Options {
        agent: agent.unwrap_or(defaults.agent),
        apps,
        ..defaults
    };
    match desk_mcp::serve(std::io::stdin().lock(), std::io::stdout(), options) {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("{}: mcp: {why}", crate::name());
            ExitCode::from(1)
        }
    }
}

/// `app validate`: `ok <id> <version> (<kind> app)`, or every problem on stderr; with `--json`
/// one line on stdout either way, `{ ok: true, id, version, kind }` or `{ ok: false, problems }`.
fn validate(dir: &Path, json: bool) -> ExitCode {
    match checked(dir) {
        Ok(manifest) => {
            let kind = kind_name(manifest.kind);
            if json {
                let answer = json!({ "ok": true, "id": manifest.id, "version": manifest.version, "kind": kind });
                println!("{answer}");
            } else {
                println!("ok {} {} ({kind} app)", manifest.id, manifest.version);
            }
            ExitCode::SUCCESS
        }
        Err(problems) if json => {
            println!("{}", json!({ "ok": false, "problems": problems }));
            ExitCode::from(1)
        }
        Err(problems) => report(dir, problems),
    }
}

/// The kind as app.json writes it.
fn kind_name(kind: AppKind) -> &'static str {
    match kind {
        AppKind::Ui => "ui",
        AppKind::Logic => "logic",
        AppKind::Tool => "tool",
        AppKind::Policy => "policy",
        AppKind::Library => "library",
        AppKind::Connector => "connector",
        AppKind::View => "view",
        AppKind::Pack => "pack",
        AppKind::Theme => "theme",
        AppKind::DesignSystem => "design-system",
        AppKind::Native => "native",
    }
}

/// The manifest of the app in `dir` when it passes every check, or every problem.
fn checked(dir: &Path) -> Result<AppManifest, Vec<String>> {
    desk_core::validate_dir(dir).and_then(|manifest| {
        let problems = beyond_the_schema(dir, &manifest);
        if problems.is_empty() {
            Ok(manifest)
        } else {
            Err(problems)
        }
    })
}

fn report(dir: &Path, problems: Vec<String>) -> ExitCode {
    eprintln!("{}: {} problem(s)", dir.display(), problems.len());
    for problem in problems {
        eprintln!("  - {problem}");
    }
    ExitCode::from(1)
}

/// What the schema cannot check: the names an inline view and a connector's actions use resolve
/// (`desk_bridge::manifest_problems`), and every view file exists. The schema keeps view file paths
/// inside the folder.
fn beyond_the_schema(dir: &Path, manifest: &AppManifest) -> Vec<String> {
    let mut problems: Vec<String> = desk_bridge::manifest_problems(manifest)
        .into_iter()
        .map(|problem| format!("app.json{problem}"))
        .collect();
    for file in manifest.views.iter().flatten() {
        if !dir.join(file).is_file() {
            problems.push(format!("app.json: view file {file} does not exist"));
        }
    }
    problems
}
