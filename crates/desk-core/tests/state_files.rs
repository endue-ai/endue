//! One rule for every state file the desk owns (ADR 0061): a file that cannot be read as what it
//! should hold starts empty, is kept beside itself as `<name>.broken`, and is reported once, so the
//! runtime can name it. A missing file is not broken. The next write never touches the `.broken` copy.
//! What Eris keeps is under the same rule: her routines, the list of her conversations, the MCP
//! servers of this computer and the way back for her brain settings.

mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;

use desk_brain_endue::HttpBrain;
use desk_core::{
    BrainOptions, Brains, BrokenFile, Core, LocalAgents, LocalAgentsOptions, MockRemote,
};
use serde_json::json;
use support::{call, home, roots};

const GARBAGE: &str = "{";

/// A core with every state file of the data folder under `home/data`.
fn core_on(home: &Path) -> Core {
    let data = home.join("data");
    let brain = Arc::new(HttpBrain::new("http://127.0.0.1:9/v0").unwrap());
    let options = BrainOptions {
        state_file: Some(data.join("brain.json")),
        ..BrainOptions::default()
    };
    Core::new(roots(home))
        .with_store_file(data.join("store.json"))
        .with_settings_file(data.join("settings.json"))
        .with_grant_file(data.join("grants.json"))
        .with_app_store(data.join("apps.json"))
        .with_secrets_file(data.join("secrets.json"))
        .with_sync(Arc::new(MockRemote::new()), Some(data.join("sync.json")))
        .with_brain(brain, options)
}

const FILES: [&str; 7] = [
    "store.json",
    "settings.json",
    "grants.json",
    "apps.json",
    "secrets.json",
    "sync.json",
    "brain.json",
];

fn names(broken: &[BrokenFile]) -> Vec<String> {
    let mut names: Vec<String> = broken.iter().map(|file| file.name.clone()).collect();
    names.sort();
    names
}

#[test]
fn each_unreadable_state_file_starts_empty_and_is_kept_broken() {
    let home = home("state-broken");
    let data = home.join("data");
    fs::create_dir_all(&data).unwrap();
    for name in FILES {
        fs::write(data.join(name), GARBAGE).unwrap();
    }

    let core = core_on(&home);

    let broken = core.broken_files();
    let mut expected: Vec<String> = FILES.iter().map(|name| (*name).to_owned()).collect();
    expected.sort();
    assert_eq!(names(&broken), expected, "each file is named once");
    for file in &broken {
        let kept = data.join(format!("{}.broken", file.name));
        assert_eq!(file.kept, kept, "{} is kept beside itself", file.name);
        assert_eq!(fs::read_to_string(&kept).unwrap(), GARBAGE);
    }

    // Each starts empty: the store and the settings hold nothing, and the person's own state works.
    let got = call(
        &core,
        "example.notes",
        "store.get",
        json!({ "key": "draft" }),
    )
    .unwrap();
    assert_eq!(got, json!({}));
    call(
        &core,
        "example.notes",
        "store.set",
        json!({ "key": "draft", "value": 1 }),
    )
    .unwrap();
    let stored: serde_json::Value =
        serde_json::from_str(&fs::read_to_string(data.join("store.json")).unwrap()).unwrap();
    assert_eq!(
        stored["example.notes"]["draft"], 1,
        "the next write starts afresh"
    );
    assert_eq!(
        fs::read_to_string(data.join("store.json.broken")).unwrap(),
        GARBAGE,
        "the next write leaves the broken copy alone"
    );

    // Reported once: asking again names the same files, and a restart on good files names none.
    assert_eq!(names(&core.broken_files()), expected);
    drop(core);
    let again = core_on(&home);
    let left: Vec<String> = names(&again.broken_files());
    assert!(
        !left.contains(&"store.json".to_owned()),
        "a readable store is not broken: {left:?}"
    );
}

#[test]
fn a_missing_or_readable_state_file_is_not_broken() {
    let home = home("state-fine");
    let data = home.join("data");
    fs::create_dir_all(&data).unwrap();
    fs::write(
        data.join("store.json"),
        r#"{ "example.notes": { "draft": 2 } }"#,
    )
    .unwrap();
    fs::write(
        data.join("apps.json"),
        r#"{ "enabled": { "example.notes": false } }"#,
    )
    .unwrap();

    let core = core_on(&home);

    assert!(core.broken_files().is_empty(), "{:?}", core.broken_files());
    let got = call(
        &core,
        "example.notes",
        "store.get",
        json!({ "key": "draft" }),
    )
    .unwrap();
    assert_eq!(got, json!({ "value": 2 }));
    for name in FILES {
        assert!(!data.join(format!("{name}.broken")).exists(), "{name}");
    }
}

