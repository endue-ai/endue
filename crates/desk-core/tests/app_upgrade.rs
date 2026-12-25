mod support;

use std::{collections::BTreeMap, fs};

use desk_core::app_upgrade::{archive, complete_export, prepare, read_lock};
use serde_json::{Value, json};

fn earlier() -> Value {
    serde_json::from_str(include_str!(
        "../../../specs/init/migrations/app-names-v0.json"
    ))
    .unwrap()
}

#[test]
fn previous_desk_reopens_twice_with_the_same_apps_and_grants() {
    let root = tempfile::tempdir().unwrap();
    let desk = root.path().join(".desk");
    let data = root.path().join("data");
    let names = earlier();
    let one = names["one"].as_str().unwrap();
    let many = names["many"].as_str().unwrap();
    let manifest = names["manifest"].as_str().unwrap();
    let market = data.join(many).join("third.notes");
    fs::create_dir_all(desk.join("profiles")).unwrap();
    fs::create_dir_all(&market).unwrap();
    let init = desk.join("init.yaml");
    let text = format!("# my setup\n{many}: {{ disabled: [third.notes] }}\n");
    fs::write(&init, &text).unwrap();
    fs::write(desk.join("profiles/work.yaml"), &text).unwrap();
    fs::write(
        desk.join(names["lock"].as_str().unwrap()),
        format!("version: 0\n{many}: []"),
    )
    .unwrap();
    let enabled = br#"{"enabled":{"third.notes":false}}"#;
    fs::write(data.join(names["registry"].as_str().unwrap()), enabled).unwrap();
    let scope = json!({"permission": names["scope"]});
    fs::write(
        market.join(manifest),
        json!({"permissions":[scope], "id":"third.notes", "version":"1.0.0", "kind":"ui", "entry":"index.html"}).to_string(),
    )
    .unwrap();
    fs::write(market.join("index.html"), "<p>Notes</p>").unwrap();
    let note = json!({(one): "my words", "title": names["commandPrefix"]});
    let store = json!({
        "third.notes": {"note": note},
        "desk": {
            (names["quarantine"].as_str().unwrap()): [{"id":"third.bad","version":"1"}],
            "shell.closed-windows": {"version":1, "closed":[{
                "id":"third.notes", "title":"Notes", "at":42, (one):"third.notes", (many):["third.notes"],
                "views":[format!("{}third.notes",names["viewPrefix"].as_str().unwrap())],
                "placement":{"id":"third.notes","app":"third.notes","x":0,"y":0,"w":300,"h":200,
                    "tabs":[{"id":"p1","view":format!("{}third.notes",names["viewPrefix"].as_str().unwrap())}]}
            }]},
            "session":{"version":1,"files":[{(one): "third.notes", "path":"a.md"}],"notices":[{
                "actions":[{"command":format!("{}turn-on-again",names["commandPrefix"].as_str().unwrap()),"args":{(one):"third.bad"}}]
            }]}
        }
    });
    fs::write(data.join("store.json"), store.to_string()).unwrap();
    let grants = json!({"version":1, "nextId":2, "grants":[{
        "caller":"third.notes","grant":{"grantId":"g2","permission":scope,"duration":"always","grantedAt":"2026-01-02T00:00:00Z"}
    }]});
    fs::write(data.join("grants.json"), grants.to_string()).unwrap();

    fs::write(desk.join("init.remote.yaml"), &text).unwrap();
    fs::write(
        data.join("sync-mock.json"),
        json!({"revision": 8, "text": &text}).to_string(),
    )
    .unwrap();
    prepare(&desk, &init, &data).unwrap();
    prepare(&desk, &init, &data).unwrap();
    assert_eq!(
        fs::read(desk.join("init.yaml.pre-app")).unwrap(),
        text.as_bytes()
    );
    let parsed: Value = yaml_serde::from_slice(&fs::read(&init).unwrap()).unwrap();
    assert_eq!(parsed["apps"]["disabled"], json!(["third.notes"]));
    assert_eq!(
        fs::read(desk.join("profiles/work.yaml")).unwrap(),
        fs::read(&init).unwrap()
    );
    assert!(desk.join("apps.lock").is_file());
    assert_eq!(fs::read(data.join("apps.json")).unwrap(), enabled);
    let read = |path: &str| -> Value {
        serde_json::from_slice(&fs::read(data.join(path)).unwrap()).unwrap()
    };
    let copy = read("sync-mock.json");
    assert_eq!(copy["revision"], 8);
    assert_eq!(copy["text"], fs::read_to_string(&init).unwrap());
    assert_eq!(
        fs::read(desk.join("init.remote.yaml")).unwrap(),
        fs::read(&init).unwrap()
    );
    let other = desk.join("other.yaml");
    fs::write(&other, &text).unwrap();
    prepare(&desk, &other, &data).unwrap();
    assert_eq!(fs::read(&other).unwrap(), fs::read(&init).unwrap());
    let new = read("store.json");
    assert_eq!(new["third.notes"]["note"], note);
    let closed = &new["desk"]["shell.closed-windows"]["closed"][0];
    assert_eq!(closed["app"], "third.notes");
    assert_eq!(closed["apps"], json!(["third.notes"]));
    assert_eq!(closed["views"], json!(["app:third.notes"]));
    assert_eq!(closed["placement"]["tabs"][0]["view"], "app:third.notes");
    assert_eq!(new["desk"]["session"]["files"][0]["app"], "third.notes");
    assert_eq!(new["desk"]["apps.quarantined"][0]["id"], "third.bad");
    let action = &new["desk"]["session"]["notices"][0]["actions"][0];
    assert_eq!(action["command"], "desk.apps.turn-on-again");
    assert_eq!(action["args"]["app"], "third.bad");
    let mut expected = grants;
    expected["grants"][0]["grant"]["permission"]["permission"] = "app:manage".into();
    assert_eq!(read("grants.json"), expected);
    assert_eq!(
        read("apps/third.notes/app.json")["permissions"],
        json!([{"permission":"app:manage"}])
    );
    assert!(market.join(manifest).is_file());
    for _ in 0..2 {
        let core = desk_core::Core::new(support::roots(root.path()))
            .with_init_file(init.clone())
            .with_app_store(data.join("apps.json"))
            .with_store_file(data.join("store.json"))
            .with_grant_file(data.join("grants.json"))
            .with_market_dir(data.join("apps"));
        core.install_market_apps();
        let app = core
            .apps()
            .into_iter()
            .find(|app| app.id == "third.notes")
            .unwrap();
        assert_eq!(app.status, desk_bridge::AppStatus::Ready);
        assert!(!app.enabled);
        assert_eq!(app.held_off, Some(desk_bridge::AppHold::Init));
        support::grant(&core, "desk", support::manage());
        let held = support::call(
            &core,
            "desk",
            "perm.list",
            json!({"caller":"third.notes","scope":support::manage()}),
        )
        .unwrap();
        let actual = held["grants"]
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["grant"]["grantId"] == "g2")
            .unwrap();
        assert_eq!(actual["grant"]["permission"], support::app_manage());
        assert_eq!(actual["grant"]["duration"], "always");
    }
}

