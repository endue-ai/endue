//! The official apps of the desk's own release (#1820, ADR 0861): market.list lists them first from
//! the release's signed list, kept in the market folder and read again offline; app.install takes
//! one only with its listed permissions accepted, its listed size and digest and a manifest that is
//! the listed one, through the landing every market install uses; no built-in is replaced, no market
//! installs the desk's own names, an install with the listed digest downloads nothing, and app.remove
//! takes it away. Keys are made for the run; the network is a map the test gives.

#[path = "common/official.rs"]
mod official;
#[path = "common/official_desk.rs"]
mod official_desk;
mod support;

use std::fs;

use desk_bridge::ErrorCode;
use desk_update::verify::sha256_hex;
use official::*;
use official_desk::*;
use serde_json::{Value, json};
use support::home;

/// Two fields of a listing, an entry or a record, as text.
fn pair<'a>(listed: &'a Value, a: &str, b: &str) -> (&'a str, &'a str) {
    let text = |v: &'a Value| v.as_str().unwrap_or("-");
    (text(&listed[a]), text(&listed[b]))
}

#[test]
fn lists_the_official_apps_of_its_own_release_first() {
    let (home, net, key) = (home("official-list"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    let url = publish_astro(&net, &key, "1.2.0");
    publish_acme(&net, vec![]);
    let listed = list(&core);
    assert_eq!(ids(&listed), [ASTRO, "acme.board"], "{listed}");
    assert_eq!(listed["problems"], json!([]));
    let astro = &listed["entries"][0];
    assert_eq!(pair(astro, "market", "state"), (&*list_url(), "available"));
    assert_eq!(astro["verified"], true);
    assert_eq!(astro["added"], asks());
    let entry = &astro["entry"];
    assert_eq!(pair(entry, "kind", "version"), ("app", "1.2.0"));
    assert_eq!(pair(entry, "name", "url"), ("Astro 테스트", &*url));
    assert_eq!(pair(entry, "publisher", "license"), ("endue", "Apache-2.0"));
    let bytes = app_bundle(ASTRO, "1.2.0", asks(), 0);
    assert_eq!(entry["sha256"], sha256_hex(&bytes));
    assert_eq!(entry["size"], json!(bytes.len()));
    assert_eq!(entry["permissions"], asks());
    assert!(net.downloads().is_empty(), "a list downloads no bundle");
}

#[test]
fn lists_nothing_official_without_a_source() {
    let (home, net, key) = (home("official-none"), Net::default(), UpdaterKey::new());
    let core = desk(&home, &net, None, &MarketKey::new(), json!([ACME]));
    publish_astro(&net, &key, "1.2.0");
    publish_acme(&net, vec![]);
    let listed = list(&core);
    assert_eq!(ids(&listed), ["acme.board"]);
    assert_eq!(listed["problems"], json!([]));
    assert!(net.requests().is_empty(), "{:?}", net.requests());
    let refused = install(&core, ASTRO, asks(), None).unwrap_err();
    assert_eq!(refused.code, ErrorCode::NotFound, "{}", refused.message);
}

#[test]
fn a_release_without_apps_lists_none_and_is_no_problem() {
    let (home, net, key) = (home("official-empty"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    publish(&net, &key, release(VERSION, None));
    publish_acme(&net, vec![]);
    let listed = list(&core);
    assert_eq!(ids(&listed), ["acme.board"]);
    assert_eq!(listed["problems"], json!([]));
}

/// How a case spoils the desk's list.
type Spoil<'a> = dyn Fn(&Net, &UpdaterKey) + 'a;

#[test]
fn names_the_list_as_a_problem_when_it_cannot_be_had() {
    let other = UpdaterKey::new();
    let odd = json!([{ "permission": "no:such", "what": 1 }]);
    let odd_list = |net: &Net, key: &UpdaterKey| {
        let bytes = app_bundle(ASTRO, "1.2.0", odd.clone(), 0);
        publish_astro_as(net, key, "1.2.0", "app", odd.clone(), bytes);
    };
    let down = |net: &Net, _: &UpdaterKey| net.set_down(true);
    let newer = |net: &Net, key: &UpdaterKey| publish(net, key, release("0.7.0", Some(json!({}))));
    let foreign = |net: &Net, _: &UpdaterKey| drop(publish_astro(net, &other, "1.2.0"));
    let cases: [(&str, &Spoil, &[&str]); 4] = [
        ("down", &down, &["could not be reached"]),
        ("version", &newer, &["0.7.0", VERSION]),
        ("key", &foreign, &["does not match the updater key"]),
        ("permission", &odd_list, &[ASTRO, "permission"]),
    ];
    for (tag, spoil, said) in cases {
        let (home, net, key) = (home(tag), Net::default(), UpdaterKey::new());
        let core = official_desk(&home, &net, &key);
        publish_acme(&net, vec![]);
        spoil(&net, &key);
        let listed = list(&core);
        assert_eq!(ids(&listed), ["acme.board"], "{tag}: the market lists");
        let problems = listed["problems"].as_array().unwrap();
        assert_eq!(problems.len(), 1, "{tag}: {problems:?}");
        assert_eq!(problems[0]["market"], list_url(), "{tag}");
        let message = problems[0]["message"].as_str().unwrap();
        assert!(said.iter().all(|w| message.contains(w)), "{tag}: {message}");
    }
}

// The minute passes through a seam only a debug build has.
#[cfg(debug_assertions)]
#[test]
fn reads_the_kept_list_without_the_network() {
    let (home, net, key) = (home("official-kept"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    publish_astro(&net, &key, "1.2.0");
    publish_acme(&net, vec![]);
    let first = list(&core);
    assert!(kept_dir(&home).join("release.json.sig").is_file());
    net.set_down(true);
    net.forget_requests();
    assert_eq!(list(&core), first, "the same apps from the kept copy");
    assert!(net.requests().is_empty(), "{:?}", net.requests());

    // A kept copy changed on disk is not trusted: with the network down there is no list.
    let kept = kept_dir(&home).join("release.json");
    let text = fs::read_to_string(&kept).unwrap();
    fs::write(&kept, text.replace("1.2.0", "1.9.0")).unwrap();
    let spoiled = list(&core);
    assert_eq!(ids(&spoiled), ["acme.board"]);
    assert_eq!(spoiled["problems"][0]["market"], list_url());
    // Fetched again once the network is back and the minute has passed, and kept again.
    net.set_down(false);
    core.pass_official_minute();
    assert_eq!(list(&core), first);
    assert!(!fs::read_to_string(&kept).unwrap().contains("1.9.0"));
}

#[test]
fn installs_an_official_app_with_the_permissions_it_asks() {
    let (home, net, key) = (home("official-install"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    let url = publish_astro(&net, &key, "1.2.0");
    let answer = install(&core, ASTRO, asks(), None).unwrap();
    assert_eq!(answer["app"]["id"], ASTRO);
    assert_eq!(answer["app"]["enabled"], true);
    assert_eq!(installed(&core, ASTRO).as_deref(), Some("1.2.0"));
    assert!(market_dir(&home).join(ASTRO).join("app.json").is_file());
    assert_eq!(json!(granted(&core, ASTRO)), asks());
    let kept = record(&home, ASTRO).unwrap();
    assert_eq!(pair(&kept, "official", "market"), (VERSION, &*list_url()));
    assert_eq!(pair(&kept, "url", "version"), (&*url, "1.2.0"));
    let bytes = app_bundle(ASTRO, "1.2.0", asks(), 0);
    assert_eq!(kept["sha256"], sha256_hex(&bytes));
    assert_eq!(kept["permissions"], asks());
    assert!(kept["folder"].is_string());
    let lock = lock_text(&home);
    assert!(lock.contains(&format!("source: \"url:{url}\"")), "{lock}");
    let astro = &list(&core)["entries"][0];
    assert_eq!(pair(astro, "state", "installed"), ("installed", "1.2.0"));
    assert_eq!(astro["added"], json!([]));
    // By the list's URL as its market, too.
    install(&core, ASTRO, asks(), Some(&list_url())).unwrap();
}

#[test]
fn refuses_an_install_whose_permissions_were_not_accepted() {
    let (home, net, key) = (home("official-accept"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    publish_astro(&net, &key, "1.2.0");
    let answer = install(&core, ASTRO, json!([]), None);
    refused(
        answer,
        ErrorCode::PermissionDenied,
        &[ASTRO, "net:fetch"],
        "",
    );
    assert!(net.downloads().is_empty() && landed(&home).is_empty());
    assert_eq!(installed(&core, ASTRO), None);
}

#[test]
fn refuses_a_bundle_with_another_digest_a_short_one_and_one_whose_manifest_is_another_id_version_kind_or_asks_another_permission()
 {
    let wider = json!([asks()[0], { "permission": "data:read", "kinds": ["task"] }]);
    let good = app_bundle(ASTRO, "1.3.0", asks(), 0);
    let (mut flipped, short) = (good.clone(), good[..100].to_vec());
    let at = flipped.len() - 3;
    flipped[at] ^= 1;
    let other = app_bundle("endue.other", "1.3.0", asks(), 0);
    let newer = app_bundle(ASTRO, "2.0.0", asks(), 0);
    let more = app_bundle(ASTRO, "1.3.0", wider.clone(), 0);
    let pack = json!({ "id": ASTRO, "name": "Astro", "version": "1.3.0", "kind": "pack",
        "pack": { "services": ["astro"], "apps": ["desk.files"] }, "permissions": asks() });
    // A pack's nested apps are read from its folder, so one that nests an app stays refused.
    let inner = manifest("endue.inner", "1.0.0", json!([])).to_string();
    let pack = bundle(pack, &[("apps/inner/app.json".to_owned(), inner)]);
    let (asked, w) = (asks(), wider.clone());
    // The bundle listed, what the origin serves instead (if anything), the kind and permissions the
    // list says, and the words the reason holds.
    let cases = [
        ("digest", &good, Some(flipped), "app", &asked, "sha256"),
        ("short", &good, Some(short), "app", &asked, "ended short"),
        ("id", &other, None, "app", &asked, "endue.other"),
        ("version", &newer, None, "app", &asked, "2.0.0"),
        ("kind", &good, None, "view", &asked, "view"),
        ("more", &more, None, "app", &asked, "data:read"),
        ("fewer", &good, None, "app", &w, "data:read"),
        ("pack", &pack, None, "pack", &asked, "nested apps"),
    ];
    for (tag, bytes, served, kind, permissions, said) in cases {
        let (home, net, key) = (home(tag), Net::default(), UpdaterKey::new());
        let core = official_desk(&home, &net, &key);
        publish_astro(&net, &key, "1.2.0");
        install(&core, ASTRO, asks(), None).unwrap();
        let folder = snapshot(&market_dir(&home).join(ASTRO));
        let kept = record(&home, ASTRO);
        // A release's list never changes; the test drops the kept copy to publish another.
        fs::remove_dir_all(kept_dir(&home)).unwrap();
        let (bytes, permissions) = (bytes.clone(), permissions.clone());
        let url = publish_astro_as(&net, &key, "1.3.0", kind, permissions, bytes);
        if let Some(served) = served {
            net.put(&url, served);
        }
        let answer = install(&core, ASTRO, wider.clone(), None);
        refused(answer, ErrorCode::InvalidParams, &[ASTRO, said], tag);
        let now = snapshot(&market_dir(&home).join(ASTRO));
        assert_eq!(now, folder, "{tag}: the earlier copy stays as it was");
        assert_eq!(record(&home, ASTRO), kept, "{tag}");
        assert_eq!(landed(&home), [ASTRO], "{tag}: nothing else lands");
        assert_eq!(installed(&core, ASTRO).as_deref(), Some("1.2.0"), "{tag}");
        assert_eq!(json!(granted(&core, ASTRO)), asks(), "{tag}");
    }
}

#[test]
fn refuses_a_file_of_the_bundle_that_leaves_the_app_folder_or_is_named_app_json() {
    for path in [
        "../outside.txt",
        "ui/../../outside.txt",
        "App.json",
        "APP.JSON",
    ] {
        let (home, net, key) = (home("official-file"), Net::default(), UpdaterKey::new());
        let core = official_desk(&home, &net, &key);
        let page = ("ui/index.html".to_owned(), "<p>a</p>".to_owned());
        let files = [page, (path.to_owned(), "x".to_owned())];
        let bytes = bundle(manifest(ASTRO, "1.2.0", asks()), &files);
        publish_astro_as(&net, &key, "1.2.0", "app", asks(), bytes);
        let answer = install(&core, ASTRO, asks(), None);
        refused(answer, ErrorCode::InvalidParams, &[ASTRO], path);
        assert!(landed(&home).is_empty(), "{path}: {:?}", landed(&home));
        assert!(!home.join("data/outside.txt").exists(), "{path}");
        assert!(installed(&core, ASTRO).is_none() && record(&home, ASTRO).is_none());
    }
}

#[test]
fn takes_an_official_bundle_of_501_files_and_refuses_one_of_2001() {
    let (home, net, key) = (home("official-501"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    let bytes = app_bundle(ASTRO, "1.2.0", asks(), 500);
    publish_astro_as(&net, &key, "1.2.0", "app", asks(), bytes);
    install(&core, ASTRO, asks(), None).unwrap();
    let files = snapshot(&market_dir(&home).join(ASTRO));
    assert_eq!(files.len(), 502, "501 files and app.json");

    let (home, net, key) = (support::home("2001"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    let bytes = app_bundle(ASTRO, "1.2.0", asks(), 2000);
    publish_astro_as(&net, &key, "1.2.0", "app", asks(), bytes);
    let answer = install(&core, ASTRO, asks(), None);
    refused(answer, ErrorCode::InvalidParams, &[ASTRO, "2000"], "2,001");
    assert!(landed(&home).is_empty());

    // From a market a bundle still holds 500 files at most.
    let files: Vec<(String, String)> = (0..501)
        .map(|n| (format!("assets/{n:04}.txt"), n.to_string()))
        .collect();
    let bytes = bundle(view_manifest("acme.many", "1.0.0", json!([])), &files);
    let url = "https://market.acme.test/many.desk-app";
    let many = market_entry("acme.many", "view", url, &bytes, json!([]));
    net.put(url, bytes);
    publish_acme(&net, vec![many]);
    let answer = install(&core, "acme.many", json!([]), None);
    refused(
        answer,
        ErrorCode::InvalidParams,
        &["/files", "500"],
        "market",
    );
    assert!(landed(&home).is_empty());
}

#[test]
fn refuses_to_replace_a_built_in() {
    let (home, net, key) = (home("official-builtin"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    let builtin = home.join("app/astro");
    fs::create_dir_all(builtin.join("ui")).unwrap();
    let declared = manifest(ASTRO, "0.1.0", json!([])).to_string();
    fs::write(builtin.join("app.json"), declared).unwrap();
    fs::write(builtin.join("ui/index.html"), "<p>built in</p>").unwrap();
    core.install_app(&builtin, true);
    let before = snapshot(&builtin);
    publish_astro(&net, &key, "1.2.0");
    let answer = install(&core, ASTRO, asks(), None);
    refused(answer, ErrorCode::AlreadyExists, &[ASTRO, "built in"], "");
    assert_eq!(snapshot(&builtin), before);
    assert!(landed(&home).is_empty() && record(&home, ASTRO).is_none());
    assert!(net.downloads().is_empty());
    let app = core.apps().into_iter().find(|p| p.id == ASTRO).unwrap();
    assert!(app.built_in);
    assert_eq!(installed(&core, ASTRO).as_deref(), Some("0.1.0"));
}

#[test]
fn a_market_named_for_an_official_id_is_still_refused() {
    let (home, net, key) = (home("official-signed"), Net::default(), UpdaterKey::new());
    let market_key = MarketKey::new();
    let core = desk(&home, &net, Some(&key), &market_key, json!([SIGNED_INDEX]));
    publish_astro(&net, &key, "1.2.0");
    let bytes = app_bundle(ASTRO, "1.2.0", asks(), 0);
    let url = format!("{SIGNED}astro.desk-app");
    let entry = market_entry(ASTRO, "app", &url, &bytes, asks());
    net.put(&url, bytes);
    publish_signed(&net, &market_key, json!([entry]));

    let answer = install(&core, ASTRO, asks(), Some(SIGNED_INDEX));
    let own = "a name the desk keeps for its own apps";
    refused(answer, ErrorCode::PermissionDenied, &[ASTRO, own], "");
    assert!(landed(&home).is_empty() && record(&home, ASTRO).is_none());
    assert!(net.downloads().is_empty(), "no bundle for a market");
    install(&core, ASTRO, asks(), None).unwrap();
    assert_eq!(record(&home, ASTRO).unwrap()["market"], list_url());
}

#[test]
fn does_not_download_again_what_is_installed_with_the_listed_digest() {
    let (home, net, key) = (home("official-again"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    publish_astro(&net, &key, "1.2.0");
    install(&core, ASTRO, asks(), None).unwrap();
    assert_eq!(net.downloads().len(), 1);
    let folder = snapshot(&market_dir(&home).join(ASTRO));
    let answer = install(&core, ASTRO, asks(), None).unwrap();
    assert_eq!(answer["app"]["id"], ASTRO);
    assert_eq!(answer["app"]["manifest"]["version"], "1.2.0");
    assert_eq!(net.downloads().len(), 1, "{:?}", net.downloads());
    assert_eq!(snapshot(&market_dir(&home).join(ASTRO)), folder);
}

#[test]
fn shows_update_when_the_installed_copy_has_another_digest() {
    let (home, net, key) = (home("official-update"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    publish_astro(&net, &key, "1.2.0");
    install(&core, ASTRO, asks(), None).unwrap();
    fs::remove_dir_all(kept_dir(&home)).unwrap();
    publish_astro(&net, &key, "1.3.0");
    let astro = &list(&core)["entries"][0];
    assert_eq!(pair(astro, "state", "installed"), ("update", "1.2.0"));
    install(&core, ASTRO, asks(), None).unwrap();
    assert_eq!(installed(&core, ASTRO).as_deref(), Some("1.3.0"));
    assert_eq!(list(&core)["entries"][0]["state"], "installed");
}

#[test]
fn removes_an_official_install_with_its_grants() {
    let (home, net, key) = (home("official-remove"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    publish_astro(&net, &key, "1.2.0");
    install(&core, ASTRO, asks(), None).unwrap();
    assert!(lock_text(&home).contains(ASTRO));
    assert_eq!(remove(&core, ASTRO).unwrap(), json!({}));
    assert_eq!(installed(&core, ASTRO), None);
    assert!(landed(&home).is_empty() && record(&home, ASTRO).is_none());
    assert!(!lock_text(&home).contains(ASTRO));
    assert!(granted(&core, ASTRO).is_empty(), "its grants go");
    assert_eq!(list(&core)["entries"][0]["state"], "available");
}
