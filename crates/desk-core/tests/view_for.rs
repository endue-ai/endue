//! A call a view engine makes for a view names it (ADR 0948): a view an app supplies reads and runs
//! at most what that app may, the person's own view runs as the engine, a view handed inline runs
//! as the app that handed it, and an engine's call without `view` is refused. The person hears once
//! per app that its views were refused.

mod layer;

use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use desk_bridge::ErrorCode;
use desk_sys::shell::Opener;
use layer::views::{app, write_file};
use layer::{Desk, temp};
use serde_json::{Value, json};

const ENGINE: &str = "desk.universal";
const WEEK: &str = "example.week";
const HANDER: &str = "example.hander";

fn events() -> Value {
    json!({ "permission": "data:read", "kinds": ["event"] })
}

/// A universal view `id` over the person's events.
fn week_view(id: &str) -> Value {
    json!({ "id": id, "title": "Week", "type": "list",
        "source": { "items": { "kinds": ["event"] } } })
}

/// `example.week`, a view app that declares `permissions`.
fn week_app(parent: &Path, permissions: Value) -> std::path::PathBuf {
    let fields = json!({ "view": week_view(WEEK), "permissions": permissions });
    app(parent, WEEK, fields, &[])
}

/// A desk whose engine holds every grant these calls need, and whose home has `notes.md`.
fn desk(tag: &str, permissions: Value) -> Desk {
    let desk = Desk::new(tag, None);
    desk.grant(ENGINE, json!({ "permission": "data:read" }));
    desk.grant(ENGINE, json!({ "permission": "cmd:invoke", "ids": ["*"] }));
    desk.grant(
        ENGINE,
        json!({ "permission": "fs:read", "paths": ["~/**"] }),
    );
    desk.grant(ENGINE, json!({ "permission": "net:fetch", "hosts": ["*"] }));
    desk.grant(
        ENGINE,
        json!({ "permission": "shell:open", "schemes": ["https"] }),
    );
    fs::write(desk.home.join("notes.md"), "# Notes").unwrap();
    let apps = temp(&format!("{tag}-apps"));
    desk.core.install_app(&week_app(&apps, permissions), false);
    let hander = app(&apps, HANDER, json!({ "view": week_view(HANDER) }), &[]);
    desk.core.install_app(&hander, false);
    desk
}

fn for_week() -> Value {
    json!({ "id": WEEK, "app": WEEK })
}

fn query(view: Value) -> Value {
    json!({ "query": { "kinds": ["event"] }, "scope": events(), "view": view })
}

/// Every view method's params, for the view `view`.
fn calls(view: &Value) -> Vec<(&'static str, Value)> {
    let notes = json!({ "permission": "fs:read", "paths": ["~/notes.md"] });
    let home = json!({ "permission": "fs:read", "paths": ["~/**"] });
    let mut all = vec![
        ("data.query", query(view.clone())),
        (
            "data.get",
            json!({ "source": { "connector": "desk.calendar", "instance": "local" },
                "id": "e1", "scope": events(), "view": view }),
        ),
        ("data.subscribe", query(view.clone())),
        (
            "cmd.invoke",
            json!({ "id": "example.chat.show", "view": view,
                "scope": { "permission": "cmd:invoke", "ids": ["example.chat.show"] } }),
        ),
        (
            "fs.read",
            json!({ "path": "~/notes.md", "scope": notes, "view": view }),
        ),
        (
            "fs.list",
            json!({ "path": "~", "scope": home, "view": view }),
        ),
        (
            "net.fetch",
            json!({ "url": "https://example.com/week.json", "view": view,
                "scope": { "permission": "net:fetch", "hosts": ["example.com"] } }),
        ),
        (
            "shell.open",
            json!({ "target": "https://example.com/", "view": view,
                "scope": { "permission": "shell:open", "schemes": ["https"] } }),
        ),
    ];
    if view.is_null() {
        for (_, params) in &mut all {
            params.as_object_mut().unwrap().remove("view");
        }
    }
    all
}