#[test]
fn conflicts_preserve_both_inputs_and_an_interrupted_conversion_can_resume() {
    let root = tempfile::tempdir().unwrap();
    let init = root.path().join("init.yaml");
    let names = earlier();
    let many = names["many"].as_str().unwrap();
    let mixed = format!("{many}: {{ disabled: [a] }}\napps: {{ disabled: [b] }}\n");
    fs::write(&init, &mixed).unwrap();
    let data = root.path().join("data");
    assert!(prepare(root.path(), &init, &data).is_err());
    assert_eq!(fs::read_to_string(&init).unwrap(), mixed);
    let old = format!("{many}: {{ disabled: [a] }}\n");
    fs::write(&init, &old).unwrap();
    fs::hard_link(&init, root.path().join("init.yaml.pre-app")).unwrap();
    prepare(root.path(), &init, &data).unwrap();
    assert_eq!(
        fs::read_to_string(root.path().join("init.yaml.pre-app")).unwrap(),
        old
    );
}

#[test]
fn archive_upgrades_only_the_commands_own_arguments_and_scoped_paths() {
    let names = earlier();
    let one = names["one"].as_str().unwrap();
    let prefix = names["commandPrefix"].as_str().unwrap();
    let keys = json!({"bindings":[
        {"key":"Mod+1","command":format!("{prefix}open"),"args":{(one):"a.notes"}},
        {"key":"Mod+2","command":"third.notes.run","args":{(one):"literal"}}]});
    let setup = json!({"agents":{"reader":{"allow":[
        {"permission":"fs:read","paths":[format!("{}/notes", names["root"].as_str().unwrap()),"~/notes/**"]},
        {"permission":"cmd:invoke","ids":[format!("{prefix}open")]}]}}});
    let mut tree = BTreeMap::from([
        ("keys.yaml".into(), serde_json::to_vec(&keys).unwrap()),
        ("init.yaml".into(), serde_json::to_vec(&setup).unwrap()),
        (
            "data/grants.json".into(),
            b"omitted from this import".to_vec(),
        ),
    ]);
    archive(&mut tree, false).unwrap();
    let keys: Value = yaml_serde::from_slice(&tree["keys.yaml"]).unwrap();
    assert_eq!(keys["bindings"][0]["command"], "desk.apps.open");
    assert_eq!(keys["bindings"][0]["args"]["app"], "a.notes");
    assert_eq!(keys["bindings"][1]["args"][one], "literal");
    let init: Value = yaml_serde::from_slice(&tree["init.yaml"]).unwrap();
    let allow = &init["agents"]["reader"]["allow"];
    assert_eq!(allow[0]["paths"], json!(["${app}/notes", "~/notes/**"]));
    assert_eq!(allow[1]["ids"], json!(["desk.apps.open"]));
    let before = tree.clone();
    archive(&mut tree, false).unwrap();
    assert_eq!(tree, before);
}

