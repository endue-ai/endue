//! The official apps of the desk's own release (#1803): `desk.apps` of the `release.json` of exactly
//! the desk's version, read only after the updater key's signature checks, and a bundle taken only
//! whole and with its listed digest. Every key is made for the run; nothing touches the network.

mod support;

use desk_update::official::{self, Lookup};
use desk_update::verify::sha256_hex;
use desk_update::{Transport, UpdateError};
use serde_json::{Value, json};
use support::official::*;
use support::{Key, Origin};

/// How a case spoils one listed app.
type Spoil = fn(&mut Value);

#[test]
fn reads_the_apps_of_the_desks_own_release() {
    let (origin, key) = (Origin::default(), Key::new());
    let apps = two_apps(&origin);
    publish(&origin, &key, &tag("0.6.0"), release("0.6.0", Some(apps)));
    let list = official::read(&origin, &key.public(), "0.6.0").unwrap();
    assert_eq!(list.version(), "0.6.0");
    assert_eq!(list.url(), tag("0.6.0"));
    assert!(list.skipped().is_empty());
    let ids: Vec<&str> = list.apps().keys().map(String::as_str).collect();
    assert_eq!(ids, ["desk.terminal", "endue.database"]);
    let database = &list.apps()["endue.database"];
    let bytes = bundle("endue.database");
    assert_eq!(database.sha256, sha256_hex(&bytes));
    assert_eq!(database.size, bytes.len() as u64);
    assert_eq!(database.name, "App endue.database");
    assert!(
        database
            .url
            .starts_with("https://github.com/endue-ai/endue/releases/download/")
    );
    assert_eq!(database.permissions[0]["kind"], "net");
    assert_eq!(
        database.groups.as_deref(),
        Some(&["dev-tools".to_owned()][..])
    );
}

#[test]
fn refuses_a_release_json_for_another_version() {
    let (origin, key) = (Origin::default(), Key::new());
    publish(
        &origin,
        &key,
        &tag("0.6.0"),
        release("0.6.1", Some(two_apps(&origin))),
    );
    let newer = refused(&origin, &key, "0.6.0");
    assert!(
        newer.contains("0.6.1") && newer.contains("0.6.0"),
        "{newer}"
    );
    publish(&origin, &key, &tag("0.6.0"), release("0.6.0-rc.2", None));
    let candidate = refused(&origin, &key, "0.6.0");
    assert!(candidate.contains("0.6.0-rc.2"), "{candidate}");
    publish(&origin, &key, &tag("0.6.0"), release("v0.6.0", None));
    let prefixed = refused(&origin, &key, "0.6.0");
    assert!(prefixed.contains("v0.6.0"), "{prefixed}");
    // An older list replayed where the desk's own should be.
    publish(
        &origin,
        &key,
        &tag("0.6.0"),
        release("0.5.0", Some(two_apps(&origin))),
    );
    publish(
        &origin,
        &key,
        &bucket("0.6.0"),
        release("0.5.0", Some(two_apps(&origin))),
    );
    let replayed = refused(&origin, &key, "0.6.0");
    assert!(replayed.contains("0.5.0"), "{replayed}");
}

#[test]
fn refuses_a_list_signed_by_another_key() {
    let (origin, key, other) = (Origin::default(), Key::new(), Key::new());
    publish(
        &origin,
        &other,
        &tag("0.6.0"),
        release("0.6.0", Some(two_apps(&origin))),
    );
    let why = refused(&origin, &key, "0.6.0");
    assert!(why.contains("does not match the updater key"), "{why}");
}

#[test]
fn refuses_a_list_with_a_byte_changed() {
    let (origin, key) = (Origin::default(), Key::new());
    let url = tag("0.6.0");
    publish(
        &origin,
        &key,
        &url,
        release("0.6.0", Some(two_apps(&origin))),
    );
    let mut bytes = origin.get(&url).unwrap();
    let at = bytes.iter().position(|&b| b == b'1').unwrap();
    bytes[at] = b'2';
    origin.put(&url, bytes);
    let why = refused(&origin, &key, "0.6.0");
    assert!(why.contains("does not match the updater key"), "{why}");
}

#[test]
fn refuses_a_list_without_its_signature() {
    let (origin, key) = (Origin::default(), Key::new());
    let url = tag("0.6.0");
    publish(
        &origin,
        &key,
        &url,
        release("0.6.0", Some(two_apps(&origin))),
    );
    origin.remove(&format!("{url}.sig"));
    let why = refused(&origin, &key, "0.6.0");
    assert!(why.contains(&format!("{url}.sig")), "{why}");
}

