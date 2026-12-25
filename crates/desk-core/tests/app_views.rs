//! view.list and view.get over the enabled view apps' views next to the person's files: each
//! with its source and app, read-only, shadowed by the person's file of its id, announced as
//! view.changed when a view app is installed, turned on or off or reloaded, reported when invalid.

mod layer;

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use desk_bridge::ErrorCode;
use layer::views::{
    app, call, changed, file, get, ids, list, rewrite_manifest, set, set_enabled, to_desk, view,
    write_file, yaml,
};
use layer::{Desk, temp, view_manage};
use serde_json::{Value, json};

fn today() -> Value {
    let mut today = view("example.today", "Today");
    today["description"] = json!("What is on today.");
    today
}

fn notes() -> Value {
    let mut notes = view("example.notes", "Notes");
    notes["description"] = json!("The notes touched this week.");
    notes
}

/// `example.today`, whose inline view is `today()`.
fn today_app(parent: &Path) -> PathBuf {
    app(parent, "example.today", json!({ "view": today() }), &[])
}

/// `example.boards`, whose views are a YAML file (`example.boards.board`) and a JSON one
/// (`example.boards.week`).
fn boards_app(parent: &Path) -> PathBuf {
    let views = json!({ "views": ["views/board.yaml", "views/week.json"] });
    let board = (
        "views/board.yaml",
        yaml(&view("example.boards.board", "Board")),
    );
    let week = (
        "views/week.json",
        view("example.boards.week", "Week").to_string(),
    );
    app(parent, "example.boards", views, &[board, week])
}

/// A desk whose `desk` holds view:manage and app:manage, and a folder for the apps.
fn desk(tag: &str) -> (Desk, PathBuf) {
    let desk = Desk::new(tag, None);
    desk.grant("desk", view_manage());
    desk.grant("desk", json!({ "permission": "app:manage" }));
    (desk, temp(&format!("{tag}-apps")))
}

#[test]
fn view_list_names_each_views_source_app_views_next_to_files() {
    let (desk, apps) = desk("app-views-list");
    desk.core.install_app(&today_app(&apps), false);
    desk.core.install_app(&boards_app(&apps), false);
    write_file(&desk, &notes());
    let summary = |id: &str, title: &str, app: &str| json!({ "id": id, "version": "0.1.0", "title": title, "source": "app", "app": app });
    let mut today = summary("example.today", "Today", "example.today");
    today["description"] = json!("What is on today.");
    let file = json!({
        "id": "example.notes", "version": "0.1.0", "title": "Notes",
        "description": "The notes touched this week.", "source": "file",
    });
    let expected = json!([
        summary("example.boards.board", "Board", "example.boards"),
        summary("example.boards.week", "Week", "example.boards"),
        file,
        today,
    ]);
    assert_eq!(list(&desk), expected);
}

#[test]
fn view_get_answers_an_app_view_whole_with_its_source() {
    let (desk, apps) = desk("app-views-get");
    desk.core.install_app(&today_app(&apps), false);
    desk.core.install_app(&boards_app(&apps), false);
    write_file(&desk, &notes());
    let from = |view: Value, app: &str| json!({ "view": view, "source": "app", "app": app });
    assert_eq!(
        get(&desk, "example.today").unwrap(),
        from(today(), "example.today")
    );
    let board = from(view("example.boards.board", "Board"), "example.boards");
    assert_eq!(get(&desk, "example.boards.board").unwrap(), board);
    let week = from(view("example.boards.week", "Week"), "example.boards");
    assert_eq!(get(&desk, "example.boards.week").unwrap(), week);
    let notes = json!({ "view": notes(), "source": "file" });
    assert_eq!(get(&desk, "example.notes").unwrap(), notes);
    assert_eq!(
        get(&desk, "example.nobody").unwrap_err().code,
        ErrorCode::NotFound
    );
}

#[test]
fn a_persons_file_shadows_an_app_view_of_the_same_id() {
    let (desk, apps) = desk("app-views-shadow");
    let mut mine = today();
    mine["title"] = json!("My today");
    write_file(&desk, &mine);
    desk.core.install_app(&today_app(&apps), false);
    assert_eq!(changed(&desk), [], "a shadowed id is not announced");
    let summary = json!({
        "id": "example.today", "version": "0.1.0", "title": "My today",
        "description": "What is on today.", "source": "file",
    });
    assert_eq!(list(&desk), json!([summary]));
    let answer = json!({ "view": mine, "source": "file" });
    assert_eq!(get(&desk, "example.today").unwrap(), answer);

    mine["title"] = json!("My today, again");
    call(&desk, "view.save", json!({ "view": mine })).unwrap();
    let text = fs::read_to_string(file(&desk, "example.today")).unwrap();
    assert_eq!(yaml_serde::from_str::<Value>(&text).unwrap(), mine);
    changed(&desk);

    call(&desk, "view.remove", json!({ "id": "example.today" })).unwrap();
    assert!(!file(&desk, "example.today").exists());
    let app = json!({ "view": today(), "source": "app", "app": "example.today" });
    assert_eq!(get(&desk, "example.today").unwrap(), app);
    assert_eq!(changed(&desk), to_desk(&[("example.today", "saved")]));
}

