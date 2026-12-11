//! What the usage and accounts code may touch (#863): only the programs' session folders, their
//! own records of who they are, and the desk's own files; never a credential, never the network,
//! and nothing started.

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
#[path = "fixtures/local-agents/limits_kit.rs"]
mod limits_kit;
mod support;

use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};

use desk_core::{UsageProbe, UsageReads};
use kit::*;
use serde_json::json;

#[test]
fn the_readers_open_only_allow_listed_paths() {
    let home = usage_home("usage-boundary");
    // What a credential looks like where each program keeps one, and a browser's and a
    // keychain's stores beside them. Written here, so nothing like a credential is committed.
    let planted = [
        home.join(".claude/.credentials.json"),
        home.join(".codex/auth.json"),
        home.join("Library/Keychains/login.keychain-db"),
        home.join(".config/google-chrome/Default/Cookies"),
    ];
    for path in &planted {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "{\"token\":\"not-a-real-one\"}").unwrap();
    }
    let reads = Arc::new(Mutex::new(UsageReads::default()));
    let probe = UsageProbe {
        reads: Some(reads.clone()),
        ..UsageProbe::default()
    };
    let core = desk_with(&home, probe);
    let deliveries = core.events().subscribe_addressed();
    complete(&core, &deliveries, "session");
    agents(&core, "agents.accounts", json!({})).unwrap();

    let opened = reads.lock().unwrap().opened.clone();
    assert!(!opened.is_empty());
    for path in &planted {
        assert!(!opened.contains(path), "{} was opened", path.display());
    }
    let allowed = |path: &Path| {
        let under = |dir: &str| path.starts_with(home.join(dir));
        let name = path.file_name().unwrap().to_string_lossy();
        (under(".claude/projects") && name.ends_with(".jsonl"))
            || (under(".codex/sessions") && name.starts_with("rollout-"))
            || (under(".codex/archived_sessions") && name.starts_with("rollout-"))
            || path == home.join(".claude/.claude.json")
            || under("data/agents")
    };
    for path in &opened {
        assert!(allowed(path), "{} is not on the allow-list", path.display());
    }
}

/// What a credential looks like where each program keeps one, and a browser's and a keychain's
/// stores beside them, under `home`. Written here, so nothing like a credential is committed.
fn plant(home: &Path) -> Vec<std::path::PathBuf> {
    let planted = vec![
        home.join(".claude/.credentials.json"),
        home.join(".codex/auth.json"),
        home.join("Library/Keychains/login.keychain-db"),
        home.join(".config/google-chrome/Default/Cookies"),
    ];
    for path in &planted {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, "{\"token\":\"not-a-real-one\"}").unwrap();
    }
    planted
}

#[test]
fn the_limits_and_reporter_code_open_only_allow_listed_paths() {
    use limits_kit::*;
    let home = limits_home("limits-boundary");
    let planted = plant(&home);
    let reads = Arc::new(Mutex::new(UsageReads::default()));
    let probe = UsageProbe {
        reads: Some(reads.clone()),
        ..UsageProbe::default()
    };
    let core = desk_at(&home, TestClock::at(10, 0), probe);
    counted_limits(&core);
    let (claude, _) = account_ids(&core);
    let ask = |method: &str, extra: serde_json::Value| {
        let mut params = json!({ "agent": "claude", "account": claude });
        for (key, value) in extra.as_object().unwrap() {
            params[key] = value.clone();
        }
        agents(&core, method, params).unwrap()
    };
    let plan = ask("agents.reporter.plan", json!({}));
    if plan["supported"] == true {
        ask(
            "agents.reporter.install",
            json!({ "before": plan["before"] }),
        );
        ask("agents.reporter.plan", json!({}));
        ask("agents.reporter.remove", json!({}));
    }
    let report = report_path(&home, &claude);
    fs::create_dir_all(report.parent().unwrap()).unwrap();
    fs::write(
        &report,
        json!({ "rate_limits": payload()["rate_limits"] }).to_string(),
    )
    .unwrap();
    limits(&core, json!({}));

    let opened = reads.lock().unwrap().opened.clone();
    assert!(opened.contains(&settings_path(&home)) || plan["supported"] == false);
    for path in &planted {
        assert!(!opened.contains(path), "{} was opened", path.display());
    }
    let allowed = |path: &Path| {
        let under = |dir: &str| path.starts_with(home.join(dir));
        let name = path.file_name().unwrap().to_string_lossy();
        (under(".claude/projects") && name.ends_with(".jsonl"))
            || (under(".codex/sessions") && name.starts_with("rollout-"))
            || (under(".codex/archived_sessions") && name.starts_with("rollout-"))
            || path == home.join(".claude/.claude.json")
            || path == settings_path(&home)
            || under("data/agents")
    };
    for path in &opened {
        assert!(allowed(path), "{} is not on the allow-list", path.display());
    }
}

#[test]
fn the_usage_code_names_no_network_and_spawns_nothing() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/local_agents");
    let files = ["usage.rs", "usage", "accounts.rs", "limits.rs", "limits"];
    let mut sources = Vec::new();
    for name in files {
        let path = dir.join(name);
        if path.is_dir() {
            for entry in fs::read_dir(&path).unwrap() {
                sources.push(entry.unwrap().path());
            }
        } else {
            assert!(path.is_file(), "{} is missing", path.display());
            sources.push(path);
        }
    }
    for path in sources {
        let text = fs::read_to_string(&path).unwrap();
        for banned in [
            "std::net",
            "desk_sys::net",
            "desk_platform",
            "desk_brain",
            "std::process",
            "desk_sys::proc",
            "Command::new",
        ] {
            assert!(!text.contains(banned), "{} names {banned}", path.display());
        }
    }
}
