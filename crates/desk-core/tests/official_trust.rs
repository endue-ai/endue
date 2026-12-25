//! An official app is the desk's own (#1832, ADR 0862): admitted from the release list of the version
//! the desk runs (ADR 0861), it is trusted as the installer's apps are, and only while it is the app
//! that passed the check in this run. Bundles are made from this repository's Database, Docker and
//! Terminal folders; the list is signed with a key made for the run; the network is a map the test
//! gives.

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
use std::path::Path;

use desk_bridge::ErrorCode;
use official::*;
use official_desk::*;
use official_start::*;
use official_trust::*;
use serde_json::{Value, json};
use support::{app_manage, call, home};

#[test]
fn an_official_database_reuses_the_review_of_its_exact_operation() {
    let (home, net, key) = (home("trust-database"), Net::default(), UpdaterKey::new());
    let core = desk_with(&home, &net, &key, VERSION, &["database"]);
    assert!(core.passed_official_check(DATABASE));
    assert!(review_reused(&core), "installed from the list");
    let core = restart(&home, &net, &key);
    assert!(core.passed_official_check(DATABASE));
    assert!(review_reused(&core), "loaded at start");
}

#[test]
fn an_official_docker_shell_runs_in_the_terminal_without_a_second_ask() {
    let (home, net, key) = (home("trust-docker"), Net::default(), UpdaterKey::new());
    let core = desk_running(&home, &net, &key, VERSION);
    installer_app(&core, "terminal", RUN);
    let (id, entry, asks) = repo_entry(&net, "docker", None);
    publish_at(&net, &key, VERSION, json!({ id.clone(): entry }));
    install(&core, &id, asks, None).unwrap();
    assert!(docker_shell_runs(&core));
}

#[test]
fn app_list_says_built_in_for_an_official_app_and_not_for_an_app_from_elsewhere() {
    let (home, net, key) = (home("trust-list"), Net::default(), UpdaterKey::new());
    let core = desk_with(&home, &net, &key, VERSION, &["database"]);
    publish_acme(&net, vec![]);
    install(&core, "acme.board", json!([]), Some(ACME)).unwrap();
    assert_eq!(listed_as(&core, DATABASE).map(|a| a.0), Some(true));
    assert_eq!(listed_as(&core, "acme.board").map(|a| a.0), Some(false));
}

#[test]
fn trust_gives_no_permission() {
    let (home, net, key) = (home("trust-permissions"), Net::default(), UpdaterKey::new());
    let core = desk_with(&home, &net, &key, VERSION, &["database"]);
    assert_eq!(listed_as(&core, DATABASE).map(|a| a.0), Some(true));
    let (_, _, asks) = repo_entry(&net, "database", None);
    let same = |core: &desk_core::Core| {
        let mut held: Vec<String> = granted(core, DATABASE)
            .iter()
            .map(Value::to_string)
            .collect();
        let mut named: Vec<String> = closed(&asks).iter().map(Value::to_string).collect();
        held.sort();
        named.sort();
        assert!(!held.is_empty());
        assert_eq!(held, named);
    };
    same(&core);
    // A scope the list does not name is refused by the core's check.
    let params = json!({ "scope": app_manage() });
    let refused = call(&core, DATABASE, "app.list", params.clone()).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    let core = restart(&home, &net, &key);
    same(&core);
    let refused = call(&core, DATABASE, "app.list", params).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
}

#[test]
fn an_app_the_check_left_out_is_not_trusted() {
    let (home, net, key) = (home("trust-left-out"), Net::default(), UpdaterKey::new());
    // Installed by the desk at 0.1.0 from its list.
    let old = desk_running(&home, &net, &key, "0.1.0");
    let (id, older, asks) = repo_entry(&net, "database", Some(("notes/0.1.0.txt", "older")));
    publish_at(&net, &key, "0.1.0", json!({ id.clone(): older }));
    install(&old, &id, asks.clone(), None).unwrap();
    drop(old);
    // The desk at 0.2.0, whose kept list names another digest.
    let (_, current, _) = repo_entry(&net, "database", None);
    keep_list(&home, &key, "0.2.0", json!({ id.clone(): current.clone() }));
    publish_at(&net, &key, "0.2.0", json!({ id.clone(): current }));
    let core = restart_at(&home, &net, &key, "0.2.0");
    assert!(listed_as(&core, DATABASE).is_none(), "not registered");
    assert!(!core.passed_official_check(DATABASE));
    assert!(!review_reused(&core));
    // Installed through the 0.2.0 list, it is the desk's own.
    install(&core, &id, asks, None).unwrap();
    assert!(review_reused(&core));
}

#[test]
fn an_older_bundle_copied_over_the_current_one_is_not_trusted() {
    let (home, net, key) = (home("trust-copied"), Net::default(), UpdaterKey::new());
    let core = desk_with(&home, &net, &key, "0.2.0", &["database"]);
    assert!(review_reused(&core));
    drop(core);
    // The 0.1.0 bundle as a desk at 0.1.0 landed it.
    let older = support::home("trust-copied-older");
    let old = desk_running(&older, &net, &key, "0.1.0");
    let (id, entry, asks) = repo_entry(&net, "database", Some(("notes/0.1.0.txt", "older")));
    publish_at(&net, &key, "0.1.0", json!({ id.clone(): entry }));
    install(&old, &id, asks, None).unwrap();
    drop(old);
    copy_over(&older, &home, DATABASE);
    let core = restart_at(&home, &net, &key, "0.2.0");
    assert!(listed_as(&core, DATABASE).is_none(), "left out");
    assert!(!core.passed_official_check(DATABASE));
    assert!(!review_reused(&core));
}