#[test]
fn view_save_of_an_app_owned_id_without_a_file_is_invalid_params_naming_the_app() {
    let (desk, apps) = desk("app-views-save");
    desk.core.install_app(&boards_app(&apps), false);
    changed(&desk);
    let error = call(
        &desk,
        "view.save",
        json!({ "view": view("example.boards.board", "Mine") }),
    );
    let error = error.unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidParams, "{}", error.message);
    assert!(
        error.message.contains("owned by app example.boards"),
        "{}",
        error.message
    );
    let folder = desk.home.join(".desk/views");
    assert_eq!(
        fs::read_dir(folder).map(|d| d.count()).unwrap_or(0),
        0,
        "nothing is written"
    );
    assert_eq!(changed(&desk), []);
    let got = get(&desk, "example.boards.board").unwrap();
    assert_eq!(got["view"], view("example.boards.board", "Board"));
    assert_eq!(got["source"], "app");
}

#[test]
fn view_remove_of_an_app_view_is_invalid_params() {
    let (desk, apps) = desk("app-views-remove");
    desk.core.install_app(&today_app(&apps), false);
    changed(&desk);
    let error = call(&desk, "view.remove", json!({ "id": "example.today" })).unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidParams, "{}", error.message);
    assert!(
        error.message.contains("app example.today"),
        "{}",
        error.message
    );
    assert_eq!(ids(&desk), ["example.today"]);
    assert_eq!(changed(&desk), []);
    let nobody = call(&desk, "view.remove", json!({ "id": "example.nobody" }));
    assert_eq!(nobody.unwrap_err().code, ErrorCode::NotFound);
}

#[test]
fn disabling_a_view_app_removes_its_views_and_enabling_brings_them_back() {
    let (desk, apps) = desk("app-views-toggle");
    desk.core.install_app(&boards_app(&apps), false);
    changed(&desk);

    set_enabled(&desk, "example.boards", false);
    assert_eq!(ids(&desk), Vec::<String>::new());
    for id in ["example.boards.board", "example.boards.week"] {
        assert_eq!(
            get(&desk, id).unwrap_err().code,
            ErrorCode::NotFound,
            "{id}"
        );
    }
    let removed = [
        ("example.boards.board", "removed"),
        ("example.boards.week", "removed"),
    ];
    assert_eq!(changed(&desk), to_desk(&removed));

    set_enabled(&desk, "example.boards", true);
    assert_eq!(ids(&desk), ["example.boards.board", "example.boards.week"]);
    let saved = [
        ("example.boards.board", "saved"),
        ("example.boards.week", "saved"),
    ];
    assert_eq!(changed(&desk), to_desk(&saved));
}

#[test]
fn installing_or_reloading_a_view_app_announces_its_views() {
    let (desk, apps) = desk("app-views-reload");
    let dir = boards_app(&apps);
    fs::write(
        dir.join("views/month.yaml"),
        yaml(&view("example.boards.month", "Month")),
    )
    .unwrap();
    desk.core.install_app(&dir, false);
    let saved = [
        ("example.boards.board", "saved"),
        ("example.boards.week", "saved"),
    ];
    assert_eq!(changed(&desk), to_desk(&saved));

    // The OS watch is in place once watch_apps returns: nothing to wait for.
    let _watcher = desk.core.watch_apps().expect("the app watcher starts");
    let views = json!(["views/board.yaml", "views/month.yaml"]);
    let manifest =
        json!({ "id": "example.boards", "version": "0.1.0", "kind": "view", "views": views });
    rewrite_manifest(&dir, &manifest.to_string());
    let reloaded = [
        ("example.boards.board", "saved"),
        ("example.boards.month", "saved"),
        ("example.boards.week", "removed"),
    ];
    reload_announces(&desk, &saved, &reloaded);
    assert_eq!(ids(&desk), ["example.boards.board", "example.boards.month"]);

    rewrite_manifest(&dir, "{ \"id\": \"example.boards\", ");
    let saved = [
        ("example.boards.board", "saved"),
        ("example.boards.month", "saved"),
    ];
    let failed = [
        ("example.boards.board", "removed"),
        ("example.boards.month", "removed"),
    ];
    reload_announces(&desk, &saved, &failed);
    assert_eq!(ids(&desk), Vec::<String>::new());
}

