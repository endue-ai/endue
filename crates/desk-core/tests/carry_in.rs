//! The first start after an update takes what the update carried (#1837, ADR 0864): the carried
//! `release.json` of the running version, checked again offline under the updater key, becomes the
//! kept list; each carried bundle the list names with its size and digest lands as an official
//! install lands one, without a review, when the list asks no more than `held.json` says the app
//! held; the official check that follows loads it. Bundles are made from this repository's Database
//! and Astronomy; keys are made for the run; the network is a map the test gives and counts.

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
use std::path::Path;

use carry_in::*;
use desk_update::verify::sha256_hex;
use official::*;
use official_desk::*;
use official_start::{bundles, state_of};
use official_trust::{listed_as, repo_dir, review_reused, set_enabled};
use serde_json::json;
use support::{NeverAsk, SayYes, call, home, query};

#[test]
fn the_first_start_after_an_update_installs_the_carried_apps_without_a_question() {
    let (home, net, key, ..) = both_carried("carry-first");
    let core = desk_files(&home, &net, Some(&key), AFTER, asking(NeverAsk));
    let events = core.events().subscribe_addressed();
    start(&core, &[]);
    loaded(&core, &home, DATABASE);
    loaded(&core, &home, ASTRONOMY);
    assert_eq!(enabled(&core, DATABASE), Some(true));
    assert_eq!(enabled(&core, ASTRONOMY), Some(true));
    let seen: Vec<String> = events
        .try_iter()
        .map(|d| serde_json::to_value(&d.event).unwrap()["event"].to_string())
        .collect();
    assert!(
        !seen.iter().any(|name| name.contains("approval")),
        "{seen:?}"
    );
    assert!(net.requests().is_empty(), "{:?}", net.requests());
    assert!(
        carried_left(&home, AFTER).is_empty(),
        "{:?}",
        carried_left(&home, AFTER)
    );
    // The kept list and bundles are the official check's, read again at the next start.
    let again = desk_files(&home, &net, Some(&key), AFTER, None);
    again.install_market_apps();
    loaded(&again, &home, DATABASE);
    assert_eq!(bundles(&home).len(), 2);
}

/// Settings › Apps says the release carried it (#1974, ADR 0930).
#[test]
fn app_list_says_the_release_carried_an_app() {
    let (home, net, key, ..) = both_carried("carry-origin");
    let core = desk_files(&home, &net, Some(&key), AFTER, asking(NeverAsk));
    start(&core, &[]);
    let scope = json!({ "scope": { "permission": "app:manage" } });
    let listed = call(&core, "desk", "app.list", scope).unwrap();
    let apps = listed["apps"].as_array().cloned().unwrap_or_default();
    let database = apps.iter().find(|a| a["id"] == DATABASE).unwrap();
    assert_eq!(database["origin"], "official", "{database}");
    assert_eq!(database["installed"]["why"], "release", "{database}");
    assert!(database["installed"]["at"].is_string(), "{database}");
}

#[test]
fn an_app_keeps_what_it_had() {
    let (home, net, key) = (home("carry-keeps"), Net::default(), UpdaterKey::new());
    let desk = before(
        &home,
        &net,
        &key,
        &["database", "astronomy"],
        &[],
        asking(SayYes),
    );
    set_enabled(&desk, ASTRONOMY, false);
    let setting = json!({ "key": "carry.note", "value": "kept" });
    call(&desk, DATABASE, "settings.set", setting).unwrap();
    let documents = json!({ "permission": "fs:read", "paths": ["~/Documents/**"] });
    let asked =
        json!({ "permission": documents, "reason": "To open a dump", "duration": "always" });
    let answer = call(&desk, DATABASE, "perm.request", asked).unwrap();
    assert_eq!(answer["grant"]["duration"], "always", "{answer}");
    let grant_id = answer["grant"]["grantId"].clone();
    let held = desk.held_own_apps();
    drop(desk);
    let (database, astronomy) = (
        built(&net, "database", None),
        built(&net, "astronomy", None),
    );
    let list = list_of(AFTER, &[&database, &astronomy]);
    carry(
        &home,
        &key,
        AFTER,
        &list,
        &held,
        &[carried(&database), carried(&astronomy)],
    );

    let core = after(&home, &net, &key, &[], asking(NeverAsk));
    loaded(&core, &home, DATABASE);
    assert!(core.passed_official_check(ASTRONOMY));
    assert_eq!(enabled(&core, ASTRONOMY), Some(false));
    let read = call(
        &core,
        DATABASE,
        "settings.get",
        json!({ "key": "carry.note" }),
    )
    .unwrap();
    assert_eq!(read["value"], "kept");
    let grants = query(&core, DATABASE);
    assert!(
        grants.iter().any(|g| g["grantId"] == grant_id),
        "{grants:?}"
    );
}

