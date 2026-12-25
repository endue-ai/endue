//! An update carries the official apps the desk holds (#1836, ADR 0864): the bundles of the apps
//! the next build's signed `release.json` lists and this desk holds are fetched with the build,
//! checked by size and digest, and kept in its folder with the list and `held.json`. The build is
//! staged with them or not at all, and the running build's carried files outlive the clean-ups.

mod support;

use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};

use desk_update::verify::sha256_hex;
use desk_update::{Channel, Held, HeldApp, Prefs, State, Status, Transport, Updater};
use serde_json::{Value, json};
use support::official::{app, bundle, publish};
use support::*;

const AUTO: Prefs = Prefs {
    channel: Channel::Canary,
    auto: true,
    check: true,
};
const ASK: Prefs = Prefs {
    auto: false,
    ..AUTO
};

const DATABASE: &str = "endue.database";
const ASTRONOMY: &str = "endue.astronomy";
const DOCKER: &str = "endue.docker";

/// What the desk holds, as the test gives it.
struct Holds(Vec<HeldApp>);

impl Held for Holds {
    fn held(&self) -> Vec<HeldApp> {
        self.0.clone()
    }
}

/// The installer's app `id`, holding one permission.
fn installer(id: &str) -> HeldApp {
    HeldApp {
        id: id.to_owned(),
        sha256: None,
        permissions: vec![json!({ "permission": "net:fetch", "hosts": [format!("{id}.test")] })],
    }
}

/// The official app `id` whose bundle has `digest`.
fn official(id: &str, digest: &str) -> HeldApp {
    HeldApp {
        sha256: Some(digest.to_owned()),
        ..installer(id)
    }
}

struct Desk {
    key: Key,
    origin: Arc<Origin>,
    updater: Updater,
    seen: Arc<Mutex<Vec<Status>>>,
    dir: std::path::PathBuf,
}

/// The listed entry of `id` and its bundle on the origin.
fn listed(origin: &Origin, id: &str) -> Value {
    let bytes = bundle(id);
    let entry = app(id, &bytes);
    origin.put(entry["url"].as_str().unwrap(), bytes);
    entry
}

/// The updater of a desk at `version` over `desk_dir`.
fn updater_at(desk_dir: &Path, key: &Key, origin: &Arc<Origin>, version: &str) -> Updater {
    let config = config(desk_dir, key, version);
    let installer = shared(Recorder::default());
    Updater::new(config, origin.clone(), installer, AUTO).unwrap()
}

/// A desk at 0.1.0 whose canary channel lists 0.2.0, whose `release.json` lists `apps` (none
/// without), told it holds `held` when given.
fn desk(tag: &str, apps: Option<Value>, held: Option<Vec<HeldApp>>) -> Desk {
    let (key, origin, dir) = (Key::new(), shared(Origin::default()), dir(tag));
    let row = origin.release(&key, "0.2.0", &[LINUX, MAC], "0.1.0");
    if let Some(apps) = apps {
        let url = list_url();
        let mut document: Value = serde_json::from_slice(&origin.get(&url).unwrap()).unwrap();
        document["desk"]["apps"] = apps;
        publish(
            &origin,
            &key,
            &url,
            serde_json::to_vec_pretty(&document).unwrap(),
        );
    }
    origin.index(&key, "canary", 1, vec![row]);
    origin.requests.lock().unwrap().clear();
    let updater = updater_at(&dir, &key, &origin, "0.1.0");
    if let Some(held) = held {
        updater.hold(Arc::new(Holds(held)));
    }
    let seen = Arc::new(Mutex::new(Vec::new()));
    let log = seen.clone();
    updater.listen(move |status| log.lock().unwrap().push(status.clone()));
    Desk {
        key,
        origin,
        updater,
        seen,
        dir,
    }
}

fn list_url() -> String {
    format!("{BASE}/releases/0.2.0/release.json")
}

/// The three apps 0.2.0 lists.
fn three(origin: &Origin) -> Value {
    json!({ DATABASE: listed(origin, DATABASE), ASTRONOMY: listed(origin, ASTRONOMY),
        DOCKER: listed(origin, DOCKER) })
}

fn bundle_name(id: &str) -> String {
    format!("{id}-{}.desk-app", sha256_hex(&bundle(id)))
}

fn bundle_url(apps: &Value, id: &str) -> String {
    apps[id]["url"].as_str().unwrap().to_owned()
}