#[test]
fn a_call_for_an_apps_view_is_checked_against_that_app_as_well() {
    let desk = desk("view-for-app", json!([events()]));
    for (method, params) in calls(&for_week()) {
        let refused = desk.fails(ENGINE, method, params, ErrorCode::PermissionDenied);
        let said = format!("{WEEK} supplies view {WEEK}");
        assert!(
            refused.message.contains(&said),
            "{method}: {}",
            refused.message
        );
    }
    // Granted what it declares, its view reads the events.
    desk.grant(WEEK, events());
    desk.ok(ENGINE, "data.query", query(for_week()));
    // What it does not declare stays refused, whatever it holds.
    desk.grant(
        WEEK,
        json!({ "permission": "data:read", "kinds": ["task"] }),
    );
    let tasks = json!({ "query": { "kinds": ["task"] }, "view": for_week(),
        "scope": { "permission": "data:read", "kinds": ["task"] } });
    let refused = desk.fails(ENGINE, "data.query", tasks, ErrorCode::PermissionDenied);
    assert!(refused.message.contains("declare"), "{}", refused.message);
}

#[test]
fn each_view_method_passes_once_the_app_holds_its_grant() {
    let notes = json!({ "permission": "fs:read", "paths": ["~/notes.md"] });
    let home = json!({ "permission": "fs:read", "paths": ["~/**"] });
    let chat = json!({ "permission": "cmd:invoke", "ids": ["example.chat.show"] });
    let fetch = json!({ "permission": "net:fetch", "hosts": ["example.com"] });
    let links = json!({ "permission": "shell:open", "schemes": ["https"] });
    let all = json!([events(), notes, home, chat, fetch, links]);
    let opened = Recorder::default();
    let desk = Desk::built("view-for-granted", |core, _| {
        core.with_opener(opened.clone())
    });
    for permission in all.as_array().unwrap() {
        desk.grant(ENGINE, permission.clone());
    }
    fs::write(desk.home.join("notes.md"), "# Notes").unwrap();
    let apps = temp("view-for-granted-apps");
    desk.core.install_app(&week_app(&apps, all.clone()), false);
    for permission in all.as_array().unwrap() {
        desk.grant(WEEK, permission.clone());
    }
    register_chat_show(&desk);
    for (method, params) in calls(&for_week()) {
        match desk.call(ENGINE, method, params) {
            Ok(_) => {}
            // The fetch may not reach the network here; it got past the grants.
            Err(e) => assert!(
                method == "net.fetch" && e.code != ErrorCode::PermissionDenied,
                "{method}: {e:?}"
            ),
        }
    }
    assert_eq!(opened.urls(), ["https://example.com/"]);
}

#[test]
fn a_call_for_the_persons_view_runs_as_the_engine() {
    let desk = desk("view-for-file", json!([]));
    write_file(&desk, &week_view("mine.week"));
    desk.ok(ENGINE, "data.query", query(json!({ "id": "mine.week" })));
    desk.ok(
        ENGINE,
        "fs.read",
        calls(&json!({ "id": "mine.week" }))[4].1.clone(),
    );
}

#[test]
fn a_view_that_is_gone_or_changed_since_it_opened_is_cancelled() {
    let desk = desk("view-for-changed", json!([events()]));
    desk.grant(WEEK, events());
    let gone = json!({ "id": "example.nobody" });
    desk.fails(ENGINE, "data.query", query(gone), ErrorCode::Cancelled);
    // Opened as the person's, answered by the app.
    let as_file = json!({ "id": WEEK });
    desk.fails(
        ENGINE,
        "data.query",
        query(as_file.clone()),
        ErrorCode::Cancelled,
    );
    // Opened as the app's, answered now by the person's file of the id.
    write_file(&desk, &week_view(WEEK));
    desk.fails(
        ENGINE,
        "data.query",
        query(for_week()),
        ErrorCode::Cancelled,
    );
    desk.ok(ENGINE, "data.query", query(as_file));
    // Opened as another app's.
    let other = json!({ "id": WEEK, "app": HANDER });
    desk.fails(ENGINE, "data.query", query(other), ErrorCode::Cancelled);
}

#[test]
fn a_view_handed_inline_runs_as_the_app_that_handed_it() {
    let desk = desk("view-for-handed", json!([]));
    let by_app = json!({ "by": HANDER });
    desk.fails(
        ENGINE,
        "data.query",
        query(by_app.clone()),
        ErrorCode::PermissionDenied,
    );
    let refused = desk.fails(
        ENGINE,
        "fs.read",
        calls(&by_app)[4].1.clone(),
        ErrorCode::PermissionDenied,
    );
    assert!(refused.message.contains(HANDER), "{}", refused.message);
    for by in ["desk", "desk.palette", "cli", ENGINE, "agent:eris"] {
        desk.ok(ENGINE, "data.query", query(json!({ "by": by })));
    }
}