#[test]
fn an_official_app_whose_bundle_changed_is_updated_without_a_question() {
    let (home, net, key) = (home("carry-changed"), Net::default(), UpdaterKey::new());
    let held = before(&home, &net, &key, &[], &["astronomy"], None).held_own_apps();
    let earlier = record(&home, ASTRONOMY).unwrap()["sha256"].clone();
    let next = built(&net, "astronomy", Some(("notes/next.txt", "the next one")));
    assert_ne!(json!(sha256_hex(&next.bytes)), earlier);
    carry(
        &home,
        &key,
        AFTER,
        &list_of(AFTER, &[&next]),
        &held,
        &[carried(&next)],
    );
    net.forget_requests();

    let core = after(&home, &net, &key, &[], asking(NeverAsk));
    loaded(&core, &home, ASTRONOMY);
    assert_eq!(
        record(&home, ASTRONOMY).unwrap()["sha256"],
        sha256_hex(&next.bytes)
    );
    assert_eq!(record(&home, ASTRONOMY).unwrap()["official"], AFTER);
    let note = market_dir(&home).join(ASTRONOMY).join("notes/next.txt");
    assert_eq!(fs::read_to_string(note).unwrap(), "the next one");
    assert_eq!(bundles(&home), [bundle_name(ASTRONOMY, &next.bytes)]);
    assert!(net.requests().is_empty(), "{:?}", net.requests());
    assert!(carried_left(&home, AFTER).is_empty());
}

#[test]
fn an_official_app_whose_bundle_is_unchanged_needs_no_bundle() {
    let (home, net, key) = (home("carry-unchanged"), Net::default(), UpdaterKey::new());
    let held = before(&home, &net, &key, &[], &["astronomy"], None).held_own_apps();
    let same = built(&net, "astronomy", None);
    assert_eq!(
        held[0].sha256.as_deref(),
        Some(sha256_hex(&same.bytes).as_str())
    );
    carry(&home, &key, AFTER, &list_of(AFTER, &[&same]), &held, &[]);
    net.forget_requests();

    let core = after(&home, &net, &key, &[], None);
    loaded(&core, &home, ASTRONOMY);
    assert_eq!(record(&home, ASTRONOMY).unwrap()["official"], BEFORE);
    assert!(net.requests().is_empty(), "{:?}", net.requests());
    assert!(carried_left(&home, AFTER).is_empty());
}

#[test]
fn an_app_whose_list_asks_for_more_is_not_carried_silently() {
    let (home, net, key) = (home("carry-wider"), Net::default(), UpdaterKey::new());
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
    carry(
        &home,
        &key,
        AFTER,
        &list,
        &held,
        &[carried(&database), carried(&astronomy)],
    );
    net.forget_requests();

    let core = after(&home, &net, &key, &[], asking(NeverAsk));
    not_installed(&core, DATABASE);
    assert!(granted(&core, DATABASE).is_empty());
    assert!(!market_dir(&home).join(DATABASE).exists());
    loaded(&core, &home, ASTRONOMY);
    // market.list offers Database with what it asks, from the kept list, offline.
    net.set_down(true);
    let listed = official_desk::list(&core);
    let entries = listed["entries"].as_array().unwrap();
    let offered = entries
        .iter()
        .find(|e| e["entry"]["id"] == DATABASE)
        .unwrap();
    assert_eq!(offered["entry"]["permissions"], database.asks);
    assert_ne!(state_of(&listed, DATABASE).as_deref(), Some("installed"));
    assert!(carried_left(&home, AFTER).is_empty());
}

