//! What changed in a version, in the market's words (#1981, ADR 0933): a market entry's optional
//! `notes`, signed with its index. market.list carries them only for a signed market's entry, as
//! plain text: control and direction characters taken out, blank notes none. The endue index, an
//! unsigned index and the desk's own release list carry none. Keys are made for the run; the network
//! is a map the test gives.

#[path = "common/official.rs"]
mod official;
#[path = "common/official_desk.rs"]
mod official_desk;
mod support;

use official::*;
use official_desk::*;
use serde_json::{Value, json};
use support::home;

/// The endue index of these desks (`with_endue_market` in `official_desk`).
const ENDUE_INDEX: &str = "https://market.endue.test/market/index.json";
const TRACKER: &str = "acme.tracker";
const TRACKER_URL: &str = "https://apps.market.test/tracker.desk-app";

/// The listing `market.list` answered for `id`.
fn listing<'a>(listed: &'a Value, id: &str) -> &'a Value {
    let entries = listed["entries"].as_array().unwrap();
    let found = entries.iter().find(|e| e["entry"]["id"] == id);
    found.unwrap_or_else(|| panic!("{id} is not listed: {listed}"))
}

/// The tracker's listing on a desk reading the signed market only, its entry carrying `notes`.
fn signed_with(tag: &str, notes: &str) -> Value {
    let (home, net, key) = (home(tag), Net::default(), MarketKey::new());
    let core = desk(&home, &net, None, &key, json!([SIGNED_INDEX]));
    let bytes = app_bundle(TRACKER, "1.0.0", json!([]), 0);
    let mut entry = market_entry(TRACKER, "app", TRACKER_URL, &bytes, json!([]));
    entry["notes"] = json!(notes);
    net.put(TRACKER_URL, bytes);
    publish_signed(&net, &key, json!([entry]));
    let listed = list(&core);
    assert_eq!(listed["problems"], json!([]), "{listed}");
    listing(&listed, TRACKER).clone()
}

#[test]
fn a_signed_markets_notes_are_listed_with_its_entry() {
    let notes = "Moves a ticket from its card.\nThe board keeps its filters after a restart.";
    let found = signed_with("notes-signed", notes);
    assert_eq!(found["signer"], "market", "{found}");
    assert_eq!(found["entry"]["notes"], notes, "{found}");
}

#[test]
fn notes_are_plain_text_without_control_or_direction_characters() {
    let notes =
        "Faster \u{202e}sync\u{202c}.\u{0007}\r\n\tNew: \u{2066}boards\u{2069}\u{200f}.\u{9b}";
    let found = signed_with("notes-clean", notes);
    assert_eq!(
        found["entry"]["notes"], "Faster sync.\n\tNew: boards.",
        "{found}"
    );
}

#[test]
fn a_thousand_characters_are_kept_whole() {
    let notes = "가".repeat(1000);
    let found = signed_with("notes-long", &notes);
    assert_eq!(found["entry"]["notes"], json!(notes));
}

#[test]
fn blank_notes_are_none() {
    for (tag, notes) in [
        ("notes-blank", "  \n\t "),
        ("notes-controls", "\u{202e}\u{0007}"),
    ] {
        let found = signed_with(tag, notes);
        assert_eq!(found["entry"].get("notes"), None, "{tag}: {found}");
    }
}

#[test]
fn the_endue_index_and_an_unsigned_index_list_no_notes() {
    let (home, net) = (home("notes-unsigned"), Net::default());
    let core = desk(
        &home,
        &net,
        None,
        &MarketKey::new(),
        json!([ENDUE_INDEX, ACME]),
    );
    let bytes = bundle(view_manifest("market.week-test", "1.0.0", json!([])), &[]);
    let url = "https://market.endue.test/market/week.desk-app";
    let mut endue = market_entry("market.week-test", "view", url, &bytes, json!([]));
    endue["notes"] = json!("A week view.");
    let index = json!({ "format": "desk-market-index/1", "entries": [endue] });
    net.put(ENDUE_INDEX, serde_json::to_vec(&index).unwrap());
    let other = bundle(view_manifest("acme.month", "1.0.0", json!([])), &[]);
    let other_url = "https://market.acme.test/month.desk-app";
    let mut acme = market_entry("acme.month", "view", other_url, &other, json!([]));
    acme["notes"] = json!("A month view.");
    net.put(other_url, other);
    publish_acme(&net, vec![acme]);
    let listed = list(&core);
    assert_eq!(listed["problems"], json!([]), "{listed}");
    for id in ["market.week-test", "acme.month"] {
        let found = listing(&listed, id);
        assert_eq!(found["entry"].get("notes"), None, "{id}: {found}");
    }
}

#[test]
fn the_desks_release_list_carries_no_notes() {
    let (home, net, key) = (home("notes-release"), Net::default(), UpdaterKey::new());
    let core = official_desk(&home, &net, &key);
    let bytes = app_bundle(ASTRO, "1.2.0", asks(), 0);
    let entry = listed(&net, ASTRO, "1.2.0", "app", asks(), bytes);
    publish(&net, &key, release(VERSION, Some(json!({ ASTRO: entry }))));
    publish_acme(&net, vec![]);
    let listed = list(&core);
    let astro = listing(&listed, ASTRO);
    assert_eq!(astro["signer"], "release", "{astro}");
    assert_eq!(astro["entry"].get("notes"), None, "{astro}");
}