#[test]
fn an_unreadable_item_index_is_kept_broken_and_opened_fresh() {
    let home = home("state-index");
    let data = home.join("data");
    fs::create_dir_all(&data).unwrap();
    let garbage = "this is not a SQLite database at all, just text";
    fs::write(data.join("index.sqlite"), garbage).unwrap();

    let core = Core::new(roots(&home)).with_index_file(data.join("index.sqlite"));

    assert_eq!(names(&core.broken_files()), vec!["index.sqlite".to_owned()]);
    assert_eq!(
        fs::read_to_string(data.join("index.sqlite.broken")).unwrap(),
        garbage
    );
    assert!(core.index_problem().is_none(), "a fresh index opened");
    let scope = json!({ "permission": "data:read", "kinds": ["task"] });
    support::grant(&core, "example.notes", scope.clone());
    let query = json!({ "kinds": ["task"] });
    let page = call(
        &core,
        "example.notes",
        "data.query",
        json!({ "query": query, "scope": scope }),
    )
    .unwrap();
    assert_eq!(
        page["items"],
        json!([]),
        "data.* answers from the empty index"
    );
}

#[test]
fn an_unparseable_view_file_is_kept_broken_at_start() {
    let home = home("state-views");
    let views = home.join(".desk/views");
    fs::create_dir_all(&views).unwrap();
    fs::write(views.join("torn.yaml"), "id: torn\nlayout: [unclosed\n").unwrap();
    // Parses, but is not a view: a view problem, and the person's file stays where it is.
    fs::write(views.join("odd.yaml"), "id: odd\nnot_a_view_field: true\n").unwrap();

    let core = Core::new(roots(&home));
    let kept = core.keep_broken_views();

    assert_eq!(names(&kept), vec!["torn.yaml".to_owned()]);
    assert_eq!(names(&core.broken_files()), vec!["torn.yaml".to_owned()]);
    assert!(views.join("torn.yaml.broken").exists());
    assert!(!views.join("torn.yaml").exists());
    assert!(
        views.join("odd.yaml").exists(),
        "a schema problem keeps its file"
    );
    assert!(
        core.view_problems().iter().any(|p| p.contains("odd.yaml")),
        "{:?}",
        core.view_problems()
    );
}

/// What Eris keeps, by the name a start reports each under: a file in a folder of its own is named
/// with that folder.
const ERIS_FILES: [&str; 6] = [
    "brain-settings-history.json",
    "conversations/index.json",
    "mcp-local.json",
    "routines/held.json",
    "routines/routines.json",
    "routines/runs.json",
];

/// JSON, but of another shape than any of the files holds.
const ANOTHER_SHAPE: &str = r#"{ "version": "next", "entries": 7, "servers": [], "routines": {} }"#;

/// A core keeping Eris's routines, conversations, MCP servers and brain settings under `home/data`.
fn core_with_eris(home: &Path) -> Core {
    let data = home.join("data");
    let core = Core::new(roots(home))
        .with_routines_dir(data.join("routines"))
        .with_conversations_dir(data.join("conversations"))
        .with_mcp_file(data.join("mcp-local.json"))
        .with_settings_file(data.join("settings.json"))
        .with_brains(Brains::default().with_folder(&data));
    for permission in ["brain:converse", "connector:manage"] {
        support::grant(&core, "desk", json!({ "permission": permission }));
    }
    core
}

/// One change in each of Eris's holders, so each writes its file.
fn change_what_eris_keeps(core: &Core) {
    let routine = json!({ "id": "weekly", "name": "주간 요약", "when": { "every": 30 },
        "line": "Send the weekly summary.", "allow": [], "output": "notice", "missed": "skip",
        "enabled": true });
    call(core, "desk", "routines.set", json!({ "routine": routine })).unwrap();
    let converse = json!({ "scope": { "permission": "brain:converse" } });
    call(core, "desk", "brain.conversations.new", converse).unwrap();
    let server = json!({ "id": "catalog", "label": "Catalog", "command": "/opt/catalog",
        "scope": { "permission": "connector:manage" } });
    call(core, "desk", "mcp.save", server).unwrap();
    let brain = json!({ "key": "brain.use", "value": "claude" });
    call(core, "desk", "settings.set", brain).unwrap();
}

