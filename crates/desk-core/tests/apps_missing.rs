//! An app missing at a start (#2047, ADR 0963): one the previous run's apps.lock held that a start
//! lacks is kept in `apps.missing.json` beside the lock, with its line and the start that first
//! lacked it, and `app.list` answers it as `missing` until a start holds it again, an install
//! takes it in, or 90 days have passed. The lock keeps its format. The clock is the test's.

mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

use desk_core::Core;
use serde_json::{Value, json};
use support::{Hand, app_manage, call, grant, home, roots};

const ALPHA: &str = "desk.alpha";
const BETA: &str = "example.beta";
/// 2027-01-01T00:00:00Z.
const START: u64 = 1_798_761_600;
const DAY: u64 = 24 * 60 * 60;

fn app(parent: &Path, folder: &str, id: &str) -> PathBuf {
    let dir = parent.join(folder);
    fs::create_dir_all(dir.join("ui")).unwrap();
    let manifest = json!({ "id": id, "version": "1.0.0", "kind": "ui", "entry": "ui/index.html" });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    fs::write(dir.join("ui/index.html"), format!("<p>{id}</p>")).unwrap();
    dir
}

/// A start of the desk over `home` on day `day`, installing the installer's Alpha and, when
/// `beta`, the folder app Beta, as the boot does: under one hold, then the lock is written.
fn start(home: &Path, day: u64, beta: bool) -> Arc<Core> {
    let hand = Arc::new(Hand::new(
        UNIX_EPOCH + Duration::from_secs(START + day * DAY),
    ));
    let core = Core::new(roots(home))
        .with_app_store(home.join(".data/apps.json"))
        .with_clock(hand)
        .with_lock_file(home.join(".desk/apps.lock"));
    grant(&core, "desk", app_manage());
    let core = Arc::new(core);
    let alpha = app(&home.join("app"), "alpha", ALPHA);
    let folder = app(&home.join("apps"), "beta", BETA);
    core.install_at_start(move |core| {
        core.install_app(&alpha, true);
        if beta {
            core.install_app(&folder, false);
        }
    })
    .join()
    .unwrap();
    core
}

fn listed(core: &Core) -> Value {
    call(core, "desk", "app.list", json!({ "scope": app_manage() })).unwrap()
}

/// app.list's `missing`, as (id, since), empty when absent.
fn missing(core: &Core) -> Vec<(String, String)> {
    let listed = listed(core);
    let Some(missing) = listed.get("missing") else {
        return Vec::new();
    };
    let apps = missing.as_array().unwrap().iter();
    apps.map(|m| {
        assert!(m.get("removed").is_none(), "{m}");
        let id = m["id"].as_str().unwrap().to_owned();
        (id, m["since"].as_str().unwrap().to_owned())
    })
    .collect()
}

fn kept_file(home: &Path) -> PathBuf {
    home.join(".desk/apps.missing.json")
}

fn locked(home: &Path) -> String {
    fs::read_to_string(home.join(".desk/apps.lock")).unwrap()
}

#[test]
fn an_app_a_start_lacks_is_kept_with_the_day_it_went_missing_until_a_start_holds_it() {
    let home = home("missing-kept");
    let first = start(&home, 0, true);
    assert!(missing(&first).is_empty(), "{}", listed(&first));
    assert!(!kept_file(&home).exists());
    let line = locked(&home)
        .lines()
        .find(|l| l.contains(BETA))
        .map(str::to_owned);
    drop(first);

    let second = start(&home, 1, false);
    let since = "2027-01-02T00:00:00Z".to_owned();
    assert_eq!(missing(&second), vec![(BETA.to_owned(), since.clone())]);
    assert!(
        !locked(&home).contains(BETA),
        "the lock names what it holds"
    );
    let kept: Value = serde_json::from_slice(&fs::read(kept_file(&home)).unwrap()).unwrap();
    assert_eq!(kept["version"], 0, "{kept}");
    let apps = kept["apps"].as_array().unwrap();
    assert_eq!(apps.len(), 1, "{kept}");
    assert_eq!(apps[0]["line"]["id"], BETA, "its lock line: {kept}");
    assert_eq!(apps[0]["line"]["source"], "folder:~/apps/beta", "{kept}");
    assert!(line.is_some_and(|l| l.contains(apps[0]["line"]["sha256"].as_str().unwrap())));
    drop(second);

    // A later start without it keeps the day it first went missing.
    let third = start(&home, 10, false);
    assert_eq!(missing(&third), vec![(BETA.to_owned(), since)]);
    drop(third);

    // The start that holds it again lets it go.
    let back = start(&home, 11, true);
    assert!(missing(&back).is_empty(), "{}", listed(&back));
    assert!(!kept_file(&home).exists(), "nothing left to keep");
    assert!(locked(&home).contains(BETA));
}

#[test]
fn ninety_days_after_it_went_missing_it_goes() {
    let home = home("missing-ninety");
    drop(start(&home, 0, true));
    drop(start(&home, 2, false));
    let before = start(&home, 91, false);
    assert_eq!(missing(&before).len(), 1, "89 days: {}", listed(&before));
    drop(before);
    let gone = start(&home, 92, false);
    assert!(missing(&gone).is_empty(), "90 days: {}", listed(&gone));
    assert!(!kept_file(&home).exists());
    drop(gone);
    // Gone for good: a later start does not find it again.
    let later = start(&home, 93, false);
    assert!(missing(&later).is_empty(), "{}", listed(&later));
}

#[test]
fn an_install_during_the_run_takes_it_in_and_the_persons_removal_is_not_missing() {
    let home = home("missing-install");
    drop(start(&home, 0, true));
    let second = start(&home, 1, false);
    assert_eq!(missing(&second).len(), 1);
    second.install_app(&home.join("apps/beta"), false);
    assert!(missing(&second).is_empty(), "{}", listed(&second));
    assert!(!kept_file(&home).exists(), "the file follows");
    // The person removes it: the next start does not count it missing.
    assert!(second.remove_app(BETA));
    assert!(missing(&second).is_empty());
    drop(second);
    let third = start(&home, 2, false);
    assert!(missing(&third).is_empty(), "{}", listed(&third));
}

#[test]
fn a_file_beside_the_lock_that_does_not_read_counts_as_none() {
    let home = home("missing-broken");
    drop(start(&home, 0, true));
    fs::create_dir_all(home.join(".desk")).unwrap();
    let odd = [
        "{ not json",
        r#"{"version":1,"apps":[]}"#,
        r#"{"version":0,"apps":3}"#,
        r#"{"version":0,"apps":[{"line":{"id":"Not An Id","version":"1","source":"builtin","sha256":"0","enabled":true},"since":0}]}"#,
    ];
    for (n, text) in odd.iter().enumerate() {
        fs::write(kept_file(&home), text).unwrap();
        let core = start(&home, 1, true);
        assert!(missing(&core).is_empty(), "{n}: {}", listed(&core));
    }
    // Beta held, the file still odd: a start without Beta works it out from the lock alone.
    fs::write(kept_file(&home), "{ not json").unwrap();
    let core = start(&home, 3, false);
    let since = "2027-01-04T00:00:00Z".to_owned();
    assert_eq!(missing(&core), vec![(BETA.to_owned(), since)]);
}
