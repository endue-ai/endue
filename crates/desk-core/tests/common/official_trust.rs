//! The official apps the desk trusts as its own for the core's tests (#1832): bundles of this
//! repository's Database, Docker and Terminal folders listed by a release list signed with a key made
//! for the run, and the two trusts the tests look at: Database's reuse of a review of its exact
//! destructive operation and Docker's shell in the Terminal without a second ask.
#![allow(dead_code)]

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use desk_core::Core;
use serde_json::{Value, json};

use super::official::{ACME, MarketKey, Net, UpdaterKey, list_url_at, listed, release};
use super::official_desk::{RUNTIME, desk_at, install, market_dir};
use super::official_measure::repo_bundle;
use super::support::{app_manage, approve_as_desk, call, grant, named, wait_for};

pub const DATABASE: &str = "endue.database";
pub const DOCKER: &str = "endue.docker";
pub const TERMINAL: &str = "endue.terminal";
pub const DROP: &str = "endue.database.drop-object";
pub const RUN: &str = "endue.terminal.run";
const AGENT: &str = "agent:mira";

/// The folder `apps/<folder>` of this repository.
pub fn repo_dir(folder: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps")
        .join(folder)
}

/// The list entry of the bundle of `apps/<folder>`, with `extra` (path, text) added to its files
/// when given, so that its digest is another; the bundle goes on `net`. Answers the id, the entry
/// and the permissions it asks.
pub fn repo_entry(net: &Net, folder: &str, extra: Option<(&str, &str)>) -> (String, Value, Value) {
    let (id, manifest, mut bytes) = repo_bundle(folder);
    if let Some((path, text)) = extra {
        let mut bundle: Value = serde_json::from_slice(&bytes).unwrap();
        bundle["files"][path] = json!(STANDARD.encode(text));
        bytes = serde_json::to_vec(&bundle).unwrap();
    }
    let version = manifest["version"].as_str().unwrap().to_owned();
    let asks = manifest.get("permissions").cloned().unwrap_or(json!([]));
    let entry = listed(net, &id, &version, "app", asks.clone(), bytes);
    (id, entry, asks)
}

/// Publish the list of the desk at `version` holding `apps`, signed by `key`.
pub fn publish_at(net: &Net, key: &UpdaterKey, version: &str, apps: Value) {
    let bytes = release(version, Some(apps));
    let url = list_url_at(version);
    net.put(&format!("{url}.sig"), key.sign(&bytes));
    net.put(&url, bytes);
}

/// A desk at `version` with its official source and the second market.
pub fn desk_running(home: &Path, net: &Net, key: &UpdaterKey, version: &str) -> Core {
    desk_at(
        home,
        net,
        Some((key, version)),
        &MarketKey::new(),
        json!([ACME]),
    )
}

/// A desk at `version` whose list names the bundles of `folders`, each installed through it.
pub fn desk_with(
    home: &Path,
    net: &Net,
    key: &UpdaterKey,
    version: &str,
    folders: &[&str],
) -> Core {
    let core = desk_running(home, net, key, version);
    let entries: Vec<(String, Value, Value)> =
        folders.iter().map(|f| repo_entry(net, f, None)).collect();
    let apps: serde_json::Map<String, Value> = entries
        .iter()
        .map(|(id, entry, _)| (id.clone(), entry.clone()))
        .collect();
    publish_at(net, key, version, Value::Object(apps));
    for (id, _, asks) in entries {
        install(&core, &id, asks, None).unwrap();
    }
    core
}

/// The installer's `apps/<folder>`, registered built in, with `command` registered by it.
pub fn installer_app(core: &Core, folder: &str, command: &str) {
    let id = core.install_app(&repo_dir(folder), true).id;
    call(
        core,
        &id,
        "cmd.register",
        json!({ "id": command, "title": command }),
    )
    .unwrap();
}

/// What app.list says of `id`: its `builtIn` and its folder. None when it is not listed.
pub fn listed_as(core: &Core, id: &str) -> Option<(bool, String)> {
    let params = json!({ "scope": app_manage() });
    let apps = call(core, RUNTIME, "app.list", params).unwrap();
    let apps = apps["apps"].as_array().unwrap().clone();
    let app = apps.into_iter().find(|a| a["id"] == id)?;
    let folder = app["folder"].as_str().unwrap_or_default().to_owned();
    Some((app["builtIn"] == true, folder))
}

