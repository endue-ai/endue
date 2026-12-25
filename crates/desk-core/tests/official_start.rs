//! An official app at every start (#1825, ADR 0861): a desk installs one from its own release's
//! signed list, then a second `Core` over the same data folder starts. The app loads only when its
//! kept list passes every check, lists it, its kept bundle has the listed size and digest, and its
//! folder is exactly what landing that bundle writes; the permissions are the list's; a file is
//! served only as the bundle has it. Keys are made for the run; the network is a map the test gives
//! and counts.

#[path = "common/official.rs"]
mod official;
#[path = "common/official_desk.rs"]
mod official_desk;
#[path = "common/official_measure.rs"]
mod official_measure;
#[path = "common/official_start.rs"]
mod official_start;
mod support;

use std::fs;
use std::path::PathBuf;

use official::*;
use official_desk::*;
use official_start::*;
use serde_json::{Value, json};
use support::home;

#[test]
fn loads_an_official_app_whose_files_are_as_signed() {
    let (home, net, key) = installed_astro("start-loads");
    let core = restart(&home, &net, &key);
    assert!(net.requests().is_empty(), "{:?}", net.requests());
    let app = core.apps().into_iter().find(|p| p.id == ASTRO).unwrap();
    assert!(app.enabled && app.built_in, "{app:?}");
    assert_eq!(json!(granted(&core, ASTRO)), asks());
    assert!(core.passed_official_check(ASTRO));
    assert_eq!(state_of(&list(&core), ASTRO).as_deref(), Some("installed"));
    // What Finder leaves in a folder a person opened keeps nothing out, and is never served.
    fs::write(folder(&home).join(".DS_Store"), "x").unwrap();
    let core = restart(&home, &net, &key);
    assert!(core.passed_official_check(ASTRO));
    assert!(core.app_file(ASTRO, ".DS_Store").is_err());
}

/// How a case spoils an app's folder.
type Spoil<'a> = dyn Fn(&PathBuf) + 'a;

#[test]
fn leaves_out_an_app_with_one_file_changed_one_added_and_one_removed() {
    let page = |f: &PathBuf| f.join("ui/index.html");
    let changed = |f: &PathBuf| fs::write(page(f), "<p>changed</p>").unwrap();
    let added = |f: &PathBuf| fs::write(f.join("ui/more.js"), "1").unwrap();
    let removed = |f: &PathBuf| fs::remove_file(page(f)).unwrap();
    let folder_added = |f: &PathBuf| fs::create_dir(f.join("empty")).unwrap();
    let cases: [(&str, &Spoil, &str); 4] = [
        ("changed", &changed, "ui/index.html"),
        ("added", &added, "ui/more.js"),
        ("removed", &removed, "ui/index.html"),
        ("folder", &folder_added, "empty"),
    ];
    for (tag, spoil, said) in cases {
        let (home, net, key) = installed_astro(tag);
        spoil(&folder(&home));
        let core = restart(&home, &net, &key);
        left_out(&core, &net, tag, said);
        assert!(
            folder(&home).is_dir() && record(&home, ASTRO).is_some(),
            "{tag}: left"
        );
    }
}

#[cfg(unix)]
#[test]
fn leaves_out_an_app_with_a_link_in_its_folder() {
    let (home, net, key) = installed_astro("start-link");
    let page = folder(&home).join("ui/index.html");
    let text = fs::read(&page).unwrap();
    let elsewhere = home.join("page.html");
    fs::write(&elsewhere, text).unwrap();
    fs::remove_file(&page).unwrap();
    std::os::unix::fs::symlink(&elsewhere, &page).unwrap();
    let core = restart(&home, &net, &key);
    left_out(&core, &net, "link", "ui/index.html");
}

#[test]
fn leaves_out_an_app_whose_app_json_was_edited_to_ask_more() {
    let (home, net, key) = installed_astro("start-manifest");
    let path = folder(&home).join("app.json");
    let mut manifest: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    let more = json!({ "permission": "fs:read", "paths": ["~/Documents/**"] });
    manifest["permissions"].as_array_mut().unwrap().push(more);
    fs::write(&path, serde_json::to_vec_pretty(&manifest).unwrap()).unwrap();
    let core = restart(&home, &net, &key);
    left_out(&core, &net, "manifest", "app.json");
}

