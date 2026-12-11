//! The limits reporter (#864) for a program that states its limits only to a status command it
//! runs (Claude Code's status line): a plan shows the settings file before and after and writes
//! nothing; install writes it only on the reviewed `before`, changing the status command alone and
//! keeping the person's own command and the replaced bytes; remove gives the file back byte for
//! byte; a report becomes windows with `source: reporter`.

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
#[path = "fixtures/local-agents/limits_kit.rs"]
mod limits_kit;
mod support;

use std::fs;
use std::path::Path;
use std::time::Duration;

use desk_core::{Core, LocalAgents, UsageProbe};
use kit::*;
use limits_kit::*;
use serde_json::{Value, json};
use support::*;

fn code(error: desk_bridge::BridgeError) -> Value {
    serde_json::to_value(error).unwrap()["code"].clone()
}

fn reporter(
    core: &Core,
    method: &str,
    agent: &str,
    extra: Value,
) -> Result<Value, desk_bridge::BridgeError> {
    let accounts = agents(core, "agents.accounts", json!({})).unwrap();
    let account = accounts["accounts"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["agent"] == agent)
        .unwrap()["id"]
        .clone();
    let mut params = json!({ "agent": agent, "account": account });
    for (key, value) in extra.as_object().unwrap() {
        params[key] = value.clone();
    }
    agents(core, method, params)
}

fn settings(home: &Path) -> String {
    fs::read_to_string(settings_path(home)).unwrap()
}

/// The status command's member as the fixture writes it; the install test runs on Unix.
#[cfg(unix)]
const OLD_COMMAND: &str = "\"command\": \"sh ~/.claude/statusline.sh\"";

#[test]
fn a_plan_shows_the_change_and_writes_nothing() {
    let home = limits_home("reporter-plan");
    let core = desk_at(&home, TestClock::at(10, 0), UsageProbe::default());
    settled(&core, &home);
    let before_files = listing(&home);
    let plan = reporter(&core, "agents.reporter.plan", "claude", json!({})).unwrap();
    assert_eq!(plan["supported"], true);
    assert_eq!(plan["installed"], false);
    assert_eq!(plan["exists"], true);
    assert_eq!(plan["path"], settings_path(&home).display().to_string());
    assert_eq!(plan["before"], fixture_settings());
    let after = plan["after"].as_str().unwrap();
    assert_ne!(after, fixture_settings());
    assert!(
        after.contains("statusline.sh"),
        "the person's command is kept: {after}"
    );
    assert_eq!(settings(&home), fixture_settings());
    assert_eq!(listing(&home), before_files, "a plan writes nothing");
}

#[cfg(unix)]
#[test]
fn install_changes_only_the_status_command_and_keeps_the_old_one() {
    let home = limits_home("reporter-install");
    let core = desk_at(&home, TestClock::at(10, 0), UsageProbe::default());
    let fixture = fixture_settings();

    // Without the reviewed text, or with text that is not what the file holds: nothing written.
    let stale = fixture.replace("opus", "sonnet");
    let refused = reporter(
        &core,
        "agents.reporter.install",
        "claude",
        json!({ "before": stale }),
    );
    assert_eq!(code(refused.unwrap_err()), "invalid_params");
    let request = json!({ "id": 1, "method": "agents.reporter.install",
        "params": { "agent": "claude", "account": "1111111111111111", "scope": scope() } });
    assert!(serde_json::from_value::<desk_bridge::BridgeRequest>(request).is_err());
    assert_eq!(settings(&home), fixture);

    let plan = reporter(&core, "agents.reporter.plan", "claude", json!({})).unwrap();
    let done = reporter(
        &core,
        "agents.reporter.install",
        "claude",
        json!({ "before": fixture }),
    )
    .unwrap();
    assert_eq!(done["installed"], true);
    let written = settings(&home);
    assert_eq!(written, plan["after"].as_str().unwrap());

    // Every byte outside the status command's member is as it was.
    let at = fixture.find(OLD_COMMAND).unwrap();
    let (head, tail) = (&fixture[..at], &fixture[at + OLD_COMMAND.len()..]);
    assert!(written.starts_with(head), "{written}");
    assert!(written.ends_with(tail), "{written}");
    let parsed: Value = serde_json::from_str(&written).unwrap();
    let mut expected: Value = serde_json::from_str(&fixture).unwrap();
    expected["statusLine"]["command"] = parsed["statusLine"]["command"].clone();
    assert_eq!(parsed, expected);

    // The new command runs the reporter, then the person's own, whose line is what shows.
    let command = parsed["statusLine"]["command"].as_str().unwrap();
    let mut child = std::process::Command::new("sh")
        .arg("-c")
        .arg(command)
        .env("HOME", &home)
        .current_dir(&home)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    {
        use std::io::Write;
        child
            .stdin
            .take()
            .unwrap()
            .write_all(payload_text().as_bytes())
            .unwrap();
    }
    let out = child.wait_with_output().unwrap();
    assert!(out.status.success());
    assert_eq!(String::from_utf8(out.stdout).unwrap(), "~ work ~\n");
    let (claude, _) = account_ids(&core);
    let report: Value =
        serde_json::from_str(&fs::read_to_string(report_path(&home, &claude)).unwrap()).unwrap();
    assert_eq!(report, json!({ "rate_limits": payload()["rate_limits"] }));

    // The replaced bytes are in the file's history.
    let path = settings_path(&home)
        .display()
        .to_string()
        .replace('\\', "/");
    let folder = format!("{}/**", path.rsplit_once('/').unwrap().0);
    let read = json!({ "permission": "fs:read", "paths": [folder] });
    grant(&core, "desk", read.clone());
    let history = call(
        &core,
        "desk",
        "fs.history",
        json!({ "path": path, "scope": read }),
    )
    .unwrap();
    let versions = history["versions"].as_array().unwrap();
    assert_eq!(versions.len(), 1, "{history}");
    if let Some(version) = done.get("version") {
        assert_eq!(&versions[0]["id"], version);
    }
}

