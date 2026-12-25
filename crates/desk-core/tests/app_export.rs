//! app.export through `Core::handle` (ADR 0961): an app app.save wrote, packed into a `.desk-app`
//! under a publishing id of the person's, with only its own files. What is exported is what was
//! tried: app.source's digest goes into app.trial as its source and into app.export as `tried`, and
//! the export refuses files that changed in between or that the desk never tried. Anything shaped
//! like a key stops it without being repeated; mail addresses, phone numbers and home paths are
//! listed. Another desk installs the bundle only through a signed market. The network is a map the
//! test gives, and every key is made for the run.

#[path = "common/signed_market.rs"]
mod signed_market;
mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use base64::Engine as _;
use desk_bridge::{BridgeError, ErrorCode};
use desk_core::{Core, PageTrial, PageTrials, PageTried};
use desk_update::verify::sha256_hex;
use serde_json::{Value, json};
use support::{app_manage, call, grant, home, install_hello, roots};

const APP: &str = "local.todo";
const ID: &str = "acme.todo";
/// The 2 by 1 PNG of the bridge's vectors.
const PNG: &str = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR4nGP4z8DwHwQZGBgAQd8E/G4fLSoAAAAASUVORK5CYII=";

/// A shell that pictures every page it opens with the same PNG, and records each one.
#[derive(Default)]
struct Shell(Mutex<Vec<PageTrial>>);

