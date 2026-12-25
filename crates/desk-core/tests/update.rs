//! update.* served from a `desk_update::Updater` (ADR 0054): the status mapped onto the bridge's
//! shape, the channel from the person's settings, `update.changed` for the holders of
//! `update:manage` and the subscribers, and refusals when nothing waits.

mod support;

use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use desk_bridge::{BridgeError, ErrorCode};
use desk_core::Core;
use desk_update::stage::Stage;
use desk_update::verify::sha256_hex;
use desk_update::{Chosen, Config, Installer, Prefs, Transport, UpdateError, Updater};
use serde_json::{Value, json};
use support::*;

/// An origin that is never reachable, recording what was asked. It says so once nobody holds its
/// second lock, so a test can read a check that is still under way.
#[derive(Default)]
struct Offline(Mutex<Vec<String>>, Mutex<()>);

impl Transport for Offline {
    fn get(&self, url: &str) -> Result<Vec<u8>, UpdateError> {
        self.0.lock().unwrap().push(url.to_owned());
        drop(self.1.lock().unwrap());
        Err(UpdateError::Network("offline".to_owned()))
    }

    fn download(
        &self,
        url: &str,
        _: &mut dyn FnMut(u64, Option<u64>),
    ) -> Result<Vec<u8>, UpdateError> {
        self.get(url)
    }
}

struct Never;

impl Installer for Never {
    fn install(&self, _: &Chosen, _: &[u8]) -> Result<(), UpdateError> {
        Err(UpdateError::Refused("no installs in tests".to_owned()))
    }
}

fn manage() -> Value {
    json!({ "permission": "update:manage" })
}

/// A build of 0.2.0 kept in `dir` as an earlier run would have left it.
fn stage_build(dir: &Path) {
    let bytes = b"endue Desk 0.2.0".repeat(64);
    let chosen = Chosen {
        version: "0.2.0".to_owned(),
        commit: Some("c46d12b".to_owned()),
        date: Some("2026-11-20T09:12:00Z".to_owned()),
        notes: Some("https://github.com/endue-ai/Desk/releases/tag/v0.2.0".to_owned()),
        target: "linux-x86_64".to_owned(),
        url: "https://releases.example.test/desk/releases/0.2.0/desk.AppImage".to_owned(),
        file: "desk.AppImage".to_owned(),
        size: bytes.len() as u64,
        sha256: sha256_hex(&bytes),
        signature: "unchecked here".to_owned(),
        release: "https://releases.example.test/desk/releases/0.2.0/release.json".to_owned(),
    };
    Stage::open(dir).unwrap().put(&chosen, &bytes).unwrap();
}

/// A core whose updater runs `version` with its updates folder under `home`, and the origin's log.
fn desk(home: &Path, version: &str, init: Option<&str>) -> (Core, Arc<Offline>) {
    let origin = Arc::new(Offline::default());
    let config = Config {
        base: "https://releases.example.test/desk".to_owned(),
        pubkey: String::new(),
        version: version.to_owned(),
        commit: Some("fa7a4af".to_owned()),
        targets: vec!["linux-x86_64".to_owned()],
        dir: home.join("updates"),
    };
    let updater = Updater::new(config, origin.clone(), Arc::new(Never), Prefs::default()).unwrap();
    let mut core = Core::new(roots(home));
    if let Some(text) = init {
        let file = home.join(".desk/init.yaml");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(&file, text).unwrap();
        core = core.with_init_file(file);
    }
    let core = core.with_updater(updater);
    grant(&core, "desk", manage());
    (core, origin)
}

fn update(core: &Core, method: &str) -> Result<Value, BridgeError> {
    call(core, "desk", method, json!({ "scope": manage() }))
}

#[test]
fn status_maps_a_staged_build() {
    let home = home("update-staged");
    stage_build(&home.join("updates"));
    let (core, _) = desk(&home, "0.1.0", None);
    assert_eq!(
        update(&core, "update.status").unwrap(),
        json!({
            "state": "staged",
            "current": { "version": "0.1.0", "commit": "fa7a4af" },
            "channel": "stable",
            "release": {
                "version": "0.2.0",
                "commit": "c46d12b",
                "date": "2026-11-20T09:12:00Z",
                "notes": "https://github.com/endue-ai/Desk/releases/tag/v0.2.0"
            },
            "staged": true
        })
    );
}

