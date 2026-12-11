//! agents.limits (#864): each account's limit windows as the program last stated them, never
//! guessed: Codex's from its session files (the newest reading of each window, its earlier ones of
//! the last hour as samples), stale by age or by its reset on the tests' own clock, and
//! agents.limits.changed once per changed account per burst.

#[path = "fixtures/local-agents/kit.rs"]
mod kit;
#[path = "fixtures/local-agents/limits_kit.rs"]
mod limits_kit;
mod support;

use std::fs::OpenOptions;
use std::io::Write;
use std::time::Duration;

use desk_core::{Core, UsageProbe};
use kit::*;
use limits_kit::*;
use serde_json::{Value, json};
use support::*;

fn code(error: desk_bridge::BridgeError) -> Value {
    serde_json::to_value(error).unwrap()["code"].clone()
}

fn append(home: &std::path::Path, values: &[Value]) {
    let mut file = OpenOptions::new()
        .append(true)
        .open(codex_file(home))
        .unwrap();
    file.write_all(lines(values).as_bytes()).unwrap();
}

/// agents.limits once `check` holds of it, counting again on each ask.
fn until(core: &Core, check: impl Fn(&Value) -> bool) -> Value {
    for _ in 0..200 {
        let answer = limits(core, json!({}));
        if check(&answer) {
            return answer;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    panic!("agents.limits never came to what the test waits for");
}

#[test]
fn limits_answer_the_newest_record_of_each_window() {
    let home = limits_home("limits-newest");
    let core = desk_at(&home, TestClock::at(9, 45), UsageProbe::default());
    let answer = counted_limits(&core);
    let codex = of(&answer, "codex");
    assert_eq!(codex["plan"], "pro");
    assert_eq!(codex["capability"]["limits"], true);
    assert_eq!(codex["windows"].as_array().unwrap().len(), 2);

    let primary = window(codex, "primary");
    assert_eq!(primary["usedPercent"], 100.0);
    assert_eq!(primary["windowMinutes"], 300);
    assert_eq!(primary["resetsAt"], "2026-11-05T13:20:00Z");
    assert_eq!(primary["asOf"], "2026-11-05T09:40:00Z");
    assert_eq!(primary["source"], "session");
    assert_eq!(primary["stale"], false);
    assert!(primary.get("staleReason").is_none());
    assert_eq!(
        primary["samples"],
        json!([
            { "at": "2026-11-05T09:10:00Z", "usedPercent": 41.0 },
            { "at": "2026-11-05T09:25:00Z", "usedPercent": 72.5 }
        ])
    );
    let secondary = window(codex, "secondary");
    assert_eq!(secondary["usedPercent"], 15.0);
    assert_eq!(secondary["windowMinutes"], 10080);
    assert_eq!(secondary["resetsAt"], "2026-11-10T07:00:00Z");
    assert_eq!(secondary["asOf"], "2026-11-05T09:40:00Z");
    assert_eq!(secondary["source"], "session");

    let only_codex = limits(&core, json!({ "agent": "codex" }));
    let agents: Vec<&Value> = only_codex["limits"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| &a["agent"])
        .collect();
    assert_eq!(agents, [&json!("codex")]);
    let (claude, _) = account_ids(&core);
    let only_claude = limits(&core, json!({ "account": claude }));
    assert_eq!(only_claude["limits"].as_array().unwrap().len(), 1);
    assert_eq!(only_claude["limits"][0]["agent"], "claude");
}

#[test]
fn an_account_without_a_record_has_no_windows_and_its_capability() {
    let home = limits_home("limits-none");
    let core = desk_at(&home, TestClock::at(9, 45), UsageProbe::default());
    let answer = counted_limits(&core);
    let claude = of(&answer, "claude");
    assert_eq!(claude["windows"], json!([]));
    for key in ["tokens", "limits", "account"] {
        assert!(claude["capability"][key].is_boolean(), "{key}");
    }
    assert_eq!(claude["capability"]["account"], true);
}

#[test]
fn a_window_is_stale_by_age_or_by_its_reset_and_a_fresh_record_clears_both() {
    let home = limits_home("limits-stale");
    let clock = TestClock::at(9, 56);
    let core = desk_at(&home, clock.clone(), UsageProbe::default());
    let answer = counted_limits(&core);
    // 16 minutes old, and no session of the account was active since: not stale.
    let primary = window(of(&answer, "codex"), "primary").clone();
    assert_eq!(primary["stale"], false, "{primary}");

    // A turn of the account after the reading, with no limits beside it.
    append(
        &home,
        &[codex_count("2026-11-05T09:50:00.000Z", 5100, None)],
    );
    let aged = until(&core, |a| {
        window(of(a, "codex"), "primary")["stale"] == true
    });
    let primary = window(of(&aged, "codex"), "primary");
    assert_eq!(primary["staleReason"], "aged");
    assert_eq!(primary["usedPercent"], 100.0);

    // Past the primary window's reset with no newer reading: stale by its reset, its last
    // percent kept; the weekly window has not reset and is stale by age.
    clock.set(13, 21);
    let reset = limits(&core, json!({}));
    let primary = window(of(&reset, "codex"), "primary");
    assert_eq!(primary["stale"], true);
    assert_eq!(primary["staleReason"], "reset");
    assert_eq!(primary["usedPercent"], 100.0);
    assert_eq!(
        window(of(&reset, "codex"), "secondary")["staleReason"],
        "aged"
    );

    // A fresh reading clears both.
    let next = PRIMARY_RESETS + 5 * 3600;
    append(
        &home,
        &[codex_count(
            "2026-11-05T13:21:00.000Z",
            6100,
            Some((2.0, 16.0, next)),
        )],
    );
    let fresh = until(&core, |a| {
        window(of(a, "codex"), "primary")["asOf"] == "2026-11-05T13:21:00Z"
    });
    for id in ["primary", "secondary"] {
        let w = window(of(&fresh, "codex"), id);
        assert_eq!(w["stale"], false, "{w}");
        assert!(w.get("staleReason").is_none(), "{w}");
    }
    assert_eq!(window(of(&fresh, "codex"), "primary")["usedPercent"], 2.0);
    assert_eq!(
        window(of(&fresh, "codex"), "primary")["resetsAt"],
        "2026-11-05T18:20:00Z"
    );
}

#[test]
fn limits_changed_fires_once_per_account_per_burst() {
    let home = limits_home("limits-changed");
    let core = desk_at(&home, TestClock::at(10, 0), UsageProbe::default());
    let subscribe = json!({ "permission": "events:subscribe", "names": ["agents.limits.changed"] });
    grant(&core, NOTES, subscribe.clone());
    call(
        &core,
        NOTES,
        "events.subscribe",
        json!({ "names": ["agents.limits.changed"], "scope": subscribe }),
    )
    .unwrap();
    let deliveries = core.events().subscribe_addressed();
    counted_limits(&core);
    let (_, codex) = account_ids(&core);
    std::thread::sleep(Duration::from_millis(300));
    let _ = drain(&deliveries);

    // Ten readings in one write: one event, to the holder and to the subscriber.
    let burst: Vec<Value> = (0..10u64)
        .map(|n| {
            let at = format!("2026-11-05T09:5{n}:00.000Z");
            let used = 1.0 + 0.5 * n as f64;
            codex_count(&at, 5000 + n * 1000, Some((used, 15.0, PRIMARY_RESETS)))
        })
        .collect();
    append(&home, &burst);
    until(&core, |a| {
        window(of(a, "codex"), "primary")["asOf"] == "2026-11-05T09:59:00Z"
    });
    std::thread::sleep(Duration::from_millis(500));
    let changed = named(&deliveries, "agents.limits.changed");
    assert_eq!(changed.len(), 1, "{changed:?}");
    assert_eq!(
        changed[0].data()["accounts"],
        json!([{ "agent": "codex", "account": codex }])
    );
    assert!(changed[0].is_for("desk"));
    assert!(changed[0].is_for(NOTES));

    // A burst that states every window as it was: usage moves, no limits event.
    let same: Vec<Value> = (0..10u64)
        .map(|n| {
            let at = format!("2026-11-05T10:0{n}:00.000Z");
            codex_count(&at, 20000 + n * 1000, Some((5.5, 15.0, PRIMARY_RESETS)))
        })
        .collect();
    append(&home, &same);
    let _ = wait_for(&deliveries, "agents.usage.changed");
    limits(&core, json!({}));
    std::thread::sleep(Duration::from_millis(500));
    assert!(named(&deliveries, "agents.limits.changed").is_empty());
}

#[test]
fn limits_and_the_reporter_need_agents_manage() {
    let home = limits_home("limits-perm");
    let core = desk_at(&home, TestClock::at(10, 0), UsageProbe::default());
    let (claude, _) = account_ids(&core);
    let calls = [
        ("agents.limits", json!({ "scope": scope() })),
        (
            "agents.reporter.plan",
            json!({ "agent": "claude", "account": claude, "scope": scope() }),
        ),
        (
            "agents.reporter.install",
            json!({ "agent": "claude", "account": claude, "before": "", "scope": scope() }),
        ),
        (
            "agents.reporter.remove",
            json!({ "agent": "claude", "account": claude, "scope": scope() }),
        ),
    ];
    let bare = Core::new(roots(&home));
    grant(&bare, "desk", scope());
    for (method, params) in calls {
        let refused = call(&core, NOTES, method, params.clone()).unwrap_err();
        assert_eq!(code(refused), "permission_denied", "{method}");
        let unsupported = call(&bare, "desk", method, params).unwrap_err();
        assert_eq!(code(unsupported), "unsupported", "{method}");
    }
    assert_eq!(
        std::fs::read_to_string(settings_path(&home)).unwrap(),
        fixture_settings()
    );
}
