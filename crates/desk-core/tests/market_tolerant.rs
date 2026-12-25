//! A market's index read entry by entry (#1987, ADR 0934): fields the desk does not know, on the
//! index or an entry, are ignored; an entry it cannot read is left out alone and named in
//! `problems`; an entry whose `needs` names a field the desk does not read is left out too. The
//! format, the size limit, a signed market's signature and every entry's digest stay as strict as
//! before. Both formats: the app market's `entries` and the theme market's `themes`. The network
//! is a map the test gives.

#[path = "common/official.rs"]
mod official;
#[path = "common/official_desk.rs"]
mod official_desk;
mod support;

use desk_core::Core;
use desk_update::verify::sha256_hex;
use official::*;
use official_desk::*;
use serde_json::{Value, json};
use support::{call, grant, home};

const THEMES: &str = "https://looks.market.test/index.json";
const BOARD: &str = "acme.board";

/// A view of the second market, its bundle on the network.
fn view(net: &Net, id: &str) -> Value {
    let bytes = bundle(view_manifest(id, "1.0.0", json!([])), &[]);
    let url = format!("https://market.acme.test/{id}.desk-app");
    net.put(&url, bytes.clone());
    market_entry(id, "view", &url, &bytes, json!([]))
}

/// Put `index` on the second market as it is.
fn put_acme(net: &Net, index: &Value) {
    net.put(ACME, serde_json::to_vec(index).unwrap());
}

fn acme_index(entries: Vec<Value>) -> Value {
    json!({ "format": "desk-market-index/1", "entries": entries })
}

/// A desk reading the second market only.
fn acme_desk(tag: &str) -> (Core, Net) {
    let (home, net) = (home(tag), Net::default());
    (
        desk(&home, &net, None, &MarketKey::new(), json!([ACME])),
        net,
    )
}

/// The messages `problems` holds for `market`.
fn problems_of(listed: &Value, market: &str) -> Vec<String> {
    let problems = listed["problems"].as_array().unwrap();
    let mine = problems.iter().filter(|p| p["market"] == market);
    mine.map(|p| p["message"].as_str().unwrap().to_owned())
        .collect()
}

#[test]
fn fields_the_desk_does_not_know_are_ignored_on_the_index_and_its_entries() {
    let (core, net) = acme_desk("tolerant-unknown");
    let mut board = view(&net, BOARD);
    board["rating"] = json!(4.5);
    board["screenshots"] = json!([{ "url": "board.png", "alt": "A board" }]);
    let mut index = acme_index(vec![board, view(&net, "acme.week")]);
    index["generated"] = json!("2026-12-24T00:00:00Z");
    index["mirrors"] = json!(["https://mirror.acme.test/"]);
    put_acme(&net, &index);
    let listed = list(&core);
    assert_eq!(listed["problems"], json!([]), "{listed}");
    assert_eq!(ids(&listed), [BOARD, "acme.week"]);
    let entry = &listed["entries"][0]["entry"];
    assert_eq!(entry.get("rating"), None, "{entry}");
    assert_eq!(entry.get("screenshots"), None, "{entry}");
}

#[test]
fn a_signed_market_ignores_them_too_and_keeps_its_signature() {
    let (home, net, key) = (home("tolerant-signed"), Net::default(), MarketKey::new());
    let core = desk(&home, &net, None, &key, json!([SIGNED_INDEX]));
    let bytes = app_bundle("acme.tracker", "1.0.0", json!([]), 0);
    let url = "https://apps.market.test/tracker.desk-app";
    let mut entry = market_entry("acme.tracker", "app", url, &bytes, json!([]));
    entry["pricing"] = json!({ "plan": "free" });
    net.put(url, bytes);
    publish_signed(&net, &key, json!([entry]));
    let listed = list(&core);
    assert_eq!(listed["problems"], json!([]), "{listed}");
    assert_eq!(ids(&listed), ["acme.tracker"]);
    assert_eq!(listed["entries"][0]["signer"], "market");

    // The same bytes with one letter changed no longer match their signature: nothing is listed
    // from them, and the market says why.
    let at = format!("{SIGNED}index.json");
    let index = json!({ "format": "desk-market-index/1", "entries": [entry], "pricing": "x" });
    let signed = serde_json::to_vec(&index).unwrap();
    let mut changed = signed.clone();
    changed.push(b' ');
    net.put(&format!("{at}.minisig"), key.sign(&signed, "index.json"));
    net.put(&at, changed);
    let fresh = desk(
        &support::home("tolerant-signed-2"),
        &net,
        None,
        &key,
        json!([SIGNED_INDEX]),
    );
    let listed = list(&fresh);
    assert_eq!(ids(&listed), Vec::<String>::new(), "{listed}");
    assert_eq!(problems_of(&listed, SIGNED_INDEX).len(), 1, "{listed}");
}

