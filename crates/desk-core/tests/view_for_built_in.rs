//! The built-in view apps hold what their views read and run (ADR 0948): each items source and each
//! command a view they supply names passes the core's check against the app, as `desk.universal`
//! calls it for that view.

mod layer;

use std::path::Path;

use desk_bridge::ErrorCode;
use layer::Desk;
use serde_json::{Value, json};

const ENGINE: &str = "desk.universal";

/// Each items source and command a universal view (or page) reads or runs.
fn reads(view: &Value) -> (Vec<Value>, Vec<String>) {
    let sections = view["sections"]
        .as_array()
        .cloned()
        .unwrap_or_else(|| vec![view.clone()]);
    let (mut items, mut commands) = (vec![], vec![]);
    for section in &sections {
        // What it reads, without the filters its templates fill at run time.
        if let Some(query) = section["source"]["items"].as_object() {
            let read = query
                .iter()
                .filter(|(k, _)| *k == "kinds" || *k == "sources");
            items.push(Value::Object(
                read.map(|(k, v)| (k.clone(), v.clone())).collect(),
            ));
        }
        let named = section["actions"].as_array().into_iter().flatten();
        let named = named.chain([&section["source"], &section["send"], &section["move"]]);
        commands.extend(named.filter_map(|v| v["command"].as_str().map(str::to_owned)));
    }
    (items, commands)
}

#[test]
fn the_built_in_view_apps_hold_what_their_views_read_and_run() {
    let desk = Desk::new("view-for-built-in", None);
    desk.grant(ENGINE, json!({ "permission": "data:read" }));
    desk.grant(ENGINE, json!({ "permission": "cmd:invoke", "ids": ["*"] }));
    desk.grant("desk", layer::view_manage());
    let repo = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
    desk.core.install_apps_in(&repo, true);
    let listed = layer::views::list(&desk);
    let all = listed.as_array().unwrap().iter();
    let supplied: Vec<&Value> = all.filter(|v| v["app"].is_string()).collect();
    assert!(supplied.len() >= 3, "{listed}");
    let mut checked = 0;
    for listed in supplied {
        let (id, app) = (listed["id"].as_str().unwrap(), listed["app"].clone());
        let got = json!({ "id": id, "scope": layer::view_manage() });
        let view = desk.ok("desk", "view.get", got)["view"].clone();
        let named = json!({ "id": id, "app": app });
        let (items, commands) = reads(&view);
        for query in items {
            // The narrowest scope the query reads under, as the SDK sends it.
            let mut scope = json!({ "permission": "data:read" });
            for key in ["kinds", "sources"] {
                if query[key].is_array() {
                    scope[key] = query[key].clone();
                }
            }
            let read = json!({ "query": query, "scope": scope, "view": named });
            let answer = desk.call(ENGINE, "data.query", read);
            assert!(answer.is_ok(), "{id} reads {query}: {answer:?}");
            checked += 1;
        }
        for command in commands {
            let scope = json!({ "permission": "cmd:invoke", "ids": [command] });
            let run = json!({ "id": command, "scope": scope, "view": named });
            // Nothing answers the command here: past the check, it is not found.
            let answer = desk.call(ENGINE, "cmd.invoke", run);
            let code = answer.err().map(|e| e.code);
            assert_ne!(
                code,
                Some(ErrorCode::PermissionDenied),
                "{id} runs {command}"
            );
            checked += 1;
        }
    }
    assert!(checked > 10, "{checked} reads and runs checked");
}
