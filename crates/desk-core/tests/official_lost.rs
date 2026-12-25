//! The core names the desk's own apps the previous run held and this start lacks (#1847, ADR 0869):
//! read from the previous run's apps.lock before the start rewrites it, the installer's (`builtin`)
//! and the official installs' (`url:`) lines of ids under `endue.` or `desk.`, less what this start
//! holds, what the official check left out or keeps waiting and what the person turned off, answered
//! on `app.list` as `lost`. Apps are this repository's; keys are made for the run; the network is a
//! map the test gives and counts.

#[path = "common/carry_in.rs"]
mod carry_in;
#[path = "common/official.rs"]
mod official;
#[path = "common/official_desk.rs"]
mod official_desk;
#[path = "common/official_measure.rs"]
mod official_measure;
#[path = "common/official_start.rs"]
mod official_start;
#[path = "common/official_trust.rs"]
mod official_trust;
mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use carry_in::*;
use desk_core::Core;
use official::*;
use official_desk::*;
use official_start::problems_naming;
use official_trust::{closed, publish_at, repo_dir, set_enabled};
use serde_json::{Value, json};
use support::{SayYes, app_manage, call, home, query};

const NOTES: &str = "endue.notes";

/// The desk after the update over `home`, with the official source of `key` when given, started as
/// the boot starts it: the installer's `installer`, the carry, the market folder, under one hold.
fn started(home: &Path, net: &Net, key: Option<&UpdaterKey>, installer: &[&str]) -> Arc<Core> {
    let core = Arc::new(desk_files(home, net, key, AFTER, None));
    let installer: Vec<String> = installer.iter().map(|f| (*f).to_owned()).collect();
    let handle = core.install_at_start(move |core| {
        let folders: Vec<&str> = installer.iter().map(String::as_str).collect();
        start(core, &folders);
    });
    handle.join().unwrap();
    core
}

/// app.list as the runtime reads it.
fn app_list(core: &Core) -> Value {
    call(core, RUNTIME, "app.list", json!({ "scope": app_manage() })).unwrap()
}

/// app.list's `lost`, empty when absent.
fn lost(core: &Core) -> Vec<String> {
    let listed = app_list(core);
    let Some(lost) = listed.get("lost") else {
        return Vec::new();
    };
    let ids = lost.as_array().unwrap().iter();
    ids.map(|id| id.as_str().unwrap().to_owned()).collect()
}

fn no_lost(core: &Core, tag: &str) {
    let listed = app_list(core);
    assert!(listed.get("lost").is_none(), "{tag}: {listed}");
}

/// The first case's homes: before, the installer holds Database, Astronomy and Notes.
fn three_held(tag: &str) -> (PathBuf, Net, UpdaterKey) {
    let (home, net, key) = (home(tag), Net::default(), UpdaterKey::new());
    before(
        &home,
        &net,
        &key,
        &["database", "astronomy", "notes"],
        &[],
        None,
    );
    net.forget_requests();
    (home, net, key)
}

#[test]
fn names_the_official_apps_the_last_run_held_and_this_one_lacks() {
    let (home, net, key) = three_held("lost-named");
    let core = started(&home, &net, Some(&key), &["notes"]);
    assert_eq!(lost(&core), [ASTRONOMY, DATABASE]);
    assert!(core.apps().iter().any(|app| app.id == NOTES));
}

#[test]
fn names_nothing_on_a_fresh_desk() {
    let (home, net, key) = (home("lost-fresh"), Net::default(), UpdaterKey::new());
    let core = started(&home, &net, Some(&key), &["notes"]);
    no_lost(&core, "no apps.lock");
    assert!(lock_text(&home).contains(NOTES), "{}", lock_text(&home));

    let line =
        "  - { id: endue.database, version: 0.1.0, source: builtin, sha256: 00, enabled: true }";
    let cases = [
        ("newer", format!("version: 1\napps:\n{line}\n")),
        ("not yaml", format!("{line}\n: [ {{ not yaml\n")),
    ];
    for (tag, text) in cases {
        let (home, net) = (support::home("lost-fresh-lock"), Net::default());
        fs::create_dir_all(home.join(".desk")).unwrap();
        fs::write(home.join(".desk/apps.lock"), text).unwrap();
        let core = started(&home, &net, Some(&key), &["notes"]);
        no_lost(&core, tag);
        let written = lock_text(&home);
        assert!(written.contains("version: 0"), "{tag}: {written}");
        assert!(written.contains(NOTES), "{tag}: {written}");
        assert!(!written.contains(DATABASE), "{tag}: {written}");
    }
}

#[test]
fn names_nothing_without_an_official_source() {
    let (home, net, _) = three_held("lost-sourceless");
    let core = started(&home, &net, None, &["notes"]);
    no_lost(&core, "no official source");
}

