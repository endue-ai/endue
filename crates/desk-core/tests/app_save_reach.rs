//! What an app Eris makes may reach (#2016, ADR 0949): app.save takes the person's calendar
//! (read, or read and change), files the person picks (read, or read and change) and up to eight
//! named hosts, and nothing else: any other permission, a broader or narrower scope, an address, a
//! wildcard or `localhost`, and any import are refused, and nothing is written. Once an app may
//! reach hosts, change the calendar or change files, each of its commands is read-only or cannot be
//! taken back (irreversible, risk send); an app that does neither marks none.

mod made;

use desk_bridge::ErrorCode;
use made::*;
use serde_json::{Value, json};

/// app.save of `manifest` is refused as invalid, and changes nothing: no app or folder where there
/// was none, the same version where there was one.
fn refused(core: &desk_core::Core, home: &std::path::Path, manifest: Value, why: &str) {
    let before = listed(core, APP);
    let folder = home.join("data/apps").join(APP);
    let existed = folder.exists();
    let err = save(core, manifest).expect_err(why);
    assert_eq!(err.code, ErrorCode::InvalidParams, "{why}: {}", err.message);
    assert_eq!(listed(core, APP), before, "{why}: nothing installed");
    assert_eq!(folder.exists(), existed, "{why}: nothing written");
}

#[test]
fn a_made_app_declares_the_calendar_picked_files_and_named_hosts() {
    let home = home("reach-shapes");
    let (core, _) = desk(&home);
    let permissions = json!([
        calendar_read(),
        calendar_change(),
        files_read(),
        files_change(),
        hosts(&["api.open-meteo.com", "tiles.example.org:8443"])
    ]);
    let commands = json!([command("forecast", reads()), command("share", sends())]);
    save(&core, made(permissions.clone(), commands)).unwrap();
    let app = listed(&core, APP).expect("installed");
    assert_eq!(app["manifest"]["permissions"], permissions);
    // Eight hosts, and each shape alone, are taken too.
    let eight: Vec<String> = (1..=8).map(|n| format!("h{n}.example.com")).collect();
    let eight: Vec<&str> = eight.iter().map(String::as_str).collect();
    for alone in [
        json!([calendar_read()]),
        json!([files_read()]),
        json!([hosts(&eight)]),
    ] {
        let marks = if alone[0]["permission"] == "net:fetch" {
            reads()
        } else {
            json!({})
        };
        save(&core, made(alone, json!([command("forecast", marks)]))).unwrap();
    }
}

#[test]
fn app_save_refuses_any_other_permission_or_scope_and_writes_nothing() {
    let home = home("reach-refused");
    let (core, _) = desk(&home);
    let nine: Vec<String> = (1..=9).map(|n| format!("h{n}.example.com")).collect();
    let nine: Vec<&str> = nine.iter().map(String::as_str).collect();
    let cases = [
        (
            json!([{ "permission": "proc:spawn", "commands": ["curl"] }]),
            "a program",
        ),
        (json!([{ "permission": "ui:notify" }]), "another kind"),
        (
            json!([{ "permission": "net:connect", "hosts": ["example.com"] }]),
            "a socket",
        ),
        (
            json!([{ "permission": "fs:read", "paths": ["~/Documents/**"] }]),
            "a folder",
        ),
        (json!([files_change()]), "change without read"),
        (json!([{ "permission": "data:read" }]), "every item"),
        (
            json!([{ "permission": "data:read", "kinds": ["event", "message"],
            "sources": ["desk.calendar"] }]),
            "another kind of item",
        ),
        (
            json!([{ "permission": "data:read", "kinds": ["event"], "sources": ["*"] }]),
            "every connector",
        ),
        (
            json!([calendar_read(), { "permission": "cmd:invoke", "ids": ["desk.calendar.*"] }]),
            "a command pattern",
        ),
        (
            json!([calendar_read(), { "permission": "cmd:invoke", "ids": ["desk.files.save"] }]),
            "another command",
        ),
        (json!([calendar_change()]), "calendar change without read"),
        (json!([calendar_read(), calendar_read()]), "a shape twice"),
        (json!([hosts(&["*"])]), "any host"),
        (json!([hosts(&["*.example.com"])]), "a domain's subdomains"),
        (json!([hosts(&["10.0.0.1"])]), "an address"),
        (
            json!([hosts(&["127.0.0.1:8080"])]),
            "this computer's address",
        ),
        (json!([hosts(&["localhost"])]), "localhost"),
        (
            json!([hosts(&["api.localhost:3000"])]),
            "a subdomain of localhost",
        ),
        (json!([hosts(&nine)]), "a ninth host"),
        (
            json!([hosts(&["a.example.com"]), hosts(&["b.example.com"])]),
            "hosts twice",
        ),
    ];
    for (permissions, why) in cases {
        let commands = json!([command("forecast", reads())]);
        refused(&core, &home, made(permissions.clone(), commands), why);
        refused(&core, &home, made(permissions, json!([])), why);
    }
    let mut imports = made(json!([]), json!([]));
    imports["imports"] = json!(["endue.notes"]);
    refused(&core, &home, imports, "an import");
}