#[test]
fn an_entry_the_desk_cannot_read_is_left_out_alone_and_named() {
    let (core, net) = acme_desk("tolerant-unreadable");
    let good = view(&net, "acme.week");
    let mut short = view(&net, "acme.short");
    short["sha256"] = json!("abc123");
    let mut plain = view(&net, "acme.plain");
    plain["url"] = json!("http://market.acme.test/plain.desk-app");
    let mut widget = view(&net, "acme.widget");
    widget["kind"] = json!("widget");
    let mut beam = view(&net, "acme.beam");
    beam["permissions"] = json!([{ "permission": "teleport:now" }]);
    let mut nameless = view(&net, "acme.nameless");
    nameless.as_object_mut().unwrap().remove("publisher");
    let entries = vec![
        view(&net, BOARD),
        short,
        plain,
        json!(42),
        widget,
        good,
        beam,
        nameless,
    ];
    put_acme(&net, &acme_index(entries));
    let listed = list(&core);
    assert_eq!(ids(&listed), [BOARD, "acme.week"], "{listed}");
    let said = problems_of(&listed, ACME);
    assert_eq!(said.len(), 6, "{said:#?}");
    let named = [
        "acme.short",
        "acme.plain",
        "entry 4",
        "acme.widget",
        "acme.beam",
        "acme.nameless",
    ];
    for (message, name) in said.iter().zip(named) {
        assert!(message.starts_with(name), "{message} names {name}");
        assert!(message.contains("left out"), "{message}");
    }
    assert!(said[0].contains("/sha256"), "{}", said[0]);
    assert!(said[1].contains("/url"), "{}", said[1]);
}

#[test]
fn a_market_of_many_unreadable_entries_names_twenty_and_counts_the_rest() {
    let (core, net) = acme_desk("tolerant-many");
    let mut entries = vec![view(&net, BOARD)];
    entries.extend((0..30).map(|n| json!(n)));
    put_acme(&net, &acme_index(entries));
    let listed = list(&core);
    assert_eq!(ids(&listed), [BOARD], "{listed}");
    let said = problems_of(&listed, ACME);
    assert_eq!(said.len(), 21, "{said:#?}");
    assert!(said[0].starts_with("entry 2 is left out"), "{}", said[0]);
    assert!(said[19].starts_with("entry 21 is left out"), "{}", said[19]);
    assert_eq!(said[20], "10 more entries are left out");
}

#[test]
fn an_entry_whose_needs_the_desk_does_not_read_is_left_out() {
    let (core, net) = acme_desk("tolerant-needs");
    let mut hologram = view(&net, "acme.hologram");
    hologram["needs"] = json!(["hologram"]);
    hologram["hologram"] = json!({ "depth": 3 });
    let mut known = view(&net, "acme.known");
    known["needs"] = json!(["permissions", "sha256"]);
    let entries = vec![view(&net, BOARD), hologram, known];
    put_acme(&net, &acme_index(entries));
    let listed = list(&core);
    assert_eq!(ids(&listed), [BOARD, "acme.known"], "{listed}");
    let said = problems_of(&listed, ACME);
    assert_eq!(said.len(), 1, "{said:#?}");
    assert!(said[0].starts_with("acme.hologram"), "{}", said[0]);
    assert!(said[0].contains("needs hologram"), "{}", said[0]);
    let entry = &listed["entries"][1]["entry"];
    assert_eq!(entry["needs"], json!(["permissions", "sha256"]), "{entry}");
}

#[test]
fn the_format_the_limit_and_the_document_still_answer_for_the_whole_market() {
    let (core, net) = acme_desk("tolerant-strict");
    let board = view(&net, BOARD);
    let cases = [
        (
            "format",
            json!({ "format": "desk-market-index/2", "entries": [board.clone()] }),
        ),
        ("entries", acme_index(vec![board.clone(); 1001])),
        ("no entries", json!({ "format": "desk-market-index/1" })),
        ("an array", json!([board.clone()])),
    ];
    for (tag, index) in cases {
        put_acme(&net, &index);
        let listed = list(&core);
        assert_eq!(ids(&listed), Vec::<String>::new(), "{tag}: {listed}");
        let said = problems_of(&listed, ACME);
        assert_eq!(said.len(), 1, "{tag}: {said:#?}");
        assert!(
            said[0].starts_with("not a market index"),
            "{tag}: {}",
            said[0]
        );
    }
    net.put(ACME, b"<html>not an index</html>".to_vec());
    let said = problems_of(&list(&core), ACME);
    assert!(said[0].starts_with("not a market index"), "{}", said[0]);
}

