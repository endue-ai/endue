//! A desk for the tests of apps Eris makes (ADR 0947, ADR 0949): app.save into the local apps
//! folder, `always` grants kept in a file, an empty init.yaml for agents, and the desk as the one
//! perm:manage holder that hears prompts, so a test answers them. Built again on the same home, it
//! is the desk after a restart. And the shapes a made app declares.
#![allow(dead_code, unused_imports)]

#[path = "../support/mod.rs"]
pub mod support;

use std::fs;
use std::path::Path;
use std::sync::mpsc::Receiver;
use std::time::Duration;

use desk_bridge::BridgeError;
use desk_core::{Core, Delivery};
use serde_json::{Value, json};

pub use support::{Seen, call, drain, home, named, wait_for};

/// The desk's runtime, which saves made apps and answers prompts in these tests.
pub const RUNTIME: &str = "desk";
pub const APP: &str = "local.weather";
pub const ERIS: &str = "agent:eris";
pub const FORECAST: &str = "local.weather.forecast";

/// The desk of `home`, and the deliveries from its start on.
pub fn desk(home: &Path) -> (Core, Receiver<Delivery>) {
    let init = home.join("init.yaml");
    if !init.exists() {
        fs::write(&init, "").unwrap();
    }
    let core = Core::new(support::roots(home))
        .with_prompter(support::NeverAsk)
        .with_init_file(init)
        .with_app_store(home.join("data/apps.json"))
        .with_lock_file(home.join(".desk/apps.lock"))
        .with_market_dir(home.join("data/apps"))
        .with_grant_file(home.join("data/grants.json"));
    support::grant(&core, RUNTIME, support::app_manage());
    support::grant(&core, RUNTIME, support::manage());
    core.install_market_apps();
    core.install_temporary_apps();
    let deliveries = core.events().subscribe_addressed();
    (core, deliveries)
}

/// A made app's manifest, declaring `permissions` and `commands`.
pub fn made(permissions: Value, commands: Value) -> Value {
    let mut manifest = json!({
        "id": APP, "name": "Weather", "version": "0.1.0", "kind": "ui", "entry": "index.html",
        "surfaces": [{ "id": "main", "title": "Weather", "placement": "center" }],
        "permissions": permissions
    });
    if commands.as_array().is_some_and(|c| !c.is_empty()) {
        manifest["contributes"] = json!({ "commands": commands });
    }
    manifest
}

pub fn save(core: &Core, manifest: Value) -> Result<Value, BridgeError> {
    let files = json!([{ "path": "index.html", "text": "<!doctype html><p>weather</p>" }]);
    let params = json!({ "manifest": manifest, "files": files, "scope": support::app_manage() });
    call(core, RUNTIME, "app.save", params)
}

/// Whether app.list holds `id`.
pub fn listed(core: &Core, id: &str) -> Option<Value> {
    let params = json!({ "scope": support::app_manage() });
    let apps = call(core, RUNTIME, "app.list", params).unwrap();
    apps["apps"]
        .as_array()
        .unwrap()
        .iter()
        .find(|a| a["id"] == id)
        .cloned()
}

pub fn calendar_read() -> Value {
    json!({ "permission": "data:read", "kinds": ["event"], "sources": ["desk.calendar"] })
}

pub fn calendar_change() -> Value {
    json!({ "permission": "cmd:invoke", "ids": ["desk.calendar.save"] })
}

pub fn files_read() -> Value {
    json!({ "permission": "fs:read", "paths": ["/**"] })
}

pub fn files_change() -> Value {
    json!({ "permission": "fs:write", "paths": ["/**"] })
}

pub fn hosts(hosts: &[&str]) -> Value {
    json!({ "permission": "net:fetch", "hosts": hosts })
}

/// A command of the app's own, `local.weather.<name>`, with `marks` (readOnly, irreversible, risk).
pub fn command(name: &str, marks: Value) -> Value {
    let mut command = json!({
        "id": format!("{APP}.{name}"), "title": format!("The {name}"), "agent": true,
        "description": format!("Gives the {name}.")
    });
    command
        .as_object_mut()
        .unwrap()
        .extend(marks.as_object().cloned().unwrap_or_default());
    command
}

pub fn reads() -> Value {
    json!({ "readOnly": true })
}

pub fn sends() -> Value {
    json!({ "irreversible": true, "risk": "send" })
}

/// perm.request of `permission` as `caller`.
pub fn ask(core: &Core, caller: &str, permission: Value) -> Result<Value, BridgeError> {
    let params = json!({ "permission": permission, "reason": "To show the weather" });
    call(core, caller, "perm.request", params)
}

/// The desk answers prompt `id`.
pub fn answer(core: &Core, id: &Value, granted: bool) -> Result<Value, BridgeError> {
    let params = json!({ "promptId": id, "granted": granted, "scope": support::manage() });
    call(core, RUNTIME, "perm.answer", params)
}

/// The app's grants, as perm.query answers it.
pub fn grants(core: &Core) -> Vec<Value> {
    let held = call(core, APP, "perm.query", json!({})).unwrap();
    held["grants"].as_array().unwrap().clone()
}

/// The app registers its commands, as its page does once it is connected.
pub fn register(core: &Core, ids: &[&str]) {
    for id in ids {
        call(core, APP, "cmd.register", json!({ "id": id, "title": id })).unwrap();
    }
}

/// `caller` invokes command `id`.
pub fn invoke(core: &Core, caller: &str, id: &str) -> Result<Value, BridgeError> {
    let params =
        json!({ "id": id, "args": {}, "scope": { "permission": "cmd:invoke", "ids": [id] } });
    call(core, caller, "cmd.invoke", params)
}

/// No perm.prompt arrives in a moment.
pub fn no_prompt(deliveries: &Receiver<Delivery>) {
    std::thread::sleep(Duration::from_millis(150));
    assert!(named(deliveries, "perm.prompt").is_empty(), "no prompt");
}