#[test]
fn names_only_the_installers_and_the_official_apps() {
    let (home, net, key) = (home("lost-sources"), Net::default(), UpdaterKey::new());
    let desk = before(&home, &net, &key, &["database"], &[], None);
    desk.install_app(&repo_dir("astronomy"), false);
    drop(desk);
    let core = started(&home, &net, Some(&key), &[]);
    assert_eq!(lost(&core), [DATABASE]);
}

#[test]
fn an_official_app_whose_folder_is_gone_is_named() {
    let (home, net, key) = (home("lost-folder"), Net::default(), UpdaterKey::new());
    before(&home, &net, &key, &[], &["astronomy"], None);
    assert!(
        lock_text(&home).contains("source: \"url:"),
        "{}",
        lock_text(&home)
    );
    fs::remove_dir_all(market_dir(&home).join(ASTRONOMY)).unwrap();
    let core = started(&home, &net, Some(&key), &[]);
    assert_eq!(lost(&core), [ASTRONOMY]);
}

#[test]
fn an_official_app_the_check_keeps_waiting_is_not_named() {
    let (home, net, key) = (home("lost-waiting"), Net::default(), UpdaterKey::new());
    before(&home, &net, &key, &[], &["astronomy"], None);
    net.set_down(true);
    let core = started(&home, &net, Some(&key), &[]);
    no_lost(&core, "waiting");
    let problems = problems_naming(&list(&core), ASTRONOMY);
    assert_eq!(problems.len(), 1, "{problems:?}");
}

#[test]
fn an_app_the_update_carried_is_not_named_and_one_it_refused_is() {
    let (home, net, key, ..) = both_carried("lost-carried");
    let core = started(&home, &net, Some(&key), &[]);
    no_lost(&core, "both carried");

    let (home, net, key) = (
        support::home("lost-refused"),
        Net::default(),
        UpdaterKey::new(),
    );
    let held = before(&home, &net, &key, &["database", "astronomy"], &[], None).held_own_apps();
    let (database, astronomy) = (
        built(&net, "database", None),
        built(&net, "astronomy", None),
    );
    // Database held one permission less than the list now asks.
    let mut fewer = database.asks.as_array().unwrap().clone();
    fewer.pop();
    let held = holding(&held, DATABASE, fewer);
    let list = list_of(AFTER, &[&database, &astronomy]);
    let bundles = [carried(&database), carried(&astronomy)];
    carry(&home, &key, AFTER, &list, &held, &bundles);
    net.forget_requests();
    let core = started(&home, &net, Some(&key), &[]);
    loaded(&core, &home, ASTRONOMY);
    assert_eq!(lost(&core), [DATABASE]);
}

#[test]
fn an_app_the_person_turned_off_is_not_named() {
    let (home, net, key) = (home("lost-off"), Net::default(), UpdaterKey::new());
    let desk = before(&home, &net, &key, &["database", "astronomy"], &[], None);
    set_enabled(&desk, DATABASE, false);
    drop(desk);
    let line = lock_text(&home);
    let line = line.lines().find(|l| l.contains(ASTRONOMY)).unwrap();
    assert!(line.contains("enabled: false"), "{line}");
    let core = started(&home, &net, Some(&key), &[]);
    assert_eq!(lost(&core), [ASTRONOMY]);
}

#[test]
fn an_app_removed_is_not_named() {
    let (home, net, key) = (home("lost-removed"), Net::default(), UpdaterKey::new());
    let desk = before(&home, &net, &key, &["database"], &["astronomy"], None);
    remove(&desk, ASTRONOMY).unwrap();
    drop(desk);
    let core = started(&home, &net, Some(&key), &[]);
    assert_eq!(lost(&core), [DATABASE]);
}

#[test]
fn reads_the_lock_before_the_start_rewrites_it_and_keeps_the_lost_lines_beside_it() {
    let (home, net, key) = three_held("lost-rewritten");
    let core = started(&home, &net, Some(&key), &["notes"]);
    let written = lock_text(&home);
    assert!(written.contains(NOTES), "{written}");
    assert!(!written.contains(DATABASE), "{written}");
    assert!(!written.contains(ASTRONOMY), "{written}");
    assert_eq!(lost(&core), [ASTRONOMY, DATABASE]);
    // The lock names what it holds; the lost apps' lines wait beside it (ADR 0963).
    let third = started(&home, &net, Some(&key), &["notes"]);
    assert_eq!(lost(&third), [ASTRONOMY, DATABASE], "the third start");
    assert!(!lock_text(&home).contains(DATABASE), "{}", lock_text(&home));
}

#[test]
fn an_app_installed_again_leaves_the_list() {
    let (home, net, key) = three_held("lost-again");
    let core = started(&home, &net, Some(&key), &["notes"]);
    let database = built(&net, "database", None);
    publish_at(&net, &key, AFTER, json!({ DATABASE: database.entry }));
    install(&core, DATABASE, database.asks.clone(), None).unwrap();
    assert_eq!(lost(&core), [ASTRONOMY]);
    remove(&core, DATABASE).unwrap();
    assert_eq!(lost(&core), [ASTRONOMY]);
    // The person removed Database: the next start names only Astronomy, still lost.
    drop(core);
    let next = started(&home, &net, Some(&key), &["notes"]);
    assert_eq!(lost(&next), [ASTRONOMY]);
}