#[test]
fn a_record_rewritten_with_a_new_folder_hash_or_more_permissions_does_not_help() {
    let (home, net, key) = installed_astro("start-record");
    fs::write(folder(&home).join("ui/index.html"), "<p>other</p>").unwrap();
    let hash = folder_hash(&folder(&home));
    edit_record(&home, ASTRO, |r| r["folder"] = json!(hash));
    let core = restart(&home, &net, &key);
    left_out(&core, &net, "hash", "ui/index.html");

    let (home, net, key) = installed_astro("start-record-more");
    let more = json!([asks()[0], { "permission": "fs:read", "paths": ["~/Documents/**"] }]);
    edit_record(&home, ASTRO, |r| r["permissions"] = more);
    let core = restart(&home, &net, &key);
    assert!(core.passed_official_check(ASTRO));
    assert_eq!(
        json!(granted(&core, ASTRO)),
        asks(),
        "the list's, not the record's"
    );
}

#[test]
fn leaves_out_an_app_whose_kept_bundle_was_changed_or_removed() {
    let bytes = app_bundle(ASTRO, "1.2.0", asks(), 0);
    for tag in ["changed", "removed"] {
        let (home, net, key) = installed_astro(tag);
        let kept = bundle_path(&home, ASTRO, &bytes);
        assert!(kept.is_file(), "{tag}: kept as downloaded");
        assert_eq!(fs::read(&kept).unwrap(), bytes, "{tag}");
        if tag == "changed" {
            let mut spoiled = bytes.clone();
            let at = spoiled.len() - 3;
            spoiled[at] ^= 1;
            fs::write(&kept, spoiled).unwrap();
        } else {
            fs::remove_file(&kept).unwrap();
        }
        let core = restart(&home, &net, &key);
        left_out(&core, &net, tag, "bundle");
    }
}

#[test]
fn leaves_out_an_app_whose_kept_list_was_changed_removed_signed_by_another_key_or_for_another_version()
 {
    let other = UpdaterKey::new();
    let cases = ["changed", "removed", "key", "version"];
    for tag in cases {
        let (home, net, key) = installed_astro(tag);
        let dir = kept_dir(&home);
        let bytes = fs::read(dir.join("release.json")).unwrap();
        match tag {
            "changed" => {
                let text = String::from_utf8(bytes).unwrap().replace("1.2.0", "1.2.1");
                fs::write(dir.join("release.json"), text).unwrap();
            }
            "removed" => fs::remove_file(dir.join("release.json")).unwrap(),
            "key" => keep_bytes(&home, &other, VERSION, &bytes),
            _ => {
                let text = String::from_utf8(bytes).unwrap();
                let text = text.replacen(&format!("\"{VERSION}\""), "\"0.7.0\"", 1);
                keep_bytes(&home, &key, VERSION, text.as_bytes());
            }
        }
        // The network is down: the kept list is all there is, and the start asks nothing.
        net.set_down(true);
        let core = restart(&home, &net, &key);
        net.set_down(false);
        left_out(&core, &net, tag, "list");
    }
}