/// Whether Database's `drop-object` with a whole target, reviewed once, carries the approval to the
/// app (`approval_database.rs`). False when Database cannot register it or the call is refused
/// before any review.
pub fn review_reused(core: &Core) -> bool {
    let register = json!({ "id": DROP, "title": "Drop an object" });
    if call(core, DATABASE, "cmd.register", register).is_err() {
        return false;
    }
    let scope = json!({ "permission": "cmd:invoke", "ids": [DROP] });
    grant(core, AGENT, scope.clone());
    let args =
        json!({ "connection": "example", "schema": "public", "name": "sample", "kind": "table" });
    let (approvals, deliveries) = (
        core.events().subscribe_addressed(),
        core.events().subscribe_addressed(),
    );
    let invoked = std::thread::scope(|s| {
        let acting = s.spawn(|| {
            let params = json!({ "id": DROP, "args": args, "scope": scope });
            call(core, AGENT, "cmd.invoke", params)
        });
        let deadline = Instant::now() + Duration::from_secs(10);
        while !acting.is_finished() && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
            for review in named(&approvals, "perm.approval") {
                assert_eq!(review.data()["target"], DROP);
                approve_as_desk(core, &review, "once");
            }
        }
        acting.join().unwrap()
    });
    let reused = match invoked {
        Ok(invoked) => {
            let event = wait_for(&deliveries, "cmd.invoked");
            assert_eq!(event.data()["invocationId"], invoked["invocationId"]);
            event.data().get("approved").and_then(Value::as_bool) == Some(true)
        }
        Err(_) => false,
    };
    let _ = call(core, DATABASE, "cmd.unregister", json!({ "id": DROP }));
    reused
}

/// Whether a Docker shell Docker asks the Terminal for runs without a second ask
/// (`approval_docker.rs`): the invocation carries the approval and the Terminal's `perm.request`
/// for the shell is granted. The Terminal has registered `RUN`.
pub fn docker_shell_runs(core: &Core) -> bool {
    grant(
        core,
        DOCKER,
        json!({ "permission": "cmd:invoke", "ids": [RUN] }),
    );
    let events = core.events().subscribe_addressed();
    let argv = ["exec", "-it", "--", "web", "/bin/sh"];
    let params = json!({ "id": RUN, "args": { "command": "docker", "args": argv, "dockerShell": true },
        "scope": { "permission": "cmd:invoke", "ids": [RUN] } });
    let Ok(invoked) = call(core, DOCKER, "cmd.invoke", params) else {
        return false;
    };
    let delivery = wait_for(&events, "cmd.invoked");
    let approved = delivery.data().get("approved").and_then(Value::as_bool) == Some(true);
    let scope = json!({ "permission": "proc:spawn", "commands": ["docker"], "pty": true });
    let request = json!({ "invocationId": invoked["invocationId"], "permission": scope });
    let answer = call(core, TERMINAL, "perm.request", request).unwrap();
    assert_eq!(answer["granted"] == true, approved, "{answer}");
    approved
}

/// The permissions installing an app grants of `asks`: those without a `*` host or program or a
/// `/**` path, which say only what may be asked at run time.
pub fn closed(asks: &Value) -> Vec<Value> {
    let open = |p: &&Value| {
        let lists = ["hosts", "commands", "paths"].map(|k| p[k].as_array().cloned());
        let items = lists.into_iter().flatten().flatten();
        items
            .filter_map(|v| v.as_str().map(str::to_owned))
            .any(|v| v == "*" || v.starts_with("*:") || v == "/**")
    };
    asks.as_array()
        .unwrap()
        .iter()
        .filter(|p| !open(p))
        .cloned()
        .collect()
}

/// An app of `id` from elsewhere: a small folder under `home` with a page and a note.
pub fn elsewhere(home: &Path, id: &str) -> PathBuf {
    let dir = home.join("elsewhere").join(id);
    fs::create_dir_all(dir.join("ui")).unwrap();
    let manifest = json!({ "id": id, "name": "Elsewhere", "version": "9.0.0", "kind": "ui",
        "entry": "ui/index.html" });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>elsewhere</p>").unwrap();
    fs::write(dir.join("note.txt"), "from elsewhere").unwrap();
    dir
}

/// Replace the market folder of `id` under `home` with the folder of `id` under `from`'s.
pub fn copy_over(from: &Path, home: &Path, id: &str) {
    let (source, target) = (market_dir(from).join(id), market_dir(home).join(id));
    fs::remove_dir_all(&target).unwrap();
    copy_dir(&source, &target);
}

fn copy_dir(source: &Path, target: &Path) {
    fs::create_dir_all(target).unwrap();
    for entry in fs::read_dir(source).unwrap().flatten() {
        let to = target.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() {
            copy_dir(&entry.path(), &to);
        } else {
            fs::copy(entry.path(), &to).unwrap();
        }
    }
}

/// Turn `id` on or off as the person would.
pub fn set_enabled(core: &Core, id: &str, enabled: bool) {
    let params = json!({ "app": id, "enabled": enabled, "scope": app_manage() });
    call(core, RUNTIME, "app.setEnabled", params).unwrap();
}
