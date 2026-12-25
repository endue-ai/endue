//! app.submit through `Core::handle` (ADR 0967): an app app.save wrote, packed as app.export packs
//! it and sent to a market on this computer. Desk A exports and submits; the local market of the
//! test code checks the submission and lists it in its index, signed with a key made for the run;
//! desk B, which trusts that key alone, installs the app. A market elsewhere is refused before
//! anything is sent, a redirect is not followed, and what is sent is the bundle looked at and the
//! files tried.

#[path = "common/local_market.rs"]
mod local_market;
#[path = "common/signed_market.rs"]
mod signed_market;
mod support;

use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use desk_bridge::{BridgeError, ErrorCode, MarketSubmission};
use desk_core::{Core, PageTrial, PageTrials, PageTried};
use local_market::{Answering, LocalMarket};
use serde_json::{Value, json};
use signed_market::{Key, Web};
use support::{app_manage, call, grant, home, roots};

const APP: &str = "local.todo";
const ID: &str = "acme.todo";
/// The 2 by 1 PNG of the bridge's vectors.
const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwHwQZGBgAQd8E/G4fLSoAAAAASUVORK5CYII=";
const PASSED: &str = r#"{"problems":[],"blank":false,"answers":["local.todo.add"]}"#;
const SCRIPT: &str = "desk.on(\"add\", async ({ text }) => ({ added: text }));\n";

/// A shell that pictures every page with the same PNG and gives the report it holds.
struct Shell(Mutex<String>);

impl PageTrials for Shell {
    fn trial(&self, _: PageTrial) -> Result<PageTried, String> {
        Ok(PageTried {
            report: Some(self.0.lock().unwrap().clone()),
            png: Some(png()),
            width: 2,
            height: 1,
            ..PageTried::default()
        })
    }
}

fn png() -> Vec<u8> {
    base64::engine::general_purpose::STANDARD
        .decode(PNG)
        .unwrap()
}

/// A desk whose apps are in `<home>/data/apps`, with a shell whose trials report `report`.
fn desk_reporting(tag: &str, report: &str) -> (Core, PathBuf) {
    let home = home(tag);
    let core = Core::new(roots(&home))
        .with_app_store(home.join("data/apps.json"))
        .with_lock_file(home.join(".desk/apps.lock"))
        .with_market_dir(home.join("data/apps"));
    core.set_page_trials(Some(Arc::new(Shell(Mutex::new(report.to_owned())))));
    grant(&core, "desk", app_manage());
    (core, home)
}

fn desk(tag: &str) -> (Core, PathBuf) {
    desk_reporting(tag, PASSED)
}

/// The app as Eris saves it: one command of its own.
fn made() -> Value {
    json!({
        "id": APP, "name": "Todo", "version": "0.1.0", "kind": "ui", "entry": "index.html",
        "surfaces": [{ "id": "main", "title": "Todo", "placement": "center" }],
        "contributes": { "commands": [{
            "id": "local.todo.add", "title": "Add a task", "agent": true,
            "description": "Adds a task to the list.",
            "args": { "type": "object", "properties": { "text": { "type": "string" } } }
        }] }
    })
}

fn save(core: &Core, script: &str) {
    let files = json!([
        { "path": "index.html", "text": "<!doctype html><ul></ul><script src=ui/app.js></script>" },
        { "path": "ui/app.js", "text": script }
    ]);
    let params = json!({ "manifest": made(), "files": files, "scope": app_manage() });
    call(core, "desk", "app.save", params).unwrap();
}

fn source(core: &Core) -> Value {
    let params = json!({ "app": APP, "scope": app_manage() });
    call(core, "desk", "app.source", params).unwrap()
}

/// Saved with `script`, its source read and tried as the trial of those files: their digest.
fn tried(core: &Core, script: &str) -> Value {
    save(core, script);
    let source = source(core);
    let params = json!({ "app": APP, "files": source["files"], "width": 480, "height": 560,
        "source": source["digest"], "scope": app_manage() });
    call(core, "desk", "app.trial", params).unwrap();
    source["digest"].clone()
}

fn export(core: &Core, tried: &Value) -> Value {
    let params = json!({ "app": APP, "id": ID, "tried": tried, "scope": app_manage() });
    call(core, "desk", "app.export", params).unwrap()
}

fn submit(core: &Core, tried: &Value, sha256: &Value, market: &str) -> Result<Value, BridgeError> {
    let params = json!({ "app": APP, "id": ID, "tried": tried, "sha256": sha256,
        "market": market, "scope": app_manage() });
    call(core, "desk", "app.submit", params)
}

fn refused(answer: Result<Value, BridgeError>, code: ErrorCode, words: &str) -> String {
    let error = answer.expect_err("refused");
    assert_eq!(error.code, code, "{}", error.message);
    assert!(
        error.message.contains(words),
        "{:?} does not say {words:?}",
        error.message
    );
    error.message
}