#[test]
fn a_list_for_another_version_lands_nothing() {
    let (home, net, key) = (home("carry-version"), Net::default(), UpdaterKey::new());
    let held = before(&home, &net, &key, &["database", "astronomy"], &[], None).held_own_apps();
    let (database, astronomy) = (
        built(&net, "database", None),
        built(&net, "astronomy", None),
    );
    let list = list_of("0.1.9", &[&database, &astronomy]);
    carry(
        &home,
        &key,
        AFTER,
        &list,
        &held,
        &[carried(&database), carried(&astronomy)],
    );
    net.forget_requests();

    let core = after(&home, &net, &key, &[], None);
    not_installed(&core, DATABASE);
    not_installed(&core, ASTRONOMY);
    assert!(landed(&home).is_empty(), "{:?}", landed(&home));
    assert!(!kept_dir_after(&home).exists());
    assert!(net.requests().is_empty(), "{:?}", net.requests());
    assert_eq!(carried_left(&home, AFTER).len(), 5);
}

#[test]
fn a_bad_signature_lands_nothing_and_an_edited_bundle_only_the_other_app() {
    let (home, net, key, ..) = both_carried("carry-signature");
    let folder = build_dir(&home, AFTER);
    let list = fs::read(folder.join("release.json")).unwrap();
    fs::write(
        folder.join("release.json.sig"),
        UpdaterKey::new().sign(&list),
    )
    .unwrap();
    let core = after(&home, &net, &key, &[], None);
    not_installed(&core, DATABASE);
    not_installed(&core, ASTRONOMY);
    assert!(landed(&home).is_empty(), "{:?}", landed(&home));
    assert!(!kept_dir_after(&home).exists());
    assert_eq!(carried_left(&home, AFTER).len(), 5);

    let (home, net, key, _, astronomy) = both_carried("carry-edited");
    let file = build_dir(&home, AFTER)
        .join("apps")
        .join(bundle_name(ASTRONOMY, &astronomy.bytes));
    let mut edited = astronomy.bytes.clone();
    let at = edited
        .iter()
        .rposition(|b| b.is_ascii_alphabetic())
        .unwrap();
    edited[at] = if edited[at] == b'a' { b'b' } else { b'a' };
    fs::write(&file, &edited).unwrap();
    let core = after(&home, &net, &key, &[], None);
    loaded(&core, &home, DATABASE);
    not_installed(&core, ASTRONOMY);
    assert!(!market_dir(&home).join(ASTRONOMY).exists());
    assert!(carried_left(&home, AFTER).is_empty());
}

#[test]
fn a_bundle_held_json_does_not_name_is_not_landed() {
    let (home, net, key) = (home("carry-unheld"), Net::default(), UpdaterKey::new());
    let held = before(&home, &net, &key, &["astronomy"], &[], None).held_own_apps();
    assert!(held.iter().all(|app| app.id != DATABASE));
    let (database, astronomy) = (
        built(&net, "database", None),
        built(&net, "astronomy", None),
    );
    let list = list_of(AFTER, &[&database, &astronomy]);
    let stray = (
        format!("endue.stray-{}.desk-app", "0".repeat(64)),
        b"{}".to_vec(),
    );
    let note = ("notes.txt".to_owned(), b"a note".to_vec());
    let bundles = [carried(&database), carried(&astronomy), stray, note];
    carry(&home, &key, AFTER, &list, &held, &bundles);

    let core = after(&home, &net, &key, &[], None);
    not_installed(&core, DATABASE);
    assert!(!market_dir(&home).join(DATABASE).exists());
    assert!(!market_dir(&home).join("endue.stray").exists());
    loaded(&core, &home, ASTRONOMY);
    assert!(carried_left(&home, AFTER).is_empty());
}

