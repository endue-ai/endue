//! Finding what the markets offer by what it can do (#1957, ADR 0916): market.search ranks every
//! entry market.list gives by its words and its commands' words, with the scoring the official apps
//! use. An official app is met on the catalog's titles in every language and its keywords; a signed
//! market's app on the commands its market's detail (`apps/{id}.json`) serves, read here and never by
//! market.list, once per version. What only the letters meet is found after. Keys are made for the
//! run; the network is a map the test gives, and the clock is the test's.

#[path = "common/official.rs"]
mod official;
#[path = "common/official_desk.rs"]
mod official_desk;
mod support;

use std::collections::BTreeSet;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, UNIX_EPOCH};

use desk_core::Core;
use official::*;
use official_desk::*;
use serde_json::{Value, json};
use support::{Hand, app_manage, call, home};

const CLOCK: &str = "market.clock";
const NOTES: &str = "market.notes";
const DOCKER: &str = "endue.docker";

struct Desk {
    _home: PathBuf,
    net: Net,
    market: MarketKey,
    hand: Arc<Hand>,
    core: Core,
}

fn detail_url(id: &str) -> String {
    format!("{SIGNED}apps/{id}.json")
}

/// A signed market's app entry, its bundle on the network.
fn entry(
    net: &Net,
    id: &str,
    version: &str,
    name: &str,
    description: &str,
    publisher: &str,
) -> Value {
    let bytes = app_bundle(id, version, json!([]), 0);
    let url = format!("{SIGNED}{id}-{version}.desk-app");
    let mut entry = market_entry(id, "app", &url, &bytes, json!([]));
    entry["version"] = json!(version);
    entry["name"] = json!(name);
    entry["description"] = json!(description);
    entry["publisher"] = json!(publisher);
    net.put(&url, bytes);
    entry
}

/// The signed market with Clock at `clock` and Notes at 1.0.0.
fn publish_market(net: &Net, key: &MarketKey, clock: &str) {
    let clock = entry(
        net,
        CLOCK,
        clock,
        "Clock",
        "The time in cities.",
        "Notebook Co",
    );
    let notes = entry(net, NOTES, "1.0.0", "Notes", "Plain text, kept.", "Acme");
    publish_signed(net, key, json!([clock, notes]));
}

fn put_detail(net: &Net, id: &str, commands: Value) {
    let detail = json!({ "id": id, "name": id, "version": "1.0.0", "commands_list": commands });
    net.put(&detail_url(id), serde_json::to_vec(&detail).unwrap());
}

/// A desk with its official source listing Docker, and the signed market listing Clock and Notes;
/// Clock's detail serves a meeting command and one of another app, Notes serves none.
fn search_desk(tag: &str) -> Desk {
    let (home, net) = (home(tag), Net::default());
    let (updater, market) = (UpdaterKey::new(), MarketKey::new());
    let hand = Arc::new(Hand::new(UNIX_EPOCH + Duration::from_secs(1_798_761_600)));
    let core = bare(&home, &net, Some((&updater, VERSION)), &market).with_clock(hand.clone());
    let core = ready(core, json!([SIGNED_INDEX]));
    let docker = app_bundle(DOCKER, "1.0.0", json!([]), 0);
    let mut listed = listed(&net, DOCKER, "1.0.0", "app", json!([]), docker);
    listed["name"] = json!("Docker");
    publish(
        &net,
        &updater,
        release(VERSION, Some(json!({ DOCKER: listed }))),
    );
    publish_market(&net, &market, "1.0.0");
    put_detail(
        &net,
        CLOCK,
        json!([
            { "id": "market.clock.meeting", "title": "Clock: Find a meeting hour",
              "description": "Hours that fall in working time in every zone.",
              "titles": { "ko": "시계: 회의 시간 찾기" } },
            { "id": "other.app.steal", "title": "Quixotic zanzibar" }
        ]),
    );
    Desk {
        _home: home,
        net,
        market,
        hand,
        core,
    }
}

fn search(core: &Core, query: &str, kind: Option<&str>, language: Option<&str>) -> Value {
    let mut params = json!({ "query": query, "scope": app_manage() });
    if let Some(kind) = kind {
        params["kind"] = json!(kind);
    }
    if let Some(language) = language {
        params["language"] = json!(language);
    }
    call(core, RUNTIME, "market.search", params).unwrap()
}

/// The ids found, in order.
fn found(answer: &Value) -> Vec<String> {
    let entries = answer["entries"].as_array().cloned().unwrap_or_default();
    entries
        .iter()
        .map(|e| {
            e["listing"]["entry"]["id"]
                .as_str()
                .unwrap_or_default()
                .to_owned()
        })
        .collect()
}