#[cfg(unix)]
#[test]
fn remove_restores_the_settings_byte_for_byte() {
    let home = limits_home("reporter-remove");
    let core = desk_at(&home, TestClock::at(10, 0), UsageProbe::default());
    let fixture = fixture_settings();
    reporter(
        &core,
        "agents.reporter.install",
        "claude",
        json!({ "before": fixture }),
    )
    .unwrap();
    let installed = reporter(&core, "agents.reporter.plan", "claude", json!({})).unwrap();
    assert_eq!(installed["installed"], true);
    assert_eq!(
        installed["after"], fixture,
        "the plan shows what remove leaves"
    );

    let removed = reporter(&core, "agents.reporter.remove", "claude", json!({})).unwrap();
    assert_eq!(removed["installed"], false);
    assert_eq!(settings(&home).as_bytes(), fixture.as_bytes());
    let plan = reporter(&core, "agents.reporter.plan", "claude", json!({})).unwrap();
    assert_eq!(plan["installed"], false);

    // A settings file the person changed after the install keeps their change; only the
    // reporter's part goes.
    reporter(
        &core,
        "agents.reporter.install",
        "claude",
        json!({ "before": fixture }),
    )
    .unwrap();
    let changed = settings(&home).replace("\"opus\"", "\"sonnet\"");
    fs::write(settings_path(&home), &changed).unwrap();
    reporter(&core, "agents.reporter.remove", "claude", json!({})).unwrap();
    assert_eq!(settings(&home), fixture.replace("\"opus\"", "\"sonnet\""));
}

#[test]
fn a_report_becomes_windows_with_source_reporter() {
    let home = limits_home("reporter-report");
    let core = desk_at(&home, TestClock::at(10, 0), UsageProbe::default());
    let deliveries = core.events().subscribe_addressed();
    counted_limits(&core);
    let (claude, _) = account_ids(&core);
    std::thread::sleep(Duration::from_millis(300));
    let _ = drain(&deliveries);

    let report = report_path(&home, &claude);
    fs::create_dir_all(report.parent().unwrap()).unwrap();
    let spare = report.with_extension("json.tmp");
    fs::write(
        &spare,
        json!({ "rate_limits": payload()["rate_limits"] }).to_string(),
    )
    .unwrap();
    let file = fs::File::options().write(true).open(&spare).unwrap();
    file.set_modified(on_the_day(9, 58)).unwrap();
    drop(file);
    fs::rename(&spare, &report).unwrap();

    let changed = wait_for(&deliveries, "agents.limits.changed");
    assert_eq!(
        changed.data()["accounts"],
        json!([{ "agent": "claude", "account": claude }])
    );
    let answer = limits(&core, json!({ "agent": "claude" }));
    let account = of(&answer, "claude");
    let five = window(account, "five_hour");
    assert_eq!(five["usedPercent"], 23.5);
    assert_eq!(five["windowMinutes"], 300);
    assert_eq!(five["resetsAt"], "2026-11-05T12:00:00Z");
    assert_eq!(five["asOf"], "2026-11-05T09:58:00Z");
    assert_eq!(five["source"], "reporter");
    assert_eq!(five["stale"], false);
    let week = window(account, "seven_day");
    assert_eq!(week["usedPercent"], 41.2);
    assert_eq!(week["windowMinutes"], 10080);
    assert_eq!(week["resetsAt"], "2026-11-09T00:00:00Z");
    std::thread::sleep(Duration::from_millis(500));
    assert!(
        named(&deliveries, "agents.limits.changed").is_empty(),
        "one event per report"
    );
}

#[test]
fn no_reporter_is_offered_where_limits_are_in_the_session_files_or_nowhere() {
    let home = limits_home("reporter-none");
    let core = desk_at(&home, TestClock::at(10, 0), UsageProbe::default());
    let plan = reporter(&core, "agents.reporter.plan", "codex", json!({})).unwrap();
    assert_eq!(plan, json!({ "supported": false, "installed": false }));
    let refused = reporter(
        &core,
        "agents.reporter.install",
        "codex",
        json!({ "before": "" }),
    );
    assert_eq!(code(refused.unwrap_err()), "unsupported");

    // A desk with no folder of its own has nowhere to keep the reporter or its reports.
    let mut options = options(&home);
    options.data = None;
    let bare = Core::new(roots(&home)).with_local_agents(LocalAgents::new(options));
    grant(&bare, "desk", scope());
    let plan = reporter(&bare, "agents.reporter.plan", "claude", json!({})).unwrap();
    assert_eq!(plan["supported"], false);
    let refused = reporter(
        &bare,
        "agents.reporter.install",
        "claude",
        json!({ "before": fixture_settings() }),
    );
    assert_eq!(code(refused.unwrap_err()), "unsupported");
    assert_eq!(settings(&home), fixture_settings());
}