#[test]
fn offline_reads_use_the_previous_lock_only_until_the_upgrade_finishes() {
    let root = tempfile::tempdir().unwrap();
    let data = root.path().join("data");
    let lock = root.path().join("apps.lock");
    let names = earlier();
    let many = names["many"].as_str().unwrap();
    fs::write(
        root.path().join(names["lock"].as_str().unwrap()),
        format!("version: 0\n{many}: []"),
    )
    .unwrap();
    let mut tree = BTreeMap::new();
    complete_export(&mut tree, root.path(), &data, false).unwrap();
    let text = read_lock(&lock, Some(&data)).unwrap();
    assert_eq!(tree["apps.lock"], text.as_bytes());
    assert!(text.contains("apps:"));
    prepare(root.path(), &root.path().join("init.yaml"), &data).unwrap();
    fs::remove_file(&lock).unwrap();
    assert!(read_lock(&lock, Some(&data)).is_err());
    tree.clear();
    complete_export(&mut tree, root.path(), &data, true).unwrap();
    assert!(tree.is_empty());
}

#[test]
fn offline_tools_preserve_conflicting_files_before_the_first_completed_start() {
    let root = tempfile::tempdir().unwrap();
    let data = root.path().join("data");
    fs::create_dir(&data).unwrap();
    let names = earlier();
    let before = root.path().join(names["lock"].as_str().unwrap());
    let current = root.path().join("apps.lock");
    let original = format!("version: 0\n{}: []\n", names["many"].as_str().unwrap());
    fs::write(&before, &original).unwrap();
    let converted = read_lock(&current, Some(&data)).unwrap();
    fs::write(&current, &converted).unwrap();
    assert_eq!(read_lock(&current, Some(&data)).unwrap(), converted);
    let other = b"version: 0\napps: [{id: third.notes}]\n".to_vec();
    fs::write(&current, &other).unwrap();
    let mut tree = BTreeMap::from([("apps.lock".into(), other.clone())]);
    assert!(read_lock(&current, Some(&data)).is_err());
    assert!(complete_export(&mut tree, root.path(), &data, true).is_err());
    assert_eq!(fs::read(before).unwrap(), original.as_bytes());
    assert_eq!(fs::read(current).unwrap(), other);
    assert_eq!(tree["apps.lock"], other);
}

#[cfg(unix)]
#[test]
fn a_linked_user_config_keeps_its_target_and_backup() {
    let root = tempfile::tempdir().unwrap();
    let names = earlier();
    let target = root.path().join("dotfiles.yaml");
    let text = format!("{}: {{ disabled: [x] }}", names["many"].as_str().unwrap());
    fs::write(&target, &text).unwrap();
    let init = root.path().join("init.yaml");
    std::os::unix::fs::symlink(&target, &init).unwrap();
    prepare(root.path(), &init, &root.path().join("data")).unwrap();
    assert!(init.is_symlink());
    assert!(fs::read_to_string(target).unwrap().contains("apps:"));
    assert_eq!(
        fs::read_to_string(root.path().join("dotfiles.yaml.pre-app")).unwrap(),
        text
    );
}

#[test]
fn an_ambiguous_archive_preserves_every_input() {
    let names = earlier();
    let mut tree = BTreeMap::from([
        (
            names["lock"].as_str().unwrap().to_owned(),
            b"first lock".to_vec(),
        ),
        ("apps.lock".to_string(), b"second lock".to_vec()),
    ]);
    let before = tree.clone();
    assert!(archive(&mut tree, true).is_err());
    assert_eq!(tree, before);
}