/// Wait for the reload of example.boards that announces `changes`; each reload is an app.changed
/// and then its view.changed. The watcher reloads on any file event in the folder, so a write that
/// landed before the watch, or the staged manifest when its rename comes late, can reload the
/// app as it was: that reload announces `unchanged` again and is let through. Any other
/// announcement, or a view.changed outside a reload, fails.
fn reload_announces(desk: &Desk, unchanged: &[(&str, &str)], changes: &[(&str, &str)]) {
    let (unchanged, changes) = (set(unchanged), set(changes));
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut reload: Option<BTreeSet<(String, String, String)>> = None;
    while reload.as_ref() != Some(&changes) {
        let left = deadline.saturating_duration_since(Instant::now());
        let delivery = desk.seen.recv_timeout(left).unwrap_or_else(|_| {
            panic!("no reload announced {changes:?} within 10 s; the last one: {reload:?}")
        });
        let to = delivery.to.unwrap_or_default().join(",");
        let event = serde_json::to_value(delivery.event).unwrap();
        let (data, text) = (&event["data"], |v: &Value| v.as_str().unwrap().to_owned());
        if event["event"] == "app.changed" && data["app"] == "example.boards" {
            if let Some(earlier) = reload.replace(BTreeSet::new()) {
                assert_eq!(earlier, unchanged, "a reload before the change");
            }
        } else if event["event"] == "view.changed" {
            let reload = reload.as_mut().expect("a view.changed outside a reload");
            reload.insert((to, text(&data["id"]), text(&data["change"])));
        }
    }
}

#[test]
fn an_invalid_app_view_is_reported_and_left_out_and_the_desk_keeps_going() {
    let (desk, apps) = desk("app-views-invalid");
    let mut unresolved = view("example.boards.unresolved", "Unresolved");
    unresolved["layout"]["binding"]["sources"] = json!(["$calendar", "$mail"]);
    let paths = [
        "views/board.yaml",
        "views/broken.yaml",
        "views/unresolved.json",
        "views/missing.yaml",
    ];
    let files = [
        (
            "views/board.yaml",
            yaml(&view("example.boards.board", "Board")),
        ),
        ("views/broken.yaml", "title: [unclosed\n  : :".to_owned()),
        ("views/unresolved.json", unresolved.to_string()),
    ];
    let boards = app(&apps, "example.boards", json!({ "views": paths }), &files);
    desk.core.install_app(&boards, false);
    let loose = view("example.loose", "Last {params.days} days");
    desk.core.install_app(
        &app(&apps, "example.loose", json!({ "view": loose }), &[]),
        false,
    );

    assert_eq!(ids(&desk), ["example.boards.board"]);
    let problems = desk.core.view_problems();
    assert_eq!(problems.len(), 4, "{problems:?}");
    let named = |app: &str, path: &str| {
        let found = problems.iter().any(|p| p.contains(app) && p.contains(path));
        assert!(found, "no problem names {app} and {path}: {problems:?}");
    };
    for path in &paths[1..] {
        named("example.boards", path);
    }
    named("example.loose", "app.json");
    let scope = json!({ "permission": "app:manage" });
    let listed = desk.ok("desk", "app.list", json!({ "scope": scope }));
    let statuses: Vec<(&str, &str)> = listed["apps"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| (p["id"].as_str().unwrap(), p["status"].as_str().unwrap()))
        .collect();
    assert_eq!(
        statuses,
        [("example.boards", "ready"), ("example.loose", "ready")]
    );
    assert_eq!(
        get(&desk, "example.boards.board").unwrap()["view"],
        view("example.boards.board", "Board")
    );
}

// #1996, ADR 0937: what an app supplies is under its own id, as its commands are.
#[test]
fn a_view_an_app_supplies_under_another_id_is_left_out_and_named_in_the_problems() {
    let (desk, apps) = desk("app-views-own-id");
    let paths = ["views/week.json", "views/today.json", "views/board.yaml"];
    let files = [
        (
            "views/week.json",
            view("example.boards.week", "Week").to_string(),
        ),
        ("views/today.json", view("desk.today", "Today").to_string()),
        ("views/board.yaml", yaml(&view("example.board", "Board"))),
    ];
    let boards = app(&apps, "example.boards", json!({ "views": paths }), &files);
    desk.core.install_app(&boards, false);
    let inline = json!({ "view": view("example.notes", "Notes") });
    desk.core
        .install_app(&app(&apps, "example.loose", inline, &[]), false);
    desk.core.install_app(&today_app(&apps), false);

    assert_eq!(ids(&desk), ["example.boards.week", "example.today"]);
    let week = view("example.boards.week", "Week");
    let answer = json!({ "view": week, "source": "app", "app": "example.boards" });
    assert_eq!(get(&desk, "example.boards.week").unwrap(), answer);
    for id in ["desk.today", "example.board", "example.notes"] {
        assert_eq!(
            get(&desk, id).unwrap_err().code,
            ErrorCode::NotFound,
            "{id}"
        );
    }
    let problems = desk.core.view_problems();
    assert_eq!(problems.len(), 3, "{problems:?}");
    let named = |app: &str, place: &str, id: &str| {
        let found = problems
            .iter()
            .any(|p| p.starts_with(&format!("{app}: {place}")) && p.contains(id));
        assert!(
            found,
            "no problem names {app}, {place} and {id}: {problems:?}"
        );
    };
    named("example.boards", "views/today.json", "desk.today");
    named("example.boards", "views/board.yaml", "example.board");
    named("example.loose", "app.json", "example.notes");
}