#[test]
fn a_removed_official_app_leaves_no_trust_behind() {
    let (home, net, key) = (home("trust-removed"), Net::default(), UpdaterKey::new());
    let core = desk_with(&home, &net, &key, VERSION, &["database"]);
    assert_eq!(listed_as(&core, DATABASE).map(|a| a.0), Some(true));
    assert!(review_reused(&core));
    remove(&core, DATABASE).unwrap();
    assert!(listed_as(&core, DATABASE).is_none());
    assert!(!core.passed_official_check(DATABASE));
    let other = elsewhere(&home, DATABASE);
    core.install_app(&other, false);
    assert_eq!(listed_as(&core, DATABASE).map(|a| a.0), Some(false));
    assert!(!core.passed_official_check(DATABASE));
    assert!(!review_reused(&core));
    // Served as any app's: a file no official bundle has.
    assert_eq!(
        core.app_file(DATABASE, "note.txt").unwrap(),
        b"from elsewhere"
    );
}

#[test]
fn a_folder_from_elsewhere_never_takes_an_official_apps_place() {
    let (home, net, key) = (home("trust-elsewhere"), Net::default(), UpdaterKey::new());
    let core = desk_with(&home, &net, &key, VERSION, &["database"]);
    let official = listed_as(&core, DATABASE).unwrap();
    let other = elsewhere(&home, DATABASE);
    core.install_app(&other, false);
    assert_eq!(listed_as(&core, DATABASE), Some(official));
    assert_eq!(installed(&core, DATABASE).as_deref(), Some("0.2.0"));
    assert!(core.passed_official_check(DATABASE));
    assert!(core.app_file(DATABASE, "note.txt").is_err());
    assert!(review_reused(&core));
}

#[test]
fn the_installers_app_wins_over_an_official_folder_of_the_same_id() {
    let (home, net, key) = (home("trust-installer"), Net::default(), UpdaterKey::new());
    drop(desk_with(&home, &net, &key, VERSION, &["database"]));
    let repo = repo_dir("database");
    let folder = std::path::absolute(&repo).unwrap();
    let folder = folder.to_string_lossy().replace('\\', "/");
    // A file of the repository's folder that no bundle carries.
    let test_file = "tests/activity-model.test.ts";
    let expected = fs::read(repo.join(test_file)).unwrap();
    // The start installs the installer's apps before the market folder's.
    let core = desk_running(&home, &net, &key, VERSION);
    core.install_app(&repo, true);
    core.install_market_apps();
    assert_eq!(listed_as(&core, DATABASE), Some((true, folder.clone())));
    assert!(!core.passed_official_check(DATABASE));
    assert_eq!(core.app_file(DATABASE, test_file).unwrap(), expected);
    assert!(review_reused(&core));
    // Installed over an official app the check registered, the installer's takes the id, and the
    // official app's served-file check does not hold its files.
    let core = restart(&home, &net, &key);
    assert!(core.passed_official_check(DATABASE));
    core.install_app(&repo, true);
    assert_eq!(listed_as(&core, DATABASE), Some((true, folder)));
    assert!(!core.passed_official_check(DATABASE));
    assert_eq!(core.app_file(DATABASE, test_file).unwrap(), expected);
    assert!(review_reused(&core));
}

#[test]
fn an_official_app_is_updated_through_the_official_list() {
    let (home, net, key) = (home("trust-update"), Net::default(), UpdaterKey::new());
    let core = desk_with(&home, &net, &key, VERSION, &["database"]);
    fs::remove_dir_all(kept_dir(&home)).unwrap();
    let (id, entry, asks) = repo_entry(&net, "database", Some(("notes/fix.txt", "a fix")));
    publish_at(&net, &key, VERSION, json!({ id.clone(): entry.clone() }));
    install(&core, &id, asks, None).unwrap();
    assert_eq!(record(&home, DATABASE).unwrap()["sha256"], entry["sha256"]);
    let note = market_dir(&home).join(DATABASE).join("notes/fix.txt");
    assert!(Path::new(&note).is_file());
    assert_eq!(listed_as(&core, DATABASE).map(|a| a.0), Some(true));
    assert!(core.passed_official_check(DATABASE));
    assert_eq!(core.app_file(DATABASE, "notes/fix.txt").unwrap(), b"a fix");
    assert!(review_reused(&core));
}

#[test]
fn a_turned_off_official_app_is_not_trusted() {
    let (home, net, key) = (home("trust-off"), Net::default(), UpdaterKey::new());
    let core = desk_running(&home, &net, &key, VERSION);
    installer_app(&core, "terminal", RUN);
    let (id, entry, asks) = repo_entry(&net, "docker", None);
    publish_at(&net, &key, VERSION, json!({ id.clone(): entry }));
    install(&core, &id, asks, None).unwrap();
    assert!(docker_shell_runs(&core), "on");
    set_enabled(&core, DOCKER, false);
    assert!(!docker_shell_runs(&core), "off");
    set_enabled(&core, DOCKER, true);
    assert!(docker_shell_runs(&core), "on again");
}