#[test]
fn refuses_an_app_outside_the_desks_names_an_http_url_an_uppercase_digest_and_a_size_over_16_mib() {
    let key = Key::new();
    let bytes = bundle("x");
    let cases: [(&str, Spoil, &str); 4] = [
        ("acme.tool", |_| {}, "acme.tool"),
        (
            "endue.plain",
            |a| a["url"] = json!("http://example.test/endue.plain.desk-app"),
            "https",
        ),
        (
            "endue.upper",
            |a| a["sha256"] = json!(a["sha256"].as_str().unwrap().to_uppercase()),
            "digest",
        ),
        ("endue.large", |a| a["size"] = json!(16 * MIB + 1), "16 MiB"),
    ];
    for (id, spoil, reason) in cases {
        let origin = Origin::default();
        let mut listed = app(id, &bytes);
        spoil(&mut listed);
        let apps = json!({ "endue.fine": app("endue.fine", &bytes), id: listed });
        publish(&origin, &key, &tag("0.6.0"), release("0.6.0", Some(apps)));
        let why = refused(&origin, &key, "0.6.0");
        assert!(why.contains(id) && why.contains(reason), "{id}: {why}");
    }
    let origin = Origin::default();
    let mut edge = app("endue.edge", &bytes);
    edge["size"] = json!(16 * MIB);
    publish(
        &origin,
        &key,
        &tag("0.6.0"),
        release("0.6.0", Some(json!({ "endue.edge": edge }))),
    );
    assert!(
        official::read(&origin, &key.public(), "0.6.0").is_ok(),
        "16 MiB itself is allowed"
    );
}

#[test]
fn tries_the_tag_then_the_bucket_and_says_why_each_failed() {
    let (origin, key) = (Origin::default(), Key::new());
    publish(
        &origin,
        &key,
        &bucket("0.6.0"),
        release("0.6.0", Some(two_apps(&origin))),
    );
    let list = official::read(&origin, &key.public(), "0.6.0").unwrap();
    assert_eq!(list.url(), bucket("0.6.0"));
    assert_eq!(list.apps().len(), 2);
    let skipped = list.skipped();
    assert_eq!(skipped.len(), 1);
    assert_eq!(skipped[0].url, tag("0.6.0"));
    assert!(
        matches!(skipped[0].why, UpdateError::Network(_)),
        "{:?}",
        skipped[0].why
    );
    assert!(skipped[0].why.to_string().contains("404"));

    publish(&origin, &key, &bucket("0.6.0"), release("0.6.1", None));
    let why = refused(&origin, &key, "0.6.0");
    let (at_tag, at_bucket) = (
        why.find(&tag("0.6.0")).unwrap(),
        why.find(&bucket("0.6.0")).unwrap(),
    );
    assert!(at_tag < at_bucket, "{why}");
    assert!(why.contains("404") && why.contains("0.6.1"), "{why}");
    let error = official::read(&origin, &key.public(), "0.6.0")
        .err()
        .unwrap();
    assert!(
        matches!(error, UpdateError::Version(_)),
        "the telling failure's kind: {error:?}"
    );
}

#[test]
fn a_pre_release_looks_on_the_bucket_first() {
    let (origin, key) = (Origin::default(), Key::new());
    let version = "0.6.0-rc.2";
    publish(&origin, &key, &tag(version), release(version, None));
    publish(
        &origin,
        &key,
        &bucket(version),
        release(version, Some(two_apps(&origin))),
    );
    let list = official::read(&origin, &key.public(), version).unwrap();
    assert_eq!(list.url(), bucket(version));
    assert_eq!(origin.requests.lock().unwrap()[0], bucket(version));
    assert_eq!(list.apps().len(), 2);
}

#[test]
fn a_release_without_apps_lists_none() {
    let (origin, key) = (Origin::default(), Key::new());
    publish(&origin, &key, &tag("0.6.0"), release("0.6.0", None));
    let list = official::read(&origin, &key.public(), "0.6.0").unwrap();
    assert!(list.apps().is_empty());
}

#[test]
fn a_kept_list_reads_again_offline_with_the_same_checks() {
    let (origin, key) = (Origin::default(), Key::new());
    publish(
        &origin,
        &key,
        &tag("0.6.0"),
        release("0.6.0", Some(two_apps(&origin))),
    );
    let pubkey = key.public();
    let list = official::read(&origin, &pubkey, "0.6.0").unwrap();
    let kept = list.kept().clone();
    assert_eq!(kept.bytes, origin.get(&tag("0.6.0")).unwrap());
    let asked = origin.requests.lock().unwrap().len();

    let again = Lookup::new(&pubkey, "0.6.0").reread(&kept).unwrap();
    assert_eq!(again.apps(), list.apps());
    assert_eq!(
        origin.requests.lock().unwrap().len(),
        asked,
        "offline: nothing fetched"
    );

    let mut edited = kept.clone();
    let at = edited.bytes.iter().position(|&b| b == b'1').unwrap();
    edited.bytes[at] = b'2';
    let why = Lookup::new(&pubkey, "0.6.0")
        .reread(&edited)
        .unwrap_err()
        .to_string();
    assert!(why.contains("does not match the updater key"), "{why}");
    let other = Key::new().public();
    assert!(
        Lookup::new(&other, "0.6.0").reread(&kept).is_err(),
        "another key"
    );
    assert!(
        Lookup::new(&pubkey, "0.6.1").reread(&kept).is_err(),
        "another version"
    );
}

