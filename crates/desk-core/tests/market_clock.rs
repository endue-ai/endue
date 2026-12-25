//! Signed market lists dated ahead of this computer's clock (#1955, ADR 0915): an index or a
//! withdrawn list signed more than a day ahead is refused with words that name both times and the
//! computer's clock, while the copy read before serves; a time kept earlier that is that far ahead
//! is let go, so it cannot lock out the market's genuine lists. The clock is the test's.

#[path = "common/signed_market.rs"]
mod signed_market;
mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

use desk_core::Core;
use serde_json::{Value, json};
use signed_market::*;
use support::{Hand, home};

const CLOCK: &str = "market.clock";
/// 2027-01-01T00:00:00Z, the test's now.
const NOW: u64 = 1_798_761_600;
const DAY: u64 = 86_400;

fn none() -> Value {
    json!([])
}

/// A desk whose clock says `NOW`.
fn clocked(tag: &str) -> (PathBuf, Web, Key, Core) {
    let (home, web, key) = (home(tag), Web::default(), Key::new());
    let clock = Arc::new(Hand::new(UNIX_EPOCH + Duration::from_secs(NOW)));
    let core = desk(&home, &web, &key).with_clock(clock);
    (home, web, key, core)
}

fn problems(listed: &Value) -> String {
    listed["problems"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|p| p["message"].as_str().unwrap_or_default().to_owned())
        .collect::<Vec<_>>()
        .join("\n")
}

fn version_listed(listed: &Value, id: &str) -> Option<String> {
    let entries = listed["entries"].as_array()?;
    let found = entries.iter().find(|e| e["entry"]["id"] == id)?;
    found["entry"]["version"].as_str().map(str::to_owned)
}

fn seen_file(home: &Path) -> PathBuf {
    market_dir(home).join(".market/signed/seen.json")
}

fn seen(home: &Path) -> Value {
    serde_json::from_slice(&fs::read(seen_file(home)).unwrap()).unwrap()
}

#[test]
fn an_index_signed_days_ahead_is_refused_naming_the_clock_and_the_copy_read_before_serves() {
    let (home, web, key, core) = clocked("clock-ahead");
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], NOW - 100);
    assert_eq!(
        version_listed(&list(&core), CLOCK).as_deref(),
        Some("1.0.0")
    );
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", none())], NOW + 2 * DAY);
    let listed = list(&core);
    let said = problems(&listed);
    for words in [
        "2027-01-03T00:00:00Z",
        "2027-01-01T00:00:00Z",
        "ahead of this computer's clock",
        "check this computer's date and time",
        "the copy read before serves",
    ] {
        assert!(said.contains(words), "{words:?} not in {said}");
    }
    assert_eq!(version_listed(&listed, CLOCK).as_deref(), Some("1.0.0"));
    assert_eq!(seen(&home)[INDEX], NOW - 100, "the time kept is not raised");
}

#[test]
fn a_list_signed_minutes_ahead_reads() {
    let (home, web, key, core) = clocked("clock-minutes");
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], NOW + 300);
    let listed = list(&core);
    assert_eq!(problems(&listed), "");
    assert_eq!(version_listed(&listed, CLOCK).as_deref(), Some("1.0.0"));
    assert_eq!(seen(&home)[INDEX], NOW + 300);
}

#[test]
fn with_no_copy_read_before_the_market_lists_nothing_and_says_why() {
    let (_home, web, key, core) = clocked("clock-first");
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], NOW + 2 * DAY);
    let listed = list(&core);
    assert!(version_listed(&listed, CLOCK).is_none(), "{listed}");
    let said = problems(&listed);
    assert!(
        said.contains("check this computer's date and time"),
        "{said}"
    );
    assert!(!said.contains("the copy read before"), "{said}");
}

#[test]
fn a_withdrawn_list_signed_days_ahead_is_refused_too() {
    let (home, web, key, core) = clocked("clock-withdrawn");
    let shas = publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], NOW - 100);
    install(&core, CLOCK).unwrap();
    let sha = shas[&format!("{CLOCK}@1.0.0")].clone();
    withdraw(
        &web,
        &key,
        &[(CLOCK, "1.0.0", &sha, "broken")],
        NOW + 2 * DAY,
    );
    let listed = list(&core);
    let said = problems(&listed);
    assert!(said.contains("withdrawn list"), "{said}");
    assert!(said.contains("ahead of this computer's clock"), "{said}");
    // The list read before (empty) serves: nothing is turned off by a list dated ahead.
    assert!(app(&core, CLOCK).unwrap().enabled);
    assert_eq!(seen(&home)[WITHDRAWN], NOW - 100);
}

#[test]
fn a_far_time_kept_earlier_does_not_lock_out_a_genuine_list() {
    let (home, web, key, core) = clocked("clock-kept-far");
    publish(&web, &key, &[Listed(CLOCK, "1.0.0", none())], NOW - 100);
    list(&core);
    // As a desk before this change kept it from a list dated ten years ahead.
    let far = NOW + 3650 * DAY;
    let kept = json!({ INDEX: far, WITHDRAWN: far });
    fs::write(seen_file(&home), serde_json::to_vec(&kept).unwrap()).unwrap();
    publish(&web, &key, &[Listed(CLOCK, "1.1.0", none())], NOW - 50);
    let listed = list(&core);
    assert_eq!(problems(&listed), "");
    assert_eq!(version_listed(&listed, CLOCK).as_deref(), Some("1.1.0"));
    assert_eq!(
        seen(&home)[INDEX],
        NOW - 50,
        "the genuine list's time replaces it"
    );
    assert_eq!(seen(&home)[WITHDRAWN], NOW - 50);
}