/// The names in `dir`, sorted; none when it is not there.
fn names(dir: &Path) -> Vec<String> {
    let entries = fs::read_dir(dir).into_iter().flatten().flatten();
    let mut names: Vec<String> = entries
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

fn held_json(build: &Path) -> Value {
    serde_json::from_slice(&fs::read(build.join("held.json")).unwrap()).unwrap()
}

/// Download 0.2.0 once the check found it, as a person asks.
fn download(desk: &Desk) -> Status {
    assert_eq!(desk.updater.check_now(ASK).state, State::Available);
    desk.updater.download_now().unwrap()
}

fn downloads(desk: &Desk) -> Vec<String> {
    desk.origin.downloads.lock().unwrap().clone()
}

fn artifact_url() -> String {
    format!("{BASE}/releases/0.2.0/endue-desk_0.2.0_{LINUX}.bin")
}

/// Two held apps from the installer, three listed: the desk at 0.1.0 and 0.2.0's list.
fn two_held(tag: &str) -> (Desk, Value) {
    let origin = Origin::default();
    let apps = three(&origin);
    let held = vec![installer(DATABASE), installer(ASTRONOMY)];
    let desk = desk(tag, Some(apps.clone()), Some(held));
    for id in [DATABASE, ASTRONOMY, DOCKER] {
        desk.origin.put(&bundle_url(&apps, id), bundle(id));
    }
    (desk, apps)
}

#[test]
fn stages_the_bundles_of_the_listed_apps_this_desk_holds_with_the_build() {
    let (desk, apps) = two_held("carry-held");
    let status = download(&desk);
    assert_eq!(status.state, State::Staged, "{:?}", status.reason);
    // The list was read once, by the check.
    let asked = desk.origin.requests.lock().unwrap().clone();
    assert_eq!(asked.iter().filter(|u| **u == list_url()).count(), 1);
    let build = desk.dir.join("0.2.0");
    let carried = names(&build.join("apps"));
    assert_eq!(carried, [bundle_name(ASTRONOMY), bundle_name(DATABASE)]);
    for id in [DATABASE, ASTRONOMY] {
        let kept = fs::read(build.join("apps").join(bundle_name(id))).unwrap();
        assert_eq!(kept, bundle(id));
    }
    let list = desk.origin.get(&list_url()).unwrap();
    let signature = desk.origin.get(&format!("{}.sig", list_url())).unwrap();
    assert_eq!(fs::read(build.join("release.json")).unwrap(), list);
    assert_eq!(fs::read(build.join("release.json.sig")).unwrap(), signature);
    let place = fs::read_to_string(build.join("release.json.url")).unwrap();
    assert_eq!(place, list_url());
    let held = held_json(&build);
    assert_eq!(held["version"], "0.2.0");
    let named = json!([installer(ASTRONOMY), installer(DATABASE)]);
    assert_eq!(held["apps"], named);
    let fetched = downloads(&desk);
    assert!(!fetched.contains(&bundle_url(&apps, DOCKER)), "{fetched:?}");
    assert_eq!(
        fetched.len(),
        3,
        "the artifact and two bundles: {fetched:?}"
    );
}

#[test]
fn does_not_fetch_an_official_app_whose_digest_is_unchanged() {
    let origin = Origin::default();
    let apps = three(&origin);
    let digest = sha256_hex(&bundle(ASTRONOMY));
    let held = vec![official(ASTRONOMY, &digest)];
    let desk = desk("carry-same", Some(apps.clone()), Some(held));
    desk.origin
        .put(&bundle_url(&apps, ASTRONOMY), bundle(ASTRONOMY));
    assert_eq!(download(&desk).state, State::Staged);
    assert_eq!(downloads(&desk), [artifact_url()]);
    let build = desk.dir.join("0.2.0");
    assert!(names(&build.join("apps")).is_empty());
    assert_eq!(
        held_json(&build)["apps"],
        json!([official(ASTRONOMY, &digest)])
    );
    assert!(build.join("release.json").is_file());
}

#[test]
fn fetches_an_official_app_whose_digest_changed() {
    let origin = Origin::default();
    let apps = three(&origin);
    let held = vec![official(ASTRONOMY, &"0".repeat(64))];
    let desk = desk("carry-changed", Some(apps.clone()), Some(held));
    desk.origin
        .put(&bundle_url(&apps, ASTRONOMY), bundle(ASTRONOMY));
    assert_eq!(download(&desk).state, State::Staged);
    assert_eq!(
        downloads(&desk),
        [artifact_url(), bundle_url(&apps, ASTRONOMY)]
    );
    let build = desk.dir.join("0.2.0");
    assert_eq!(names(&build.join("apps")), [bundle_name(ASTRONOMY)]);
}

/// The build is not staged, the reason names `id`, and nothing of it is on disk.
fn refused_for(desk: &Desk, status: &Status, id: &str) {
    assert_eq!(status.state, State::Failed);
    assert!(!status.staged);
    let reason = status.reason.clone().unwrap_or_default();
    assert!(reason.contains(id), "{reason}");
    assert!(!desk.dir.join("staged.json").exists());
    assert!(
        !desk.dir.join("0.2.0").exists(),
        "{:?}",
        names(&desk.dir.join("0.2.0"))
    );
}

#[test]
fn a_bundle_that_fails_leaves_the_build_unstaged() {
    let (desk, apps) = two_held("carry-fails");
    desk.origin.remove(&bundle_url(&apps, DATABASE));
    let status = desk.updater.check_now(AUTO);
    refused_for(&desk, &status, DATABASE);
    desk.origin
        .put(&bundle_url(&apps, DATABASE), bundle(DATABASE));
    let status = desk.updater.check_now(AUTO);
    assert_eq!(status.state, State::Staged, "{:?}", status.reason);
    assert_eq!(names(&desk.dir.join("0.2.0/apps")).len(), 2);
}

/// How a case spoils a bundle.
type Spoil = dyn Fn(Vec<u8>) -> Vec<u8>;

#[test]
fn a_bundle_whose_digest_or_size_differs_is_refused() {
    let flipped = |mut bytes: Vec<u8>| {
        bytes[3] ^= 0x20;
        bytes
    };
    let longer = |mut bytes: Vec<u8>| {
        bytes.push(b'x');
        bytes
    };
    let shorter = |mut bytes: Vec<u8>| {
        bytes.pop();
        bytes
    };
    let spoils: [(&str, &Spoil); 3] =
        [("digest", &flipped), ("long", &longer), ("short", &shorter)];
    for (tag, spoil) in spoils {
        let (desk, apps) = two_held(&format!("carry-spoiled-{tag}"));
        desk.origin
            .put(&bundle_url(&apps, ASTRONOMY), spoil(bundle(ASTRONOMY)));
        let status = desk.updater.check_now(AUTO);
        refused_for(&desk, &status, ASTRONOMY);
    }
}

#[test]
fn counts_the_bundles_in_the_progress() {
    let (desk, _) = two_held("carry-progress");
    assert_eq!(desk.updater.check_now(AUTO).state, State::Staged);
    let size = |bytes: Vec<u8>| u64::try_from(bytes.len()).unwrap();
    let total = size(artifact("0.2.0", LINUX)) + size(bundle(DATABASE)) + size(bundle(ASTRONOMY));
    let progress: Vec<(Option<u64>, Option<u64>)> = desk
        .seen
        .lock()
        .unwrap()
        .iter()
        .filter(|s| s.state == State::Downloading)
        .map(|s| (s.received, s.total))
        .collect();
    assert_eq!(progress.first(), Some(&(Some(0), Some(total))));
    assert_eq!(progress.last(), Some(&(Some(total), Some(total))));
    assert!(progress.iter().all(|p| p.1 == Some(total)));
    assert!(progress.windows(2).all(|w| w[0].0 < w[1].0), "{progress:?}");
}

#[test]
fn keeps_the_running_build_s_carried_files_after_the_restart() {
    let (desk, _) = two_held("carry-restart");
    let status = desk.updater.check_now(AUTO);
    let file = status.release.unwrap().file;
    let older = desk.dir.join("0.1.0");
    fs::create_dir_all(older.join("apps")).unwrap();
    fs::write(older.join("held.json"), "{}").unwrap();
    // The desk restarted into 0.2.0, and its check finds nothing newer.
    let updater = updater_at(&desk.dir, &desk.key, &desk.origin, "0.2.0");
    updater.hold(Arc::new(Holds(vec![installer(DATABASE)])));
    assert_eq!(updater.check_now(AUTO).state, State::UpToDate);
    let build = desk.dir.join("0.2.0");
    let carried = [
        "apps",
        "held.json",
        "release.json",
        "release.json.sig",
        "release.json.url",
    ];
    assert_eq!(names(&build), carried);
    assert_eq!(names(&build.join("apps")).len(), 2);
    assert!(!build.join(file).exists());
    assert!(!desk.dir.join("staged.json").exists());
    assert!(!older.exists());
    // A third start of 0.2.0 leaves them too.
    updater_at(&desk.dir, &desk.key, &desk.origin, "0.2.0");
    assert_eq!(names(&build), carried);
}

#[test]
fn a_release_json_without_apps_stages_as_before() {
    let desk = desk("carry-none", None, Some(vec![installer(DATABASE)]));
    assert_eq!(download(&desk).state, State::Staged);
    assert_eq!(downloads(&desk), [artifact_url()]);
    let build = desk.dir.join("0.2.0");
    assert_eq!(names(&build).len(), 1, "{:?}", names(&build));
}

#[test]
fn an_updater_nobody_told_holds_nothing() {
    let origin = Origin::default();
    let apps = three(&origin);
    let desk = desk("carry-untold", Some(apps.clone()), None);
    for id in [DATABASE, ASTRONOMY, DOCKER] {
        desk.origin.put(&bundle_url(&apps, id), bundle(id));
    }
    assert_eq!(download(&desk).state, State::Staged);
    assert_eq!(downloads(&desk), [artifact_url()]);
    assert_eq!(names(&desk.dir.join("0.2.0")).len(), 1);
}
