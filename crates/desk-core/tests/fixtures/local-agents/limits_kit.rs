//! What the limits and reporter tests share (#864): the hand-written homes of `limits/` copied into
//! a fresh home, a core over them on the tests' own clock with its history and usage events on, and
//! the lines and files the programs and the reporter write. Used beside `kit.rs`.
#![allow(dead_code)]

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use desk_app_host::Clock;
use desk_core::{Core, LocalAgents, UsageProbe};
use serde_json::{Value, json};

use crate::kit::{agents, options, scope};
use crate::support::{grant, home, roots};

/// The Codex session of the fixtures: three readings of its two windows, at 09:10, 09:25, 09:40.
pub const X5: &str = "ccccccc1-0000-4000-8000-000000000001";
/// When the primary (five-hour) and secondary (weekly) windows reset, in seconds.
pub const PRIMARY_RESETS: i64 = 1_793_884_800;
pub const SECONDARY_RESETS: i64 = 1_794_294_000;
/// 2026-11-05T00:00:00Z, the fixtures' day, in seconds.
const DAY: u64 = 1_793_836_800;

/// A time on the fixtures' day, 2026-11-05, in UTC.
pub fn on_the_day(hour: u64, minute: u64) -> SystemTime {
    UNIX_EPOCH + Duration::from_secs(DAY + hour * 3600 + minute * 60)
}

/// The tests' own clock, set where a test needs it.
pub struct TestClock(Mutex<SystemTime>);

impl TestClock {
    pub fn at(hour: u64, minute: u64) -> Arc<Self> {
        Arc::new(Self(Mutex::new(on_the_day(hour, minute))))
    }

    pub fn set(&self, hour: u64, minute: u64) {
        *self.0.lock().unwrap() = on_the_day(hour, minute);
    }
}

impl Clock for TestClock {
    fn now(&self) -> SystemTime {
        *self.0.lock().unwrap()
    }
}

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/local-agents/limits")
}

fn copy(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let target = to.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), target).unwrap();
        }
    }
}

/// A fresh home holding the limits fixtures as `~/.claude` and `~/.codex`.
pub fn limits_home(tag: &str) -> PathBuf {
    let home = home(tag);
    copy(&fixtures().join("claude"), &home.join(".claude"));
    copy(&fixtures().join("codex"), &home.join(".codex"));
    home
}

/// A core over `home`'s agents on `clock`, keeping fs history, `desk` holding agents:manage.
pub fn desk_at(home: &Path, clock: Arc<TestClock>, probe: UsageProbe) -> Arc<Core> {
    let agents = LocalAgents::new(options(home)).with_probe(probe);
    let core = Core::new(roots(home))
        .with_local_agents(agents)
        .with_clock(clock)
        .with_history_dir(home.join("data/history"));
    let core = Arc::new(core);
    grant(&core, "desk", scope());
    core.start_local_agents();
    core
}

pub fn limits(core: &Core, params: Value) -> Value {
    agents(core, "agents.limits", params).unwrap()
}

/// The limits of `agent`'s account in an agents.limits answer.
pub fn of<'a>(answer: &'a Value, agent: &str) -> &'a Value {
    answer["limits"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["agent"] == agent)
        .unwrap_or_else(|| panic!("no {agent} account in {answer}"))
}

/// One window of an account's limits.
pub fn window<'a>(account: &'a Value, id: &str) -> &'a Value {
    account["windows"]
        .as_array()
        .unwrap()
        .iter()
        .find(|w| w["id"] == id)
        .unwrap_or_else(|| panic!("no window {id} in {account}"))
}

/// agents.limits once Codex's windows are read, after the first count.
pub fn counted_limits(core: &Core) -> Value {
    for _ in 0..200 {
        let answer = limits(core, json!({}));
        if !of(&answer, "codex")["windows"]
            .as_array()
            .unwrap()
            .is_empty()
        {
            return answer;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    panic!("Codex's windows were never read");
}

/// Once the first count is done and its derived cache written, so that what the core writes on
/// its own is on disk before a test lists the home.
pub fn settled(core: &Core, home: &Path) {
    counted_limits(core);
    let cache = home.join("data/agents/usage.json");
    for _ in 0..200 {
        if cache.exists() {
            return;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    panic!("the first count never wrote its cache");
}

pub fn codex_file(home: &Path) -> PathBuf {
    home.join(".codex/sessions/2026/11/05")
        .join(format!("rollout-2026-11-05T09-00-00-{X5}.jsonl"))
}

/// A Codex token count at `at` with the session's running `total`; with `windows`, the primary and
/// secondary windows' used percents it states beside it.
pub fn codex_count(at: &str, total: u64, windows: Option<(f64, f64, i64)>) -> Value {
    let limits = windows.map_or(Value::Null, |(primary, secondary, resets)| {
        json!({ "limit_id": "codex", "limit_name": null,
            "primary": { "used_percent": primary, "window_minutes": 300, "resets_at": resets },
            "secondary": { "used_percent": secondary, "window_minutes": 10080,
                "resets_at": SECONDARY_RESETS },
            "credits": { "has_credits": false, "unlimited": false, "balance": "0" },
            "plan_type": "pro" })
    });
    json!({ "timestamp": at, "type": "event_msg", "payload": { "type": "token_count",
        "info": { "total_token_usage": { "input_tokens": total - 100, "cached_input_tokens": 0,
                "output_tokens": 100, "reasoning_output_tokens": 0, "total_tokens": total },
            "last_token_usage": { "input_tokens": 900, "cached_input_tokens": 0,
                "output_tokens": 100, "reasoning_output_tokens": 0, "total_tokens": 1000 } },
        "rate_limits": limits } })
}

/// The status line payload as Claude Code hands it to its status command.
pub fn payload_text() -> String {
    fs::read_to_string(fixtures().join("payload.json")).unwrap()
}

pub fn payload() -> Value {
    serde_json::from_str(&payload_text()).unwrap()
}

/// The person's settings file as the fixture holds it.
pub fn fixture_settings() -> String {
    fs::read_to_string(fixtures().join("claude/settings.json")).unwrap()
}

pub fn settings_path(home: &Path) -> PathBuf {
    home.join(".claude/settings.json")
}

/// The reporter's file for an account.
pub fn report_path(home: &Path, account: &str) -> PathBuf {
    home.join("data/agents/limits")
        .join(format!("{account}.json"))
}

/// The reporter script as the core keeps it.
pub fn reporter_script() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("src/local_agents/limits/reporter.sh")
}

/// Every file under `dir`, relative, sorted.
pub fn listing(dir: &Path) -> Vec<String> {
    fn walk(root: &Path, dir: &Path, out: &mut Vec<String>) {
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        for entry in entries {
            let path = entry.unwrap().path();
            if path.is_dir() {
                walk(root, &path, out);
            } else {
                out.push(path.strip_prefix(root).unwrap().display().to_string());
            }
        }
    }
    let mut out = Vec::new();
    walk(dir, dir, &mut out);
    out.sort();
    out
}