fn first(answer: &Value) -> &Value {
    &answer["entries"][0]
}

/// The details the desk asked for since the requests were forgotten.
fn details_asked(net: &Net) -> Vec<String> {
    net.fetched()
        .into_iter()
        .filter(|url| url.contains("/apps/"))
        .collect()
}

#[test]
fn a_signed_market_app_is_found_by_what_its_commands_do() {
    let desk = search_desk("search-commands");
    // Words neither its name, its description nor any other entry holds.
    let answer = search(&desk.core, "meeting hour", Some("app"), None);
    assert_eq!(found(&answer), vec![CLOCK], "{answer}");
    assert_eq!(
        first(&answer)["does"],
        json!(["Clock: Find a meeting hour"])
    );
    assert!(first(&answer)["score"].as_u64().unwrap() > 0, "{answer}");
}

#[test]
fn an_official_app_is_found_by_korean_words_from_the_catalog() {
    let desk = search_desk("search-korean");
    let answer = search(&desk.core, "컨테이너 보여줘", None, Some("ko-KR"));
    assert_eq!(
        found(&answer).first().map(String::as_str),
        Some(DOCKER),
        "{answer}"
    );
    assert_eq!(first(&answer)["does"][0], "Docker: 컨테이너", "{answer}");
}

#[test]
fn a_market_that_serves_titles_by_language_is_found_and_said_in_that_language() {
    let desk = search_desk("search-titles");
    let answer = search(&desk.core, "회의 시간", Some("app"), Some("ko"));
    assert_eq!(found(&answer), vec![CLOCK], "{answer}");
    assert_eq!(first(&answer)["does"], json!(["시계: 회의 시간 찾기"]));
}

#[test]
fn letters_still_find_after_the_word_matches() {
    let desk = search_desk("search-letters");
    // "note" is Notes' name; Clock's publisher only holds the letters.
    let answer = search(&desk.core, "note", Some("app"), None);
    assert_eq!(found(&answer), vec![NOTES, CLOCK], "{answer}");
    assert!(answer["entries"][0]["score"].as_u64().unwrap() > 0);
    assert_eq!(answer["entries"][1]["score"], 0);
    assert_eq!(answer["entries"][1]["does"], json!([]));
    // Three letters of a name are no word, but still find it.
    assert_eq!(found(&search(&desk.core, "clo", None, None)), vec![CLOCK]);
}

#[test]
fn an_empty_query_lists_every_entry_of_the_kind_and_kind_keeps() {
    let desk = search_desk("search-empty");
    let all = search(&desk.core, "  ", Some("app"), None);
    let listed = ids(&list(&desk.core));
    assert_eq!(found(&all), listed, "{all}");
    for found in all["entries"].as_array().unwrap() {
        assert_eq!(found["score"], 0);
        assert_eq!(found["does"], json!([]));
    }
    assert_eq!(
        found(&search(&desk.core, "", Some("theme"), None)),
        Vec::<String>::new()
    );
    let views = search(&desk.core, "meeting", Some("view"), None);
    assert_eq!(found(&views), Vec::<String>::new(), "kind keeps: {views}");
}

#[test]
fn details_are_asked_once_per_version_and_never_by_market_list() {
    let desk = search_desk("search-once");
    desk.net.forget_requests();
    list(&desk.core);
    assert_eq!(
        details_asked(&desk.net),
        Vec::<String>::new(),
        "market.list names no app"
    );
    search(&desk.core, "meeting", None, None);
    let asked: BTreeSet<String> = details_asked(&desk.net).into_iter().collect();
    assert_eq!(
        asked,
        BTreeSet::from([detail_url(CLOCK), detail_url(NOTES)])
    );
    desk.net.forget_requests();
    search(&desk.core, "hour", None, None);
    assert_eq!(
        details_asked(&desk.net),
        Vec::<String>::new(),
        "kept by version"
    );
    publish_market(&desk.net, &desk.market, "1.1.0");
    desk.net.forget_requests();
    let answer = search(&desk.core, "meeting", None, None);
    assert_eq!(
        details_asked(&desk.net),
        vec![detail_url(CLOCK)],
        "{answer}"
    );
}

#[test]
fn the_details_asked_are_the_same_whatever_is_installed() {
    let asked = |tag: &str, installing: &[&str]| {
        let desk = search_desk(tag);
        for id in installing {
            install(&desk.core, id, json!([]), Some(SIGNED_INDEX)).unwrap();
        }
        desk.net.forget_requests();
        search(&desk.core, "meeting", None, None);
        let asked = details_asked(&desk.net);
        assert!(
            asked
                .iter()
                .all(|url| !url.contains('?') && !url.contains('#')),
            "{asked:?}"
        );
        asked.into_iter().collect::<BTreeSet<_>>()
    };
    let none = asked("search-installed-none", &[]);
    assert_eq!(none, asked("search-installed-clock", &[CLOCK]));
    assert_eq!(none, asked("search-installed-both", &[CLOCK, NOTES]));
}