fn market() -> (Web, Arc<Key>) {
    (Web::default(), Arc::new(Key::new()))
}

#[test]
fn a_made_app_goes_from_one_desk_through_a_market_on_this_computer_to_another() {
    let (desk_a, home) = desk("submit-two-desks");
    let digest = tried(&desk_a, SCRIPT);
    let exported = export(&desk_a, &digest);
    assert_eq!(exported["private"], json!([]));
    let (web, key) = market();
    let local = LocalMarket::start(&web, &key, Answering::Checks);

    let answer = submit(&desk_a, &digest, &exported["sha256"], &local.url).unwrap();
    assert_eq!(answer["state"], "listed", "{answer}");
    assert_eq!(answer["id"], ID);
    assert_eq!(answer["version"], "0.1.0");
    assert_eq!(answer["sha256"], exported["sha256"]);
    assert_eq!(answer["size"], exported["size"]);
    assert_eq!(answer["posted"], format!("{}submissions", local.url));

    // One request, the submission: the bundle looked at, the digest tried, what the trial saw.
    let seen = local.seen();
    assert_eq!(seen.len(), 1);
    assert_eq!(
        (seen[0].method.as_str(), seen[0].path.as_str()),
        ("POST", "/submissions")
    );
    assert_eq!(seen[0].headers["content-type"], "application/json");
    let sent: MarketSubmission = serde_json::from_slice(&seen[0].body).unwrap();
    assert_eq!(sent.bundle, exported["bundle"].as_str().unwrap());
    assert_eq!(sent.sha256, exported["sha256"].as_str().unwrap());
    assert_eq!(sent.tried, digest.as_str().unwrap());
    assert_eq!(sent.trial.picture.as_deref(), Some(PNG));
    assert_eq!((sent.trial.width, sent.trial.height), (Some(2), Some(1)));
    let report: Value = serde_json::from_str(PASSED).unwrap();
    assert_eq!(Value::Object(sent.trial.report.unwrap()), report);
    assert!(!sent.desk.is_empty());

    // Desk B trusts the market's key alone and installs what desk A tried.
    let other = home.join("other");
    let desk_b = signed_market::desk(&other, &web, &key);
    signed_market::install(&desk_b, ID).unwrap();
    let app = signed_market::app(&desk_b, ID).expect("installed");
    let commands = app.manifest.unwrap().contributes.unwrap().commands.unwrap();
    assert_eq!(commands[0].id, "acme.todo.add");
    let folder = signed_market::market_dir(&other).join(ID);
    assert_eq!(
        fs::read_to_string(folder.join("ui/app.js")).unwrap(),
        SCRIPT
    );

    // A desk that trusts another key installs nothing from it.
    let third = home.join("third");
    let desk_c = signed_market::desk(&third, &web, &Key::new());
    let listed = signed_market::list(&desk_c);
    let ids: Vec<&Value> = listed["entries"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| &e["entry"]["id"])
        .collect();
    assert!(!ids.contains(&&json!(ID)), "{listed}");
    assert!(signed_market::app(&desk_c, ID).is_none());
}

#[test]
fn a_market_elsewhere_is_refused_before_anything_is_read_or_sent() {
    let (core, _) = desk("submit-elsewhere");
    // Not even saved: the market is said first, the app never read.
    let none = json!("0".repeat(64));
    for market in [
        "http://203.0.113.9/",
        "http://10.0.0.1:8790/",
        "https://[2001:db8::1]/market/",
        "http://0.0.0.0:8790/",
    ] {
        let why = refused(
            submit(&core, &none, &none, market),
            ErrorCode::PermissionDenied,
            "only to a market on this computer",
        );
        assert!(!why.contains(APP), "{why}");
    }
    // Not a market's address at all.
    for market in [
        "ftp://127.0.0.1/",
        "http://127.0.0.1/submit",
        "file:///tmp/",
    ] {
        let answer = submit(&core, &none, &none, market);
        assert_eq!(
            answer.unwrap_err().code,
            ErrorCode::InvalidParams,
            "{market}"
        );
    }
}

#[test]
fn a_market_on_the_ipv6_loopback_is_on_this_computer() {
    let (core, _) = desk("submit-ipv6");
    let (web, key) = market();
    let Some(local) = LocalMarket::start_at("[::1]:0", &web, &key, Answering::Checks) else {
        eprintln!("this computer has no ::1: nothing to try");
        return;
    };
    assert!(local.url.starts_with("http://[::1]:"), "{}", local.url);
    let digest = tried(&core, SCRIPT);
    let exported = export(&core, &digest);
    let answer = submit(&core, &digest, &exported["sha256"], &local.url).unwrap();
    assert_eq!(answer["state"], "listed", "{answer}");
}