#[test]
fn an_app_that_reaches_out_marks_each_command_read_only_or_one_that_cannot_be_taken_back() {
    let home = home("reach-marks");
    let (core, _) = desk(&home);
    let outward = [
        json!([hosts(&["api.open-meteo.com"])]),
        json!([calendar_read(), calendar_change()]),
        json!([files_read(), files_change()]),
    ];
    for permissions in &outward {
        for (marks, why) in [
            (json!({}), "neither"),
            (
                json!({ "readOnly": true, "irreversible": true, "risk": "send" }),
                "both",
            ),
            (json!({ "irreversible": true }), "no risk"),
            (
                json!({ "irreversible": true, "risk": "destructive" }),
                "another risk",
            ),
            (
                json!({ "irreversible": true, "risk": "local" }),
                "a local risk",
            ),
        ] {
            let commands = json!([command("forecast", reads()), command("share", marks)]);
            refused(&core, &home, made(permissions.clone(), commands), why);
        }
        let commands = json!([command("forecast", reads()), command("share", sends())]);
        save(&core, made(permissions.clone(), commands)).unwrap();
    }
    // An app that only keeps its own data, reads the calendar or reads picked files marks none.
    for permissions in [json!([]), json!([calendar_read()]), json!([files_read()])] {
        for marks in [reads(), sends()] {
            let commands = json!([command("forecast", marks)]);
            let err = save(&core, made(permissions.clone(), commands)).unwrap_err();
            assert_eq!(err.code, ErrorCode::InvalidParams, "{}", err.message);
        }
        let commands = json!([command("forecast", json!({}))]);
        save(&core, made(permissions, commands)).unwrap();
    }
}

#[test]
fn a_made_app_never_reaches_this_computer_even_by_a_manifest_changed_on_disk() {
    let home = home("reach-public");
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let here = format!("127.0.0.1:{port}");
    {
        let (core, _) = desk(&home);
        let commands = json!([command("forecast", reads())]);
        save(
            &core,
            made(json!([hosts(&["api.open-meteo.com"])]), commands),
        )
        .unwrap();
    }
    let file = home.join("data/apps").join(APP).join("app.json");
    let mut manifest: Value =
        serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
    manifest["permissions"] = json!([hosts(&[&here])]);
    std::fs::write(&file, manifest.to_string()).unwrap();
    let (core, deliveries) = desk(&home);
    std::thread::scope(|s| {
        let asking = s.spawn(|| ask(&core, APP, hosts(&[&here])));
        let prompt = wait_for(&deliveries, "perm.prompt");
        answer(&core, &prompt.data()["promptId"], true).unwrap();
        assert_eq!(asking.join().unwrap().unwrap()["granted"], true);
    });
    let params = json!({ "url": format!("http://{here}/"), "scope": hosts(&[&here]) });
    let refused = call(&core, APP, "net.fetch", params).unwrap_err();
    assert_eq!(
        refused.code,
        ErrorCode::PermissionDenied,
        "{}",
        refused.message
    );
    std::thread::sleep(std::time::Duration::from_millis(100));
    listener.set_nonblocking(true).unwrap();
    let reached = listener.accept();
    assert!(
        matches!(&reached, Err(e) if e.kind() == std::io::ErrorKind::WouldBlock),
        "the listener was reached: {reached:?}"
    );
}