#[test]
fn a_held_json_that_does_not_read_lands_nothing_and_the_list_is_still_kept() {
    let (home, net, key) = (home("carry-no-held"), Net::default(), UpdaterKey::new());
    let desk = before(&home, &net, &key, &["database"], &["astronomy"], None);
    let (database, astronomy) = (
        built(&net, "database", None),
        built(&net, "astronomy", None),
    );
    let list = list_of(AFTER, &[&database, &astronomy]);
    let bundles = [carried(&database)];
    carry(&home, &key, AFTER, &list, &desk.held_own_apps(), &bundles);
    fs::write(build_dir(&home, AFTER).join("held.json"), "{").unwrap();
    net.forget_requests();

    let core = after(&home, &net, &key, &[], None);
    not_installed(&core, DATABASE);
    assert!(!market_dir(&home).join(DATABASE).exists());
    loaded(&core, &home, ASTRONOMY);
    assert!(net.requests().is_empty(), "{:?}", net.requests());
}

#[test]
fn the_installer_s_app_wins() {
    let (home, net, key, ..) = both_carried("carry-installer");
    let core = after(&home, &net, &key, &["database"], None);
    let (built_in, folder) = listed_as(&core, DATABASE).unwrap();
    assert!(built_in);
    assert!(
        Path::new(&folder).starts_with(repo_dir("database")),
        "{folder}"
    );
    assert!(!core.passed_official_check(DATABASE));
    assert!(!market_dir(&home).join(DATABASE).exists());
    loaded(&core, &home, ASTRONOMY);
    assert!(carried_left(&home, AFTER).is_empty());
}

#[test]
fn a_carried_database_reuses_its_review() {
    let (home, net, key, ..) = both_carried("carry-review");
    let core = after(&home, &net, &key, &[], None);
    loaded(&core, &home, DATABASE);
    assert!(review_reused(&core));
}

#[test]
fn a_start_without_carried_files_or_without_an_official_source_is_unchanged() {
    // No carried files: an official app installed at this version loads as before.
    let (home, net, key) = (home("carry-none"), Net::default(), UpdaterKey::new());
    let desk = desk_files(&home, &net, Some(&key), AFTER, None);
    let astronomy = built(&net, "astronomy", None);
    official_trust::publish_at(&net, &key, AFTER, json!({ ASTRONOMY: astronomy.entry }));
    install(&desk, ASTRONOMY, astronomy.asks.clone(), None).unwrap();
    let kept = record(&home, ASTRONOMY);
    net.forget_requests();
    let core = after(&home, &net, &key, &[], None);
    loaded(&core, &home, ASTRONOMY);
    assert_eq!(record(&home, ASTRONOMY), kept);
    assert!(net.requests().is_empty(), "{:?}", net.requests());
    assert!(!updates(&home).exists());

    // No official source: carried files land nothing and stay.
    let (home, net, ..) = both_carried("carry-sourceless");
    let core = desk_files(&home, &net, None, AFTER, None);
    start(&core, &[]);
    not_installed(&core, DATABASE);
    not_installed(&core, ASTRONOMY);
    assert!(landed(&home).is_empty(), "{:?}", landed(&home));
    assert_eq!(carried_left(&home, AFTER).len(), 5);
    assert!(net.requests().is_empty(), "{:?}", net.requests());
}

#[test]
fn a_start_that_cannot_land_one_keeps_the_carried_files_for_the_next() {
    let (home, net, key, database, _) = both_carried("carry-retry");
    // Database's record cannot be written: its place is a folder.
    let obstacle = market_dir(&home).join(format!(".market/{DATABASE}.json"));
    fs::create_dir_all(obstacle.join("in-the-way")).unwrap();
    let core = after(&home, &net, &key, &[], None);
    loaded(&core, &home, ASTRONOMY);
    not_installed(&core, DATABASE);
    assert_eq!(carried_left(&home, AFTER).len(), 5);
    let kept = build_dir(&home, AFTER)
        .join("apps")
        .join(bundle_name(DATABASE, &database.bytes));
    assert!(kept.is_file());

    fs::remove_dir_all(&obstacle).unwrap();
    let core = after(&home, &net, &key, &[], None);
    loaded(&core, &home, DATABASE);
    loaded(&core, &home, ASTRONOMY);
    assert!(carried_left(&home, AFTER).is_empty());
    assert!(net.requests().is_empty(), "{:?}", net.requests());
}