#[test]
fn an_engine_names_the_view_on_every_view_call() {
    let desk = desk("view-for-unnamed", json!([]));
    desk.grant("desk.views", json!({ "permission": "data:read" }));
    for engine in ["desk.views", ENGINE] {
        for (method, params) in calls(&Value::Null) {
            let refused = desk.fails(engine, method, params, ErrorCode::InvalidParams);
            assert!(
                refused.message.contains("(view)"),
                "{method}: {}",
                refused.message
            );
        }
    }
    // Another caller leaves it out as before.
    desk.grant("desk", events());
    desk.ok(
        "desk",
        "data.query",
        json!({ "query": { "kinds": ["event"] }, "scope": events() }),
    );
}

#[test]
fn the_view_methods_are_the_ones_the_engines_tests_hold_them_to() {
    // The SDK's test host refuses the same calls, and the check of the engines' sources reads its list.
    let root = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../packages/app-sdk/src/testing"
    );
    let text = std::fs::read_to_string(format!("{root}/view-engines.ts")).unwrap();
    let list = &text[text.find("VIEW_METHODS = new Set([").unwrap()..];
    let list = &list[..list.find("]);").unwrap()];
    let mut theirs: Vec<&str> = list.split('"').skip(1).step_by(2).collect();
    let mut ours: Vec<&str> = calls(&Value::Null).into_iter().map(|(m, _)| m).collect();
    theirs.sort_unstable();
    ours.sort_unstable();
    assert_eq!(theirs, ours);
}

#[test]
fn a_subscription_for_an_apps_view_ends_when_the_app_loses_the_grant() {
    let desk = desk("view-for-subscription", json!([events()]));
    let grant = desk.grant(WEEK, events());
    let id = desk.ok(ENGINE, "data.subscribe", query(for_week()))["subscriptionId"].clone();
    let revoke = json!({ "grantId": grant, "scope": { "permission": "perm:manage" } });
    desk.grant("desk", json!({ "permission": "perm:manage" }));
    desk.ok("desk", "perm.revoke", revoke);
    let ended = json!({ "subscriptionId": id });
    desk.fails(ENGINE, "data.unsubscribe", ended, ErrorCode::NotFound);
}

#[test]
fn the_person_hears_once_per_app_that_its_views_were_refused() {
    let desk = desk("view-for-notice", json!([]));
    desk.fails(
        ENGINE,
        "data.query",
        query(for_week()),
        ErrorCode::PermissionDenied,
    );
    let notices = desk.named("ui.notified", Duration::from_millis(100));
    assert_eq!(notices.len(), 1, "{notices:?}");
    let data = &notices[0].1["data"];
    assert_eq!(data["caller"], "core");
    assert!(data["title"].as_str().unwrap().contains(WEEK), "{data}");
    assert!(
        data["body"].as_str().unwrap().contains("does not ask"),
        "{data}"
    );
    assert_eq!(data["action"]["command"], "desk.settings.apps");
    // Again, and after a restart: nothing more.
    desk.fails(
        ENGINE,
        "fs.read",
        calls(&for_week())[4].1.clone(),
        ErrorCode::PermissionDenied,
    );
    assert!(
        desk.named("ui.notified", Duration::from_millis(100))
            .is_empty()
    );
    let desk = desk.restart(None);
    let apps = temp("view-for-notice-again");
    desk.core.install_app(&week_app(&apps, json!([])), false);
    desk.grant(ENGINE, json!({ "permission": "data:read" }));
    desk.fails(
        ENGINE,
        "data.query",
        query(for_week()),
        ErrorCode::PermissionDenied,
    );
    assert!(
        desk.named("ui.notified", Duration::from_millis(100))
            .is_empty()
    );
}

/// `example.chat.show`, a command its own app registers, so a granted call starts.
fn register_chat_show(desk: &Desk) {
    let registered = json!({ "id": "example.chat.show", "title": "Chat: show" });
    desk.ok("desk", "cmd.register", registered);
}

/// Records what shell.open would open.
#[derive(Clone, Default)]
struct Recorder(Arc<Mutex<Vec<String>>>);

impl Recorder {
    fn urls(&self) -> Vec<String> {
        self.0.lock().unwrap().clone()
    }
}

impl Opener for Recorder {
    fn open_url(&self, url: &str) -> Result<(), desk_sys::Error> {
        self.0.lock().unwrap().push(url.to_owned());
        Ok(())
    }

    fn reveal(&self, path: &Path) -> Result<(), desk_sys::Error> {
        self.0.lock().unwrap().push(path.display().to_string());
        Ok(())
    }
}