impl PageTrials for Shell {
    fn trial(&self, trial: PageTrial) -> Result<PageTried, String> {
        self.0.lock().unwrap().push(trial);
        Ok(PageTried {
            report: Some(
                r#"{"problems":[],"blank":false,"answers":["local.todo.add"]}"#.to_owned(),
            ),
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

/// A desk whose apps are in `<home>/data/apps`, with a shell, the desk granted app:manage.
fn desk(tag: &str) -> (Core, PathBuf) {
    let home = home(tag);
    let core = Core::new(roots(&home))
        .with_app_store(home.join("data/apps.json"))
        .with_lock_file(home.join(".desk/apps.lock"))
        .with_market_dir(home.join("data/apps"));
    core.set_page_trials(Some(Arc::new(Shell::default())));
    grant(&core, "desk", app_manage());
    (core, home)
}

/// The app as Eris saves it: one command of its own.
fn made(version: &str) -> Value {
    json!({
        "id": APP, "name": "Todo", "version": version, "kind": "ui", "entry": "index.html",
        "surfaces": [{ "id": "main", "title": "Todo", "placement": "center" }],
        "contributes": { "commands": [{
            "id": "local.todo.add", "title": "Add a task", "agent": true,
            "description": "Adds a task to the list.",
            "args": { "type": "object", "properties": { "text": { "type": "string" } } }
        }] }
    })
}

fn files(script: &str) -> Value {
    json!([
        { "path": "index.html", "text": "<!doctype html><link rel=stylesheet href=style.css><ul></ul><script src=ui/app.js></script>" },
        { "path": "ui/app.js", "text": script },
        { "path": "style.css", "text": "ul { margin: 0 }" }
    ])
}

const SCRIPT: &str = "desk.on(\"add\", async ({ text }) => ({ added: text }));\n";

fn save(core: &Core, manifest: Value, files: Value) {
    let params = json!({ "manifest": manifest, "files": files, "scope": app_manage() });
    call(core, "desk", "app.save", params).unwrap();
}

fn source(core: &Core) -> Value {
    call(
        core,
        "desk",
        "app.source",
        json!({ "app": APP, "scope": app_manage() }),
    )
    .unwrap()
}

/// Try the page of `source`'s files; with `stands_for`, as the trial of those saved files.
fn trial(core: &Core, source: &Value, stands_for: bool) {
    let mut params = json!({ "app": APP, "files": source["files"], "width": 480, "height": 560,
        "scope": app_manage() });
    if stands_for {
        params["source"] = source["digest"].clone();
    }
    call(core, "desk", "app.trial", params).unwrap();
}

fn export(core: &Core, id: &str, tried: &Value) -> Result<Value, BridgeError> {
    let params = json!({ "app": APP, "id": id, "tried": tried, "scope": app_manage() });
    call(core, "desk", "app.export", params)
}

/// Saved, its source read and tried: the digest to export with.
fn tried(core: &Core, script: &str) -> Value {
    save(core, made("0.1.0"), files(script));
    let source = source(core);
    trial(core, &source, true);
    source["digest"].clone()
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

fn decoded(bundle: &Value, path: &str) -> String {
    let data = bundle["files"][path].as_str().unwrap();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .unwrap();
    String::from_utf8(bytes).unwrap()
}

#[test]
fn an_export_is_the_apps_own_files_under_its_publishing_id_and_another_desk_installs_it_from_a_signed_market()
 {
    let (core, home) = desk("export-bundle");
    // An earlier version is kept and the app keeps data: neither goes in the bundle.
    save(&core, made("0.1.0"), files("// the first version\n"));
    save(&core, made("0.1.0"), files(SCRIPT));
    let kept = json!({ "key": "tasks", "value": ["milk"] });
    call(&core, APP, "store.set", kept).unwrap();
    let read = source(&core);
    assert_eq!(read["versions"].as_array().unwrap().len(), 1);
    trial(&core, &read, true);

    let exported = export(&core, ID, &read["digest"]).unwrap();
    let bundle_text = exported["bundle"].as_str().unwrap();
    assert_eq!(exported["id"], ID);
    assert_eq!(exported["sha256"], sha256_hex(bundle_text.as_bytes()));
    assert_eq!(exported["size"], bundle_text.len());
    assert_eq!(exported["files"], 3);
    assert_eq!(exported["private"], json!([]));
    // The picture is the trial's, as the shell took it.
    let picture = PathBuf::from(exported["picture"].as_str().unwrap());
    assert_eq!(fs::read(&picture).unwrap(), png());

    let bundle: Value = serde_json::from_str(bundle_text).unwrap();
    assert_eq!(bundle["format"], "desk-app/1");
    assert_eq!(bundle["manifest"]["id"], ID);
    assert_eq!(
        bundle["manifest"]["contributes"]["commands"][0]["id"],
        "acme.todo.add"
    );
    let paths: Vec<&String> = bundle["files"].as_object().unwrap().keys().collect();
    assert_eq!(paths, ["index.html", "style.css", "ui/app.js"]);
    assert_eq!(decoded(&bundle, "ui/app.js"), SCRIPT);
    assert!(!bundle_text.contains("the first version"));
    assert!(!bundle_text.contains("milk"));
    // The desk's own app is as it was.
    assert_eq!(source(&core)["manifest"]["id"], APP);

    // Another desk takes it from a signed market, as the market lists it, under its new id.
    let other = home.join("other");
    let web = signed_market::Web::default();
    let key = signed_market::Key::new();
    list(&web, &key, bundle_text.as_bytes());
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
}

/// The signed market lists the bundle `bytes` as acme.todo at the version it carries.
fn list(web: &signed_market::Web, key: &signed_market::Key, bytes: &[u8]) {
    let sha = sha256_hex(bytes);
    let bundle: Value = serde_json::from_slice(bytes).unwrap();
    let version = &bundle["manifest"]["version"];
    let url = format!("bundles/{sha}.desk-app");
    web.put(&format!("{}{url}", signed_market::MARKET), bytes.to_vec());
    let entry = json!({
        "id": ID, "kind": "app", "name": "Todo", "version": version, "publisher": "Acme",
        "license": "MIT", "url": url, "sha256": sha, "size": bytes.len(), "permissions": []
    });
    let index = serde_json::to_vec(&json!({ "format": "desk-market-index/1", "entries": [entry] }))
        .unwrap();
    web.put(signed_market::INDEX, index.clone());
    web.put(
        &format!("{}.minisig", signed_market::INDEX),
        key.sign(&index, "index.json", 1_000),
    );
    signed_market::withdraw(web, key, &[], 1_000);
}

#[test]
fn what_is_exported_is_what_was_tried() {
    let (core, _) = desk("export-tried");
    let digest = tried(&core, SCRIPT);

    // Changed after its trial: the trial no longer stands for the files.
    save(&core, made("0.1.0"), files("desk.on(\"add\", () => 1);\n"));
    refused(
        export(&core, ID, &digest),
        ErrorCode::InvalidParams,
        "changed since",
    );
    // Its new files, never tried.
    let source = source(&core);
    refused(
        export(&core, ID, &source["digest"]),
        ErrorCode::InvalidParams,
        "no trial",
    );
    // Tried, but not as the trial of those saved files.
    trial(&core, &source, false);
    refused(
        export(&core, ID, &source["digest"]),
        ErrorCode::InvalidParams,
        "no trial",
    );
    // A digest that is no digest of these files.
    let other = json!("0".repeat(64));
    refused(
        export(&core, ID, &other),
        ErrorCode::InvalidParams,
        "changed since",
    );
    trial(&core, &source, true);
    export(&core, ID, &source["digest"]).unwrap();
}

#[test]
fn the_publishing_id_is_the_persons_own_and_only_a_saved_app_exports() {
    let (core, home) = desk("export-ids");
    let digest = tried(&core, SCRIPT);
    for id in ["local.mine", "market.todo", "desk.todo", "endue.todo"] {
        refused(export(&core, id, &digest), ErrorCode::InvalidParams, id);
    }
    for id in ["Acme.Todo", "todo", "acme..todo"] {
        assert_eq!(
            export(&core, id, &digest).unwrap_err().code,
            ErrorCode::InvalidParams
        );
    }
    // An app app.save did not write.
    install_hello(&core, &home);
    let params =
        json!({ "app": "example.hello", "id": ID, "tried": digest, "scope": app_manage() });
    refused(
        call(&core, "desk", "app.export", params),
        ErrorCode::InvalidParams,
        "app.save",
    );
    let params = json!({ "app": "local.gone", "id": ID, "tried": digest, "scope": app_manage() });
    let error = call(&core, "desk", "app.export", params).unwrap_err();
    assert_eq!(error.code, ErrorCode::NotFound);
    // Without app:manage.
    let params = json!({ "app": APP, "id": ID, "tried": digest, "scope": app_manage() });
    let error = call(&core, "example.other", "app.export", params).unwrap_err();
    assert_eq!(error.code, ErrorCode::PermissionDenied);
}

#[test]
fn a_page_that_names_its_local_id_is_not_exported_under_another() {
    let (core, _) = desk("export-named");
    let digest = tried(&core, "desk.on(\"local.todo.add\", () => 1);\n");
    let why = refused(
        export(&core, ID, &digest),
        ErrorCode::InvalidParams,
        "ui/app.js",
    );
    assert!(why.contains("local.todo"), "{why}");
    // A longer id that only begins the same is another app's.
    let digest = tried(
        &core,
        "// local.todolist is another app\ndesk.on(\"add\", () => 1);\n",
    );
    export(&core, ID, &digest).unwrap();
}

#[test]
fn what_looks_private_is_listed_and_a_key_stops_the_export_without_being_repeated() {
    let (core, _) = desk("export-private");
    let script = [
        "// Written for ana@example.org",
        "const call = \"+82 10-1234-5678\";",
        "const notes = \"/Users/ana/notes.txt\";",
        "desk.on(\"add\", () => 1);",
    ]
    .join("\n");
    let digest = tried(&core, &script);
    let exported = export(&core, ID, &digest).unwrap();
    assert_eq!(
        exported["private"],
        json!([
            { "file": "ui/app.js", "line": 1, "kind": "mail", "text": "ana@example.org" },
            { "file": "ui/app.js", "line": 2, "kind": "phone", "text": "+82 10-1234-5678" },
            { "file": "ui/app.js", "line": 3, "kind": "home", "text": "/Users/ana" }
        ])
    );

    // Shaped like keys, made here so that no key stands in this file.
    let aws = format!("AKIA{}", "Q7".repeat(8));
    let block = format!("-----BEGIN {} KEY-----", "PRIVATE");
    for (text, kind) in [(aws, "AWS access key"), (block, "private key")] {
        let script = format!("desk.on(\"add\", () => 1);\nconst secret = \"{text}\";\n");
        let digest = tried(&core, &script);
        let why = refused(
            export(&core, ID, &digest),
            ErrorCode::InvalidParams,
            "ui/app.js line 2",
        );
        assert!(why.contains(kind), "{why}");
        assert!(!why.contains(&text), "the key is repeated: {why}");
    }
}

#[test]
fn a_file_that_is_not_text_is_not_exported() {
    let (core, home) = desk("export-binary");
    save(&core, made("0.1.0"), files(SCRIPT));
    write(
        &home.join("data/apps/local.todo/icon.png"),
        &[0x89, 0xff, 0xfe],
    );
    let source = source(&core);
    trial(&core, &source, true);
    refused(
        export(&core, ID, &source["digest"]),
        ErrorCode::InvalidParams,
        "icon.png",
    );
}

fn write(path: &Path, bytes: &[u8]) {
    fs::write(path, bytes).unwrap();
}