#[test]
fn a_redirect_is_not_followed() {
    let (core, _) = desk("submit-redirect");
    let (web, key) = market();
    let local = LocalMarket::start(&web, &key, Answering::Redirect);
    let digest = tried(&core, SCRIPT);
    let exported = export(&core, &digest);
    refused(
        submit(&core, &digest, &exported["sha256"], &local.url),
        ErrorCode::IoError,
        "redirect (307), which a submission does not follow",
    );
    assert_eq!(local.seen().len(), 1);
}

#[test]
fn what_is_sent_is_the_bundle_looked_at_and_the_files_tried() {
    let (core, _) = desk("submit-looked-at");
    let (web, key) = market();
    let local = LocalMarket::start(&web, &key, Answering::Checks);
    let digest = tried(&core, SCRIPT);
    let exported = export(&core, &digest);

    let other = json!("ab".repeat(32));
    refused(
        submit(&core, &digest, &other, &local.url),
        ErrorCode::InvalidParams,
        "not the one looked at",
    );
    // Changed after its trial, then never tried.
    save(&core, "desk.on(\"add\", () => 2);\n");
    refused(
        submit(&core, &digest, &exported["sha256"], &local.url),
        ErrorCode::InvalidParams,
        "changed since",
    );
    let changed = source(&core)["digest"].clone();
    refused(
        submit(&core, &changed, &exported["sha256"], &local.url),
        ErrorCode::InvalidParams,
        "no trial",
    );
    // Shaped like a key, made here so that no key stands in this file.
    let aws = format!("AKIA{}", "Q7".repeat(8));
    let keyed = tried(
        &core,
        &format!("desk.on(\"add\", () => 1);\nconst secret = \"{aws}\";\n"),
    );
    let why = refused(
        submit(&core, &keyed, &exported["sha256"], &local.url),
        ErrorCode::InvalidParams,
        "looks like a key",
    );
    assert!(!why.contains(&aws), "the key is repeated: {why}");
    assert!(local.seen().is_empty());

    // An agent without app:manage sends nothing either.
    let digest = tried(&core, SCRIPT);
    let params = json!({ "app": APP, "id": ID, "tried": digest, "sha256": export(&core, &digest)["sha256"],
        "market": local.url, "scope": app_manage() });
    let answer = call(&core, "agent:helper", "app.submit", params);
    assert_eq!(answer.unwrap_err().code, ErrorCode::PermissionDenied);
    assert!(local.seen().is_empty());
}

#[test]
fn a_market_that_refuses_says_why_and_lists_nothing() {
    let report = r#"{"problems":["the page threw: x is not defined"],"blank":false}"#;
    let (core, home) = desk_reporting("submit-refused", report);
    let (web, key) = market();
    let local = LocalMarket::start(&web, &key, Answering::Checks);
    let digest = tried(&core, SCRIPT);
    let exported = export(&core, &digest);
    let answer = submit(&core, &digest, &exported["sha256"], &local.url).unwrap();
    assert_eq!(answer["state"], "refused");
    assert_eq!(answer["reasons"], json!(["its trial found problems"]));
    assert!(answer.get("version").is_none(), "{answer}");
    // Nothing is listed: desk B finds no index to read, and no app.
    let desk_b = signed_market::desk(&home.join("other"), &web, &key);
    let listed = signed_market::list(&desk_b);
    assert_eq!(listed["entries"], json!([]), "{listed}");
    assert!(signed_market::app(&desk_b, ID).is_none());
}

#[test]
fn an_answer_that_is_no_result_is_the_markets_failure() {
    let (core, _) = desk("submit-failure");
    let digest = tried(&core, SCRIPT);
    let exported = export(&core, &digest);
    let sha = exported["sha256"].as_str().unwrap();
    let other =
        json!({ "state": "listed", "id": ID, "version": "0.1.0", "sha256": "cd".repeat(32) });
    for (status, body, words) in [
        (500, b"{}".to_vec(), "answered 500"),
        (
            200,
            b"<html></html>".to_vec(),
            "did not answer a submission's result",
        ),
        (200, serde_json::to_vec(&other).unwrap(), "another bundle"),
        (
            200,
            br#"{"state":"refused"}"#.to_vec(),
            "without its reasons",
        ),
    ] {
        let (web, key) = market();
        let local = LocalMarket::start(&web, &key, Answering::Plain(status, body));
        refused(
            submit(&core, &digest, &json!(sha), &local.url),
            ErrorCode::IoError,
            words,
        );
        assert_eq!(local.seen().len(), 1);
    }
    // A held answer is the market's review to come: it comes back as it is.
    let held = json!({ "state": "held", "id": ID, "version": "0.1.0", "sha256": sha });
    let (web, key) = market();
    let body = serde_json::to_vec(&held).unwrap();
    let local = LocalMarket::start(&web, &key, Answering::Plain(200, body));
    let answer = submit(&core, &digest, &json!(sha), &local.url).unwrap();
    assert_eq!(answer["state"], "held");
}