#[test]
fn after_an_update_loads_an_unchanged_app_without_a_download_and_leaves_out_a_changed_one() {
    let (home, net, key) = (home("start-update"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    let astro = publish_two(&net, &key);
    install(&core, ASTRO, asks(), None).unwrap();
    install(&core, SECOND, asks(), None).unwrap();
    let newer = app_bundle(SECOND, "1.1.0", asks(), 1);
    let newer = listed(&net, SECOND, "1.1.0", "app", asks(), newer);
    keep_list(&home, &key, "0.7.0", json!({ ASTRO: astro, SECOND: newer }));
    net.forget_requests();

    let core = restart_at(&home, &net, &key, "0.7.0");
    assert!(core.passed_official_check(ASTRO) && !core.passed_official_check(SECOND));
    assert_eq!(installed(&core, ASTRO).as_deref(), Some("1.2.0"));
    assert_eq!(installed(&core, SECOND), None);
    assert_eq!(json!(granted(&core, ASTRO)), asks());
    let listed = list(&core);
    assert!(net.requests().is_empty(), "{:?}", net.requests());
    assert_eq!(state_of(&listed, ASTRO).as_deref(), Some("installed"));
    assert_eq!(state_of(&listed, SECOND).as_deref(), Some("update"));
    install(&core, SECOND, asks(), None).unwrap();
    assert_eq!(installed(&core, SECOND).as_deref(), Some("1.1.0"));
    assert!(core.passed_official_check(SECOND));
    let kept = bundles(&home);
    assert_eq!(kept.len(), 2, "the bundle 1.0.0 goes: {kept:?}");
}

#[test]
fn with_no_list_kept_for_the_running_version_leaves_official_apps_out_and_loads_them_once_the_list_is_read()
 {
    let (home, net, key) = installed_astro("start-nolist");
    fs::remove_dir_all(kept_dir(&home)).unwrap();
    let core = restart(&home, &net, &key);
    assert!(net.requests().is_empty(), "{:?}", net.requests());
    assert_eq!(installed(&core, ASTRO), None);
    assert!(!core.passed_official_check(ASTRO));
    let listed = list(&core);
    assert!(
        net.downloads().is_empty(),
        "no bundle: {:?}",
        net.downloads()
    );
    assert_eq!(installed(&core, ASTRO).as_deref(), Some("1.2.0"));
    assert!(core.passed_official_check(ASTRO));
    assert_eq!(json!(granted(&core, ASTRO)), asks());
    assert!(problems_naming(&listed, ASTRO).is_empty(), "{listed}");
    assert_eq!(state_of(&listed, ASTRO).as_deref(), Some("installed"));
}

#[test]
fn does_not_load_an_endue_id_dropped_into_the_market_folder_without_a_record_or_with_a_market_record()
 {
    for tag in ["bare", "market"] {
        let (home, net, key) = installed_astro(tag);
        let dropped = market_dir(&home).join("endue.dropped");
        fs::create_dir_all(dropped.join("ui")).unwrap();
        let declared = manifest("endue.dropped", "1.0.0", asks()).to_string();
        fs::write(dropped.join("app.json"), declared).unwrap();
        fs::write(dropped.join("ui/index.html"), "<p>x</p>").unwrap();
        if tag == "market" {
            let record = json!({ "market": SIGNED_INDEX, "url": format!("{SIGNED}x.desk-app"),
                "version": "1.0.0", "sha256": "0".repeat(64), "permissions": asks(),
                "folder": folder_hash(&dropped) });
            let path = market_dir(&home).join(".market/endue.dropped.json");
            fs::write(path, record.to_string()).unwrap();
        }
        // Under another folder name too.
        let renamed = market_dir(&home).join("innocent");
        fs::create_dir_all(&renamed).unwrap();
        fs::copy(dropped.join("app.json"), renamed.join("app.json")).unwrap();
        let core = restart(&home, &net, &key);
        assert_eq!(installed(&core, "endue.dropped"), None, "{tag}");
        assert!(granted(&core, "endue.dropped").is_empty(), "{tag}");
        assert!(
            core.passed_official_check(ASTRO),
            "{tag}: the official one loads"
        );
    }
}

#[test]
fn still_loads_built_ins_market_apps_and_a_market_install_from_before_folder_hashes() {
    let (home, net, key) = installed_astro("start-others");
    let core = official_desk(&home, &net, &key);
    publish_acme(&net, vec![]);
    install(&core, "acme.board", json!([]), None).unwrap();
    let old = market_dir(&home).join("acme.old");
    fs::create_dir_all(&old).unwrap();
    let declared = view_manifest("acme.old", "1.0.0", json!([]));
    fs::write(old.join("app.json"), declared.to_string()).unwrap();
    let record = json!({ "market": ACME, "url": "https://market.acme.test/old.desk-app",
        "version": "1.0.0", "sha256": "0".repeat(64), "permissions": [] });
    let path = market_dir(&home).join(".market/acme.old.json");
    fs::write(path, record.to_string()).unwrap();
    let builtin = home.join("app/builtin");
    fs::create_dir_all(builtin.join("ui")).unwrap();
    let declared = manifest("desk-test.builtin", "0.1.0", json!([])).to_string();
    fs::write(builtin.join("app.json"), declared).unwrap();
    fs::write(builtin.join("ui/index.html"), "<p>built in</p>").unwrap();

    let core = desk_at(
        &home,
        &net,
        Some((&key, VERSION)),
        &MarketKey::new(),
        json!([ACME]),
    );
    core.install_app(&builtin, true);
    core.install_market_apps();
    for id in ["desk-test.builtin", "acme.board", "acme.old", ASTRO] {
        assert!(installed(&core, id).is_some(), "{id}");
    }
}

#[test]
fn serves_an_official_apps_file_only_as_the_bundle_has_it() {
    let (home, net, key) = installed_astro("start-serve");
    let core = official_desk(&home, &net, &key);
    publish_acme(&net, vec![]);
    install(&core, "acme.board", json!([]), None).unwrap();
    let core = restart(&home, &net, &key);
    let page = core.app_file(ASTRO, "ui/index.html").unwrap();
    assert_eq!(page, b"<p>endue.astro-test 1.2.0</p>");
    let manifest = fs::read(folder(&home).join("app.json")).unwrap();
    assert_eq!(core.app_file(ASTRO, "app.json").unwrap(), manifest);
    assert_eq!(core.app_file(ASTRO, "./ui/index.html").unwrap(), page);

    fs::write(folder(&home).join("ui/index.html"), "<p>changed</p>").unwrap();
    assert!(
        core.app_file(ASTRO, "ui/index.html").is_err(),
        "a changed file"
    );
    fs::write(folder(&home).join("ui/index.html"), &page).unwrap();
    assert_eq!(
        core.app_file(ASTRO, "ui/index.html").unwrap(),
        page,
        "as signed again"
    );
    fs::write(folder(&home).join("ui/new.js"), "1").unwrap();
    assert!(core.app_file(ASTRO, "ui/new.js").is_err(), "an added file");
    assert!(
        core.app_file(ASTRO, "ui/none.js").is_err(),
        "a file not in the bundle"
    );
    assert!(core.app_file(ASTRO, "../acme.board/app.json").is_err());
    let board = fs::read(market_dir(&home).join("acme.board/app.json")).unwrap();
    assert_eq!(core.app_file("acme.board", "app.json").unwrap(), board);
    fs::write(market_dir(&home).join("acme.board/extra.txt"), "x").unwrap();
    assert_eq!(
        core.app_file("acme.board", "extra.txt").unwrap(),
        b"x",
        "as before"
    );
}

#[test]
fn answers_whether_an_app_passed_the_official_check() {
    let (home, net, key) = (home("start-answer"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    publish_two(&net, &key);
    install(&core, ASTRO, asks(), None).unwrap();
    assert!(core.passed_official_check(ASTRO), "checked as it installs");
    install(&core, SECOND, asks(), None).unwrap();
    publish_acme(&net, vec![]);
    install(&core, "acme.board", json!([]), None).unwrap();
    fs::write(market_dir(&home).join(SECOND).join("ui/index.html"), "x").unwrap();
    let builtin = home.join("app/builtin");
    fs::create_dir_all(&builtin).unwrap();
    let declared = view_manifest("desk-test.builtin", "0.1.0", json!([]));
    fs::write(builtin.join("app.json"), declared.to_string()).unwrap();

    let core = desk_at(
        &home,
        &net,
        Some((&key, VERSION)),
        &MarketKey::new(),
        json!([ACME]),
    );
    core.install_app(&builtin, true);
    core.install_market_apps();
    assert!(core.passed_official_check(ASTRO));
    for id in ["desk-test.builtin", "acme.board", SECOND, "endue.nothing"] {
        assert!(!core.passed_official_check(id), "{id}");
    }
    remove(&core, ASTRO).unwrap();
    assert!(!core.passed_official_check(ASTRO), "removed");
}

#[test]
fn removing_an_official_app_removes_its_kept_bundle() {
    let (home, net, key) = installed_astro("start-remove");
    let core = official_desk(&home, &net, &key);
    let old = app_bundle(ASTRO, "1.2.0", asks(), 0);
    assert_eq!(bundles(&home).len(), 1);
    assert!(bundle_path(&home, ASTRO, &old).is_file());
    fs::remove_dir_all(kept_dir(&home)).unwrap();
    publish_astro(&net, &key, "1.3.0");
    install(&core, ASTRO, asks(), None).unwrap();
    let new = app_bundle(ASTRO, "1.3.0", asks(), 0);
    let name = bundle_path(&home, ASTRO, &new);
    assert_eq!(
        bundles(&home),
        [name.file_name().unwrap().to_string_lossy()]
    );
    remove(&core, ASTRO).unwrap();
    assert!(bundles(&home).is_empty(), "{:?}", bundles(&home));
    assert!(landed(&home).is_empty() && record(&home, ASTRO).is_none());
}

/// How long the check adds to a start with the sixteen official apps installed: run with
/// `cargo test --release -p desk-core --test official_start -- --ignored --nocapture`.
#[test]
#[ignore = "a measurement for ADR 0861, not a check"]
fn measures_the_start_with_sixteen_official_apps() {
    official_measure::measure();
}