#[test]
fn an_entry_listed_without_its_unknown_fields_installs_only_the_bundle_it_names() {
    let (core, net) = acme_desk("tolerant-install");
    let mut board = view(&net, BOARD);
    let other = bundle(
        view_manifest(BOARD, "1.0.0", json!([])),
        &[("x".into(), "y".into())],
    );
    let mirror = "https://mirror.acme.test/board.desk-app";
    net.put(mirror, other.clone());
    board["mirror"] = json!({ "url": mirror, "sha256": sha256_hex(&other) });
    let mut wrong = view(&net, "acme.wrong");
    wrong["sha256"] = json!(sha256_hex(b"other bytes"));
    put_acme(&net, &acme_index(vec![board, wrong]));
    assert_eq!(ids(&list(&core)), [BOARD, "acme.wrong"]);
    install(&core, BOARD, json!([]), Some(ACME)).unwrap();
    assert_eq!(installed(&core, BOARD).as_deref(), Some("1.0.0"));
    assert!(
        !net.fetched().iter().any(|url| url == mirror),
        "{:?}",
        net.fetched()
    );
    let refusal = install(&core, "acme.wrong", json!([]), Some(ACME)).unwrap_err();
    assert!(refusal.message.contains("sha256"), "{}", refusal.message);
    assert_eq!(installed(&core, "acme.wrong"), None);
}

/// A theme market entry for `id`, its bundle on the network.
fn look(net: &Net, id: &str) -> Value {
    let manifest = json!({
        "id": id, "name": id, "version": "1.0.0", "kind": "theme",
        "theme": { "author": "Acme", "license": "MIT",
            "light": { "colors": { "background": "#f7f3ea", "primary": "#8a4b2a" } },
            "dark": { "colors": { "background": "#15130f", "primary": "#8a4b2a" } } }
    });
    let bundle = json!({ "format": "desk-theme/1", "manifest": manifest, "files": {} });
    let bytes = serde_json::to_vec(&bundle).unwrap();
    let url = format!("https://looks.market.test/{id}.desk-theme");
    net.put(&url, bytes.clone());
    json!({ "id": id, "name": id, "version": "1.0.0", "author": "Acme", "license": "MIT",
        "preview": ["#f7f3ea", "#8a4b2a"], "url": url, "sha256": sha256_hex(&bytes),
        "size": bytes.len() })
}

#[test]
fn a_theme_market_reads_its_themes_the_same_way() {
    let (home, net) = (home("tolerant-themes"), Net::default());
    let core = desk(&home, &net, None, &MarketKey::new(), json!([]));
    grant(&core, RUNTIME, json!({ "permission": "theme:manage" }));
    let params = json!({ "key": "theme.markets", "value": [THEMES] });
    call(&core, RUNTIME, "settings.set", params).unwrap();
    let mut dusk = look(&net, "market.dusk");
    dusk["palette"] = json!({ "accent": "#8a4b2a" });
    let mut short = look(&net, "market.short");
    short["sha256"] = json!("abc");
    let mut glow = look(&net, "market.glow");
    glow["needs"] = json!(["glow"]);
    let themes = vec![dusk, short, look(&net, "market.tide"), glow];
    let index = json!({ "format": "desk-theme-index/1", "themes": themes, "curator": "Acme" });
    net.put(THEMES, serde_json::to_vec(&index).unwrap());

    let listed = list(&core);
    assert_eq!(ids(&listed), ["market.dusk", "market.tide"], "{listed}");
    let said = problems_of(&listed, THEMES);
    assert_eq!(said.len(), 2, "{said:#?}");
    assert!(
        said[0].starts_with("market.short") && said[0].contains("/sha256"),
        "{}",
        said[0]
    );
    assert!(
        said[1].starts_with("market.glow") && said[1].contains("needs glow"),
        "{}",
        said[1]
    );

    let scope = json!({ "scope": { "permission": "theme:manage" } });
    let looks = call(&core, RUNTIME, "theme.market.list", scope).unwrap();
    let found: Vec<&str> = looks["themes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["theme"]["id"].as_str().unwrap())
        .collect();
    assert_eq!(found, ["market.dusk", "market.tide"], "{looks}");
    assert_eq!(looks["themes"][0]["theme"].get("palette"), None);
    assert_eq!(looks["problems"].as_array().unwrap().len(), 2, "{looks}");

    let other = json!({ "format": "desk-theme-index/2", "themes": [] });
    net.put(THEMES, serde_json::to_vec(&other).unwrap());
    let said = problems_of(&list(&core), THEMES);
    assert_eq!(said.len(), 1, "{said:#?}");
    assert!(said[0].starts_with("not a theme index"), "{}", said[0]);
}