#[test]
fn check_reads_the_channel_from_init_yaml() {
    let home = home("update-beta");
    let (core, origin) = desk(
        &home,
        "0.1.0",
        Some("settings:\n  desk.update.channel: beta\n"),
    );
    let held = origin.1.lock().unwrap();
    let answer = update(&core, "update.check").unwrap();
    assert_eq!(answer["state"], "checking");
    assert_eq!(answer["channel"], "beta");
    drop(held);
    let started = Instant::now();
    while origin.0.lock().unwrap().is_empty() {
        assert!(
            started.elapsed() < Duration::from_secs(10),
            "the check never reached the origin"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
    let asked = origin.0.lock().unwrap().clone();
    assert_eq!(
        asked[0],
        "https://releases.example.test/desk/channels/beta/index.json"
    );
}

#[test]
fn without_a_channel_a_desk_follows_the_channel_its_build_came_from() {
    let (canary, _) = desk(&home("update-canary"), "0.2.1-pre.4", None);
    assert_eq!(
        update(&canary, "update.status").unwrap()["channel"],
        "canary"
    );
    // A line's candidate follows beta, never canary, which lists Tauri builds (#98).
    let (candidate, _) = desk(&home("update-candidate"), "0.2.0-rc.7", None);
    assert_eq!(
        update(&candidate, "update.status").unwrap()["channel"],
        "beta"
    );
    let (stable, _) = desk(&home("update-stable"), "0.2.0", None);
    assert_eq!(
        update(&stable, "update.status").unwrap()["channel"],
        "stable"
    );
    // The person's setting wins over the version.
    let (chosen, _) = desk(
        &home("update-candidate-canary"),
        "0.2.0-rc.7",
        Some("settings:\n  desk.update.channel: canary\n"),
    );
    assert_eq!(
        update(&chosen, "update.status").unwrap()["channel"],
        "canary"
    );
}

#[test]
fn update_changed_reaches_manage_holders_and_subscribers_only() {
    let home = home("update-changed");
    let (core, _) = desk(&home, "0.1.0", None);
    let watcher = "example.watcher";
    grant(
        &core,
        watcher,
        json!({ "permission": "events:subscribe", "names": ["update.changed"] }),
    );
    let scope = json!({ "permission": "events:subscribe", "names": ["update.changed"] });
    call(
        &core,
        watcher,
        "events.subscribe",
        json!({ "names": ["update.changed"], "scope": scope }),
    )
    .unwrap();
    let core = Arc::new(core);
    let deliveries = core.events().subscribe_addressed();
    core.start_updates();
    update(&core, "update.check").unwrap();
    let checking = wait_for(&deliveries, "update.changed");
    assert_eq!(checking.data()["state"], "checking");
    let failed = wait_for(&deliveries, "update.changed");
    assert_eq!(failed.data()["state"], "failed");
    assert!(
        failed.data()["reason"]
            .as_str()
            .unwrap()
            .contains("offline")
    );
    for seen in [&checking, &failed] {
        assert!(seen.is_for("desk") && seen.is_for(watcher), "{seen:?}");
        assert!(!seen.is_for("example.other"), "{seen:?}");
    }
}

#[test]
fn download_and_apply_refuse_when_nothing_waits() {
    let home = home("update-refuse");
    let (core, _) = desk(&home, "0.1.0", None);
    for method in ["update.download", "update.apply"] {
        let refused = update(&core, method).unwrap_err();
        assert_eq!(refused.code, ErrorCode::InvalidParams, "{method}");
    }
    let stranger = call(
        &core,
        "example.other",
        "update.status",
        json!({ "scope": manage() }),
    );
    assert_eq!(stranger.unwrap_err().code, ErrorCode::PermissionDenied);
}

#[test]
fn set_channel_changes_the_index_the_next_check_reads() {
    let home = home("update-set-channel");
    let (core, origin) = desk(&home, "0.1.0", None);
    assert_eq!(update(&core, "update.status").unwrap()["channel"], "stable");
    let params = json!({ "channel": "beta", "scope": manage() });
    let answer = call(&core, "desk", "update.setChannel", params).unwrap();
    assert_eq!(answer["channel"], "beta");
    // The person's setting, as settings.get reads it.
    let setting = call(
        &core,
        "desk",
        "settings.get",
        json!({ "key": "update.channel" }),
    )
    .unwrap();
    assert_eq!(setting["value"], "beta");

    update(&core, "update.check").unwrap();
    let started = Instant::now();
    while origin.0.lock().unwrap().is_empty() {
        assert!(
            started.elapsed() < Duration::from_secs(10),
            "the check never reached the origin"
        );
        std::thread::sleep(Duration::from_millis(10));
    }
    let asked = origin.0.lock().unwrap().clone();
    assert_eq!(
        asked[0],
        "https://releases.example.test/desk/channels/beta/index.json"
    );

    // Only a holder of update:manage may switch.
    let params = json!({ "channel": "canary", "scope": manage() });
    let refused = call(&core, "example.notes", "update.setChannel", params).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert_eq!(update(&core, "update.status").unwrap()["channel"], "beta");
}

#[test]
fn later_keeps_the_staged_build_across_a_restart() {
    let home = home("update-later");
    stage_build(&home.join("updates"));
    {
        let (core, _) = desk(&home, "0.1.0", None);
        let status = update(&core, "update.status").unwrap();
        assert_eq!(status["state"], "staged");
        assert_eq!(status["release"]["version"], "0.2.0");
    }
    // "Later" leaves the build where it is: the next start finds it staged again.
    let (core, _) = desk(&home, "0.1.0", None);
    let status = update(&core, "update.status").unwrap();
    assert_eq!(status["state"], "staged");
    assert_eq!(status["release"]["version"], "0.2.0");
    assert_eq!(status["staged"], true);
}

#[test]
fn startup_consumes_only_the_chosen_staged_version_and_rechecks_its_bytes() {
    for (choice, attempted) in [("0.2.0", true), ("0.3.0", false)] {
        let home = home(&format!("update-restart-{choice}"));
        stage_build(&home.join("updates"));
        let settings = home.join("settings.json");
        let (previous, _) = desk(&home, "0.1.0", None);
        let previous = previous.with_settings_file(settings.clone());
        call(
            &previous,
            "desk",
            "settings.set",
            json!({"key":"update.on-restart","value":choice}),
        )
        .unwrap();
        drop(previous);
        let (next, _) = desk(&home, "0.1.0", None);
        let next = Arc::new(next.with_settings_file(settings));
        next.start_updates();
        let choice = call(
            &next,
            "desk",
            "settings.get",
            json!({"key":"update.on-restart"}),
        )
        .unwrap();
        assert!(
            choice["value"].is_null(),
            "consume the choice even if the stage changed"
        );
        if attempted {
            let deadline = Instant::now() + Duration::from_secs(3);
            loop {
                let status = update(&next, "update.status").unwrap();
                if status["state"] == "failed" {
                    assert_eq!(
                        status["staged"], false,
                        "the fixture's signature is invalid"
                    );
                    break;
                }
                assert!(
                    Instant::now() < deadline,
                    "an authorized restart must verify its staged bytes"
                );
                std::thread::sleep(Duration::from_millis(5));
            }
        } else {
            assert_eq!(update(&next, "update.status").unwrap()["state"], "staged");
        }
    }
}

#[test]
fn a_restart_does_not_install_if_consent_cannot_be_consumed_on_disk() {
    let home = home("update-restart-readonly");
    stage_build(&home.join("updates"));
    let settings = home.join("settings-dir/settings.json");
    let (core, _) = desk(&home, "0.1.0", None);
    let core = Arc::new(core.with_settings_file(settings.clone()));
    call(
        &core,
        "desk",
        "settings.set",
        json!({"key":"update.on-restart","value":"0.2.0"}),
    )
    .unwrap();
    // A file in place of the settings directory makes the next atomic save fail on every OS.
    let parent = settings.parent().unwrap();
    fs::rename(parent, home.join("saved-settings")).unwrap();
    fs::write(parent, b"unwritable directory").unwrap();
    core.start_updates();
    assert_eq!(update(&core, "update.status").unwrap()["state"], "staged");
    let saved = call(
        &core,
        "desk",
        "settings.get",
        json!({"key":"update.on-restart"}),
    )
    .unwrap();
    assert_eq!(saved["value"], "0.2.0");
}