#[test]
fn what_comes_back_with_an_app() {
    let (home, net, key) = (home("lost-back"), Net::default(), UpdaterKey::new());
    let held = ["database", "astronomy"];
    let desk = before(&home, &net, &key, &held, &[], asking(SayYes));
    set_enabled(&desk, ASTRONOMY, true);
    let setting = json!({ "key": "lost.note", "value": "kept" });
    call(&desk, DATABASE, "settings.set", setting).unwrap();
    let stored = json!({ "key": "lost.store", "value": "stored" });
    call(&desk, DATABASE, "store.set", stored).unwrap();
    let documents = json!({ "permission": "fs:read", "paths": ["~/Documents/**"] });
    let asked =
        json!({ "permission": documents, "reason": "To open a dump", "duration": "always" });
    let answer = call(&desk, DATABASE, "perm.request", asked).unwrap();
    assert_eq!(answer["grant"]["duration"], "always", "{answer}");
    let grant_id = answer["grant"]["grantId"].clone();
    drop(desk);

    let core = started(&home, &net, Some(&key), &[]);
    assert_eq!(lost(&core), [ASTRONOMY, DATABASE]);
    let (database, astronomy) = (
        built(&net, "database", None),
        built(&net, "astronomy", None),
    );
    let apps = json!({ DATABASE: database.entry, ASTRONOMY: astronomy.entry });
    publish_at(&net, &key, AFTER, apps);
    install(&core, DATABASE, database.asks.clone(), None).unwrap();
    install(&core, ASTRONOMY, astronomy.asks.clone(), None).unwrap();
    assert!(lost(&core).is_empty());

    let read = call(
        &core,
        DATABASE,
        "settings.get",
        json!({ "key": "lost.note" }),
    )
    .unwrap();
    assert_eq!(read["value"], "kept");
    let read = call(&core, DATABASE, "store.get", json!({ "key": "lost.store" })).unwrap();
    assert_eq!(read["value"], "stored");
    assert_eq!(enabled(&core, ASTRONOMY), Some(true));
    let grants = query(&core, DATABASE);
    assert!(
        !grants.iter().any(|g| g["grantId"] == grant_id),
        "{grants:?}"
    );
    let mut have: Vec<String> = granted(&core, DATABASE)
        .iter()
        .map(Value::to_string)
        .collect();
    // What installing grants of the list's permissions; a `*` or `/**` one is only asked.
    let mut asks: Vec<String> = closed(&database.asks)
        .iter()
        .map(Value::to_string)
        .collect();
    have.sort();
    asks.sort();
    assert_eq!(have, asks);
}

#[test]
fn the_start_reads_nothing_from_the_network() {
    let (home, net, key) = three_held("lost-offline");
    let files: Vec<String> = snapshot(&home).into_keys().collect();
    let core = started(&home, &net, Some(&key), &["notes"]);
    assert_eq!(lost(&core), [ASTRONOMY, DATABASE]);
    assert!(net.requests().is_empty(), "{:?}", net.requests());
    // One file the earlier desk did not have: the missing apps' lines beside the lock (ADR 0963).
    let now: Vec<String> = snapshot(&home).into_keys().collect();
    let new: Vec<&String> = now.iter().filter(|f| !files.contains(f)).collect();
    assert_eq!(new, [".desk/apps.missing.json"], "{now:?}");
    assert!(files.iter().all(|f| now.contains(f)), "{now:?}");
}

#[test]
fn a_hostile_lock_names_only_ids_an_app_can_have_at_most_256() {
    let (home, net, key) = (home("lost-hostile"), Net::default(), UpdaterKey::new());
    let line = |id: &str, source: &str| {
        let id = Value::String(id.to_owned());
        format!("  - {{ id: {id}, version: 1.0.0, source: {source}, sha256: 00, enabled: true }}\n")
    };
    let mut text = String::from("version: 0\napps:\n");
    for n in 0..300 {
        text.push_str(&line(&format!("endue.lost-{n:03}"), "builtin"));
    }
    text.push_str(&line("endue.lost-000", "builtin"));
    let odd = [
        "endue.Lost",
        "endue..x",
        "endue.x/../y",
        "endue.\u{e9}",
        "example.x",
        "endue",
    ];
    for id in odd
        .iter()
        .chain(&["endue.lost-z\n- x", &format!("endue.{}", "a".repeat(130))])
    {
        text.push_str(&line(id, "builtin"));
    }
    fs::create_dir_all(home.join(".desk")).unwrap();
    fs::write(home.join(".desk/apps.lock"), text).unwrap();
    let core = started(&home, &net, Some(&key), &[]);
    let named = lost(&core);
    let first: Vec<String> = (0..256).map(|n| format!("endue.lost-{n:03}")).collect();
    assert_eq!(named, first);
}