#[test]
fn what_eris_keeps_starts_empty_and_is_kept_broken_when_it_cannot_be_read() {
    let home = home("state-eris-broken");
    let data = home.join("data");
    // Half of a file or none of it, as a quit in the middle of a write leaves it, or JSON of another
    // shape, as a newer desk may have written it: none is what the file holds.
    let left = |name: &str| match name {
        "routines/runs.json" | "mcp-local.json" => ANOTHER_SHAPE,
        "routines/held.json" | "brain-settings-history.json" => "",
        _ => GARBAGE,
    };
    for name in ERIS_FILES {
        fs::create_dir_all(data.join(name).parent().unwrap()).unwrap();
        fs::write(data.join(name), left(name)).unwrap();
    }

    let core = core_with_eris(&home);

    assert_eq!(
        names(&core.broken_files()),
        ERIS_FILES,
        "each is named once"
    );
    for file in core.broken_files() {
        let kept = data.join(format!("{}.broken", file.name));
        assert_eq!(file.kept, kept, "{} is kept beside itself", file.name);
        assert_eq!(fs::read_to_string(&kept).unwrap(), left(&file.name));
        assert!(!data.join(&file.name).exists(), "{} was moved", file.name);
    }
    let listed = call(&core, "desk", "routines.list", json!({})).unwrap();
    assert_eq!(listed["routines"], json!([]), "the book starts empty");

    // Each holder writes its file anew, and the copy kept beside it stays as it was.
    change_what_eris_keeps(&core);
    for name in ERIS_FILES {
        let fresh = fs::read(data.join(name)).unwrap_or_else(|why| panic!("{name}: {why}"));
        assert!(
            serde_json::from_slice::<serde_json::Value>(&fresh).is_ok(),
            "{name} is written whole"
        );
        assert_eq!(
            fs::read_to_string(data.join(format!("{name}.broken"))).unwrap(),
            left(name),
            "the next write leaves {name}.broken alone"
        );
    }

    // A restart on the files just written names none, and a second unreadable file replaces the
    // older copy instead of piling up.
    drop(core);
    let again = core_with_eris(&home);
    assert!(
        again.broken_files().is_empty(),
        "{:?}",
        again.broken_files()
    );
    drop(again);
    fs::write(data.join("mcp-local.json"), GARBAGE).unwrap();
    let third = core_with_eris(&home);
    assert_eq!(names(&third.broken_files()), ["mcp-local.json"]);
    assert_eq!(
        fs::read_to_string(data.join("mcp-local.json.broken")).unwrap(),
        GARBAGE
    );
}

#[test]
fn what_eris_keeps_reads_back_when_it_is_whole_or_was_never_written() {
    let home = home("state-eris-fine");
    let data = home.join("data");
    let fresh = core_with_eris(&home);
    assert!(fresh.broken_files().is_empty(), "missing files are new");
    change_what_eris_keeps(&fresh);
    drop(fresh);

    let core = core_with_eris(&home);

    assert!(core.broken_files().is_empty(), "{:?}", core.broken_files());
    for name in ERIS_FILES {
        assert!(data.join(name).exists(), "{name} is still there");
        assert!(!data.join(format!("{name}.broken")).exists(), "{name}");
    }
    let listed = call(&core, "desk", "routines.list", json!({})).unwrap();
    assert_eq!(listed["routines"][0]["routine"]["name"], "주간 요약");
    let converse = json!({ "scope": { "permission": "brain:converse" } });
    let talks = call(&core, "desk", "brain.conversations.list", converse.clone()).unwrap();
    assert_eq!(talks["conversations"].as_array().unwrap().len(), 1);
    let manage = json!({ "scope": { "permission": "connector:manage" } });
    let servers = call(&core, "desk", "mcp.list", manage).unwrap();
    assert_eq!(servers["servers"][0]["id"], "catalog");
    let back = call(&core, "desk", "brain.revert", converse).unwrap();
    assert_eq!(back, json!({ "reverted": true, "keys": ["use"] }));
}

#[test]
fn the_persons_labels_and_review_answers_are_kept_broken_too() {
    let home = home("state-answers");
    let data = home.join("data");
    let kept = ["agents/accounts.json", "apps/.reviews.json"];
    for name in kept {
        fs::create_dir_all(data.join(name).parent().unwrap()).unwrap();
        fs::write(data.join(name), GARBAGE).unwrap();
    }
    let on = |home: &Path| {
        let agents = LocalAgentsOptions::new(home, Some(home.join("data/agents")));
        Core::new(roots(home))
            .with_market_dir(home.join("data/apps"))
            .with_local_agents(LocalAgents::new(agents))
    };

    let core = on(&home);

    assert_eq!(names(&core.broken_files()), kept);
    for name in kept {
        let aside = data.join(format!("{name}.broken"));
        assert_eq!(fs::read_to_string(aside).unwrap(), GARBAGE, "{name}");
        assert!(!data.join(name).exists(), "{name} was moved");
    }
    drop(core);
    // What each holder writes reads back: neither is kept broken at the next start.
    fs::write(
        data.join(kept[0]),
        r#"{ "labels": { "claude:1": "회사" } }"#,
    )
    .unwrap();
    let said = r#"{ "local.weather": { "said": "refused", "allowed": [] } }"#;
    fs::write(data.join(kept[1]), said).unwrap();
    let again = on(&home);
    assert!(
        again.broken_files().is_empty(),
        "{:?}",
        again.broken_files()
    );
    assert_eq!(fs::read_to_string(data.join(kept[1])).unwrap(), said);
}