#[test]
fn a_bundle_is_taken_only_whole_and_with_its_digest() {
    let (origin, key) = (Origin::default(), Key::new());
    publish(
        &origin,
        &key,
        &tag("0.6.0"),
        release("0.6.0", Some(two_apps(&origin))),
    );
    let list = official::read(&origin, &key.public(), "0.6.0").unwrap();
    let listed = list.apps()["endue.database"].clone();
    let whole = bundle("endue.database");
    let size = whole.len() as u64;
    let mut other = whole.clone();
    other[0] ^= 1;
    let half = whole[..whole.len() / 2].to_vec();
    let long = [whole.clone(), vec![0]].concat();
    let cases = [
        (half, "ended short"),
        (long, "ran long"),
        (other, "sha256 differs"),
    ];
    for (bytes, reason) in cases {
        origin.put(&listed.url, bytes);
        let refused = list.download(&origin, "endue.database", &mut |_, _| {});
        let said = refused
            .as_ref()
            .map(|_| String::new())
            .unwrap_or_else(|e| e.to_string());
        assert!(
            matches!(refused, Err(UpdateError::Digest(_))) && said.contains(reason),
            "{reason}: {refused:?}"
        );
    }
    origin.put(&listed.url, whole.clone());
    let mut seen = Vec::new();
    let taken = list.download(&origin, "endue.database", &mut |got, total| {
        seen.push((got, total))
    });
    assert_eq!(taken.unwrap(), whole);
    assert_eq!(seen.last(), Some(&(size, size)));
    let unlisted = list.download(&origin, "endue.notes", &mut |_, _| {});
    assert!(unlisted.unwrap_err().to_string().contains("endue.notes"));
}

#[test]
fn a_bundle_is_asked_for_up_to_its_listed_size() {
    let (origin, key, id) = (Origin::default(), Key::new(), "endue.database");
    let apps = two_apps(&origin);
    publish(&origin, &key, &tag("0.6.0"), release("0.6.0", Some(apps)));
    let list = official::read(&origin, &key.public(), "0.6.0").unwrap();
    let (url, size) = (&list.apps()[id].url, list.apps()[id].size);
    let limits = Limits::over(&origin, false);
    let taken = list.download(&limits, id, &mut |_, _| {});
    assert_eq!(taken.unwrap(), bundle(id));
    assert_eq!(*limits.asked.lock().unwrap(), [size + 1]);
    // Twice as long: refused past the limit, and by the size check when a transport ignores it.
    origin.put(url, bundle(id).repeat(2));
    for ignores in [false, true] {
        let limits = Limits::over(&origin, ignores);
        let why = list.download(&limits, id, &mut |_, _| {}).unwrap_err();
        assert!(matches!(why, UpdateError::Digest(_)), "{ignores}: {why:?}");
        assert_eq!(why.to_string().contains("ran long"), ignores, "{why}");
    }
}

#[test]
fn the_requests_carry_nothing_but_the_url() {
    let (origin, key) = (Origin::default(), Key::new());
    publish(
        &origin,
        &key,
        &bucket("0.6.0"),
        release("0.6.0", Some(two_apps(&origin))),
    );
    let list = official::read(&origin, &key.public(), "0.6.0").unwrap();
    list.download(&origin, "desk.terminal", &mut |_, _| {})
        .unwrap();
    let (tag, bucket) = (tag("0.6.0"), bucket("0.6.0"));
    let asked = origin.requests.lock().unwrap().clone();
    assert_eq!(
        asked,
        [tag.clone(), bucket.clone(), format!("{bucket}.sig")]
    );
    let downloaded = origin.downloads.lock().unwrap().clone();
    assert_eq!(downloaded, [list.apps()["desk.terminal"].url.clone()]);
}

#[test]
fn a_loopback_origin_is_the_only_place_and_allows_http_to_this_machine() {
    let (origin, key) = (Origin::default(), Key::new());
    let local = "http://127.0.0.1:8123/desk";
    let url = format!("{local}/releases/0.6.0/release.json");
    let mut listed = app("endue.database", &bundle("endue.database"));
    listed["url"] = json!(format!("{local}/apps/endue.database.desk-app"));
    let apps = json!({ "endue.database": listed });
    publish(&origin, &key, &url, release("0.6.0", Some(apps.clone())));
    let pubkey = key.public();
    let list = Lookup::new(&pubkey, "0.6.0")
        .at(local)
        .read(&origin)
        .unwrap();
    assert_eq!(list.url(), url);
    assert_eq!(
        origin.requests.lock().unwrap().clone(),
        [url.clone(), format!("{url}.sig")]
    );

    publish(&origin, &key, &tag("0.6.0"), release("0.6.0", Some(apps)));
    let why = refused(&origin, &key, "0.6.0");
    assert!(
        why.contains("endue.database") && why.contains("https"),
        "{why}"
    );
}

#[test]
fn a_desk_version_that_is_no_semver_looks_nowhere() {
    let (origin, key) = (Origin::default(), Key::new());
    for version in ["v0.6.0", "", "0.6"] {
        let why = official::read(&origin, &key.public(), version).unwrap_err();
        assert!(matches!(why, UpdateError::Version(_)), "{version}: {why:?}");
    }
    assert!(origin.requests.lock().unwrap().is_empty());
}