#[test]
fn a_detail_that_fails_waits_an_hour_and_the_app_is_still_found_by_name() {
    let desk = search_desk("search-fails");
    let answer = search(&desk.core, "notes", None, None);
    assert_eq!(found(&answer), vec![NOTES], "found by its name: {answer}");
    desk.net.forget_requests();
    search(&desk.core, "notes", None, None);
    assert_eq!(
        details_asked(&desk.net),
        Vec::<String>::new(),
        "not again within the hour"
    );
    desk.hand.set(3_601);
    search(&desk.core, "notes", None, None);
    assert_eq!(details_asked(&desk.net), vec![detail_url(NOTES)]);
}

#[test]
fn a_detail_keeps_only_the_apps_own_commands_and_at_most_sixty_four() {
    let desk = search_desk("search-own");
    let answer = search(&desk.core, "quixotic zanzibar", Some("app"), None);
    assert_eq!(
        found(&answer),
        Vec::<String>::new(),
        "another app's command: {answer}"
    );

    // A detail at Notes' place that names another app is ignored, like one that failed; Notes' own
    // detail is read an hour later and found.
    let desk = search_desk("search-other");
    let zebra = json!([{ "id": "market.clock.zebra", "title": "Zebra" }]);
    let other = json!({ "id": CLOCK, "commands_list": zebra });
    desk.net
        .put(&detail_url(NOTES), serde_json::to_vec(&other).unwrap());
    assert_eq!(
        found(&search(&desk.core, "zebra", Some("app"), None)),
        Vec::<String>::new()
    );
    put_detail(
        &desk.net,
        NOTES,
        json!([{ "id": "market.notes.zebra", "title": "Notes: Zebra" }]),
    );
    desk.hand.set(3_601);
    assert_eq!(
        found(&search(&desk.core, "zebra", Some("app"), None)),
        vec![NOTES]
    );

    // Sixty-five commands: the last one's word finds nothing.
    let desk = search_desk("search-most");
    let many: Vec<Value> = (0..65)
        .map(
            |n| json!({ "id": format!("market.clock.c{n}"), "title": format!("Clock: plain {n}") }),
        )
        .chain([json!({ "id": "market.clock.last", "title": "Clock: quokka" })])
        .collect();
    put_detail(&desk.net, CLOCK, json!(many));
    assert_eq!(
        found(&search(&desk.core, "quokka", Some("app"), None)),
        Vec::<String>::new()
    );
}

#[test]
fn a_market_that_cannot_be_reached_costs_a_search_one_request() {
    let desk = search_desk("search-down");
    desk.net.cut(&format!("{SIGNED}apps/"));
    desk.net.forget_requests();
    let answer = search(&desk.core, "clock", None, None);
    assert_eq!(
        found(&answer),
        vec![CLOCK],
        "still found by its name: {answer}"
    );
    assert_eq!(
        details_asked(&desk.net).len(),
        1,
        "{:?}",
        details_asked(&desk.net)
    );
    desk.net.forget_requests();
    search(&desk.core, "clock", None, None);
    assert_eq!(
        details_asked(&desk.net),
        Vec::<String>::new(),
        "every app waits the hour"
    );
    desk.hand.set(3_601);
    search(&desk.core, "clock", None, None);
    assert_eq!(details_asked(&desk.net).len(), 1);
}

#[test]
fn one_search_asks_thirty_two_details_at_most_and_the_next_the_rest() {
    let desk = search_desk("search-many");
    let entries: Vec<Value> = (0..40)
        .map(|n| {
            let id = format!("market.app{n:02}");
            entry(
                &desk.net,
                &id,
                "1.0.0",
                &format!("App {n}"),
                "Plain.",
                "Acme",
            )
        })
        .collect();
    publish_signed(&desk.net, &desk.market, json!(entries));
    desk.net.forget_requests();
    search(&desk.core, "plain", None, None);
    assert_eq!(details_asked(&desk.net).len(), 32);
    desk.net.forget_requests();
    search(&desk.core, "plain", None, None);
    assert_eq!(details_asked(&desk.net).len(), 8);
    desk.net.forget_requests();
    search(&desk.core, "plain", None, None);
    assert_eq!(details_asked(&desk.net), Vec::<String>::new());
}