#[test]
fn two_apps_with_one_view_id_list_the_first_and_report_the_other() {
    let (desk, apps) = desk("app-views-twice");
    for (id, title) in [("example.board", "Board A"), ("example.board.b", "Board B")] {
        let fields = json!({ "view": view("example.board.b", title) });
        desk.core.install_app(&app(&apps, id, fields, &[]), false);
    }
    let listed = list(&desk);
    assert_eq!(listed.as_array().unwrap().len(), 1, "{listed}");
    assert_eq!(listed[0]["app"], "example.board");
    let problems = desk.core.view_problems();
    assert_eq!(problems.len(), 1, "{problems:?}");
    for name in ["example.board.b", "example.board"] {
        assert!(problems[0].contains(name), "{name}: {problems:?}");
    }
    changed(&desk);

    set_enabled(&desk, "example.board", false);
    let b = json!({ "view": view("example.board.b", "Board B"), "source": "app", "app": "example.board.b" });
    assert_eq!(get(&desk, "example.board.b").unwrap(), b);
    assert_eq!(changed(&desk), to_desk(&[("example.board.b", "saved")]));
}

#[test]
fn the_built_in_apps_list_desk_today_desk_item_and_the_chat_digest() {
    let desk = Desk::new("app-views-built-in", None);
    desk.grant("desk", view_manage());
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
    desk.core.install_apps_in(&repo, true);
    let listed = list(&desk);
    let line = |v: &Value| (v["id"].clone(), v["app"].clone(), v["type"].clone());
    let found: Vec<_> = listed.as_array().unwrap().iter().map(line).collect();
    // Universal views since ADR 0103: the item card is a detail, Today and the digest are pages.
    let page = Value::Null;
    let expected = [
        (json!("desk.item"), json!("desk.item"), json!("detail")),
        (json!("desk.today"), json!("desk.today"), page.clone()),
        (json!("endue.chat-digest"), json!("endue.chat-digest"), page),
    ];
    assert_eq!(found, expected);
    assert!(listed[1]["sections"].as_u64() > Some(1) && listed[2]["sections"].as_u64() > Some(1));
    let text = fs::read_to_string(repo.join("today/app.json")).unwrap();
    let manifest: Value = serde_json::from_str(&text).unwrap();
    let answer = json!({ "view": manifest["view"], "source": "app", "app": "desk.today" });
    assert_eq!(get(&desk, "desk.today").unwrap(), answer);
    assert_eq!(desk.core.view_problems(), Vec::<String>::new());
}

#[test]
fn a_view_apps_universal_views_are_listed_with_their_type_and_opened_by_view_get() {
    let (desk, apps) = desk("app-views-universal");
    let source = json!({ "items": { "kinds": ["task"] } });
    let section = json!({ "type": "stat", "source": source });
    let page = json!({ "id": "example.day", "title": "Day", "sections": [section] });
    let board = json!({ "id": "example.day.tasks", "type": "kanban", "source": source });
    let nameless = json!({ "type": "list", "source": source }).to_string();
    let (day, tasks) = (
        ("v/day.json", page.to_string()),
        ("v/tasks.yaml", yaml(&board)),
    );
    let files = [day, tasks, ("v/nameless.json", nameless)];
    let fields = json!({ "views": ["v/day.json", "v/tasks.yaml", "v/nameless.json"] });
    desk.core
        .install_app(&app(&apps, "example.day", fields, &files), false);
    let mine = |mut line: Value| {
        (line["source"], line["app"]) = (json!("app"), json!("example.day"));
        line
    };
    let day = mine(json!({ "id": "example.day", "title": "Day", "sections": 1 }));
    let tasks =
        mine(json!({ "id": "example.day.tasks", "title": "example.day.tasks", "type": "kanban" }));
    assert_eq!(list(&desk), json!([day, tasks]));
    let from = |view: &Value| json!({ "view": view, "source": "app", "app": "example.day" });
    assert_eq!(get(&desk, "example.day").unwrap(), from(&page));
    assert_eq!(get(&desk, "example.day.tasks").unwrap(), from(&board));
    let why = "example.day: v/nameless.json: an app's universal view needs its id";
    assert_eq!(desk.core.view_problems(), [why]);
}
