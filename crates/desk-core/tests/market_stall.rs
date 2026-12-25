//! A bundle download waits on bytes, not on time (issue 1807): served slowly but steadily it
//! installs, however long it takes; one that stops sending fails after the core's stall limit with a
//! line that names the host and says it stalled, and nothing of it lands. The market is a server on
//! 127.0.0.1 that the core reaches through desk-sys `net`, by plain http as a test asks, with the
//! stall limit shortened for the test; nothing here touches the network.
//! The plain http seam exists in debug builds only, so a release build skips this file.
#![cfg(debug_assertions)]

mod support;

use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::thread;
use std::time::{Duration, Instant};

use desk_core::Core;
use desk_update::verify::sha256_hex;
use serde_json::{Value, json};
use support::{app_manage, call, grant, home, roots};

const RUNTIME: &str = "desk";
/// The core's stall limit in this test.
const STALL: Duration = Duration::from_millis(500);
/// The gap between two pieces of the slow bundle: well inside the stall limit.
const GAP: Duration = Duration::from_millis(40);
/// The slow bundle comes in this many pieces, so it takes `PIECES * GAP`, longer than the limit.
const PIECES: usize = 30;

fn bundle(id: &str) -> Vec<u8> {
    let manifest = json!({
        "id": id, "name": id, "version": "1.0.0", "kind": "view", "permissions": [],
        "view": {
            "id": id, "version": "1.0.0", "title": "Board",
            "requires": { "tasks": { "kinds": ["task"] } },
            "layout": { "type": "list", "binding": { "kinds": ["task"], "sources": ["$tasks"] } }
        }
    });
    let bundle = json!({ "format": "desk-app/1", "manifest": manifest, "files": {} });
    serde_json::to_vec_pretty(&bundle).unwrap()
}

/// The market's server, one for the whole test binary: `/index.json` lists both bundles,
/// `/slow.desk-app` comes in `PIECES` pieces `GAP` apart, `/stalled.desk-app` half and then nothing.
fn market() -> u16 {
    static PORT: OnceLock<u16> = OnceLock::new();
    *PORT.get_or_init(|| {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut stream) = stream else { return };
                thread::spawn(move || {
                    let _ = stream.set_nodelay(true);
                    let mut reader = BufReader::new(stream.try_clone().unwrap());
                    let mut path = String::new();
                    loop {
                        let mut line = String::new();
                        if reader.read_line(&mut line).unwrap_or(0) == 0
                            || line.trim_end().is_empty()
                        {
                            break;
                        }
                        if path.is_empty() {
                            path = line.split_whitespace().nth(1).unwrap_or("/").to_owned();
                        }
                    }
                    let (bytes, slow) = match path.as_str() {
                        "/index.json" => (index(port), false),
                        "/slow.desk-app" => (bundle("acme.slow"), true),
                        "/stalled.desk-app" => (bundle("acme.stalled"), false),
                        _ => {
                            let _ = stream.write_all(NOT_FOUND.as_bytes());
                            return;
                        }
                    };
                    let head = format!(
                        "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n",
                        bytes.len()
                    );
                    if stream.write_all(head.as_bytes()).is_err() {
                        return;
                    }
                    if path == "/index.json" {
                        let _ = stream.write_all(&bytes);
                        return;
                    }
                    if !slow {
                        let _ = stream.write_all(&bytes[..bytes.len() / 2]);
                        thread::sleep(Duration::from_secs(10));
                        return;
                    }
                    for piece in bytes.chunks(bytes.len().div_ceil(PIECES)) {
                        thread::sleep(GAP);
                        if stream.write_all(piece).is_err() {
                            return;
                        }
                    }
                });
            }
        });
        port
    })
}

const NOT_FOUND: &str = "HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n";

/// The market's index: both bundles, at the server on `port`.
fn index(port: u16) -> Vec<u8> {
    let entries: Vec<Value> = ["slow", "stalled"]
        .iter()
        .map(|name| {
            let (id, bytes) = (format!("acme.{name}"), bundle(&format!("acme.{name}")));
            json!({
                "id": id, "kind": "view", "name": id, "version": "1.0.0", "publisher": "Fixture",
                "license": "CC0-1.0", "url": format!("https://127.0.0.1:{port}/{name}.desk-app"),
                "sha256": sha256_hex(&bytes), "size": bytes.len(), "permissions": []
            })
        })
        .collect();
    let index = json!({ "format": "desk-market-index/1", "entries": entries });
    serde_json::to_vec(&index).unwrap()
}

/// A desk whose one market is `market()`, reached by plain http, with the shortened stall limit.
fn desk(home: &Path) -> Core {
    Core::market_over_plain_http(STALL);
    let core = Core::new(roots(home))
        .with_app_store(home.join("data/apps.json"))
        .with_lock_file(home.join(".desk/apps.lock"))
        .with_themes_dir(home.join("data/themes"))
        .with_market_dir(market_dir(home))
        .with_endue_market("https://market.endue.test/market/");
    grant(&core, RUNTIME, app_manage());
    grant(&core, RUNTIME, json!({ "permission": "theme:manage" }));
    grant(&core, RUNTIME, json!({ "permission": "perm:manage" }));
    let set = |key: &str, value: Value| {
        let params = json!({ "key": key, "value": value });
        call(&core, RUNTIME, "settings.set", params).unwrap();
    };
    let index = format!("https://127.0.0.1:{}/index.json", market());
    set("market.indexes", json!([index]));
    set("theme.markets", json!([]));
    set("design.markets", json!([]));
    core
}

fn market_dir(home: &Path) -> PathBuf {
    home.join("data/apps")
}

fn install(core: &Core, id: &str) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "id": id, "accept": [], "scope": app_manage() });
    call(core, RUNTIME, "app.install", params)
}

fn grants(core: &Core, caller: &str) -> usize {
    let scope = json!({ "scope": { "permission": "perm:manage" } });
    let listed = call(core, RUNTIME, "perm.list", scope).unwrap();
    let grants = listed["grants"].as_array().unwrap();
    grants.iter().filter(|g| g["caller"] == caller).count()
}

#[test]
fn a_bundle_download_waits_on_bytes_not_on_time() {
    let home = home("market-stall-slow");
    let core = desk(&home);
    let started = Instant::now();
    let answer = install(&core, "acme.slow").unwrap();
    assert_eq!(answer["app"]["id"], "acme.slow");
    assert!(market_dir(&home).join("acme.slow/app.json").is_file());
    assert!(
        started.elapsed() > STALL * 2,
        "the download took {:?}, longer than the stall limit allows any silence",
        started.elapsed()
    );
    let _ = fs::remove_dir_all(&home);
}

#[test]
fn a_stalled_bundle_says_it_stalled() {
    let home = home("market-stall-stopped");
    let core = desk(&home);
    let started = Instant::now();
    let refused = install(&core, "acme.stalled").unwrap_err();
    let took = started.elapsed();
    let message = &refused.message;
    assert!(message.contains("stalled"), "{message}");
    let host = format!("127.0.0.1:{}", market());
    assert!(message.contains(&host), "names the host: {message}");
    assert!(message.contains("500 ms"), "says for how long: {message}");
    assert!(took < STALL * 4, "it failed after {took:?}");
    assert!(
        !market_dir(&home).join("acme.stalled").exists(),
        "no folder lands"
    );
    assert_eq!(grants(&core, "acme.stalled"), 0, "and no grant");
    assert!(
        core.apps().into_iter().all(|app| app.id != "acme.stalled"),
        "nor an app"
    );
    let _ = fs::remove_dir_all(&home);
}
