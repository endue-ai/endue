//! The open tabs of Chrome and its kin (ADR 0898), the desk's script run in Node against fake
//! browsers (`tests/scripting/harness.mjs`), skipped where Node is not installed: each window's
//! tabs with the one in front, by text, up to a limit; Arc, which numbers no tab in front; tabs that
//! tell no title; a private window's, counted and not named; and a closed browser, left closed.

#[path = "scripting/node.rs"]
mod node;

use desk_sys::ErrorCode;
use desk_sys::scripting::{App, BROWSER_TABS};
use node::{in_node, in_node_calls};
use serde_json::{Value, json};

fn tab(id: u64, title: &str, url: &str) -> Value {
    json!({ "id": id, "title": title, "url": url })
}

/// Chrome with a window of three tabs, the second in front, and one of a tab behind it.
fn chrome() -> Value {
    json!({ "com.google.Chrome": { "running": true, "windows": [
        { "mode": "normal", "activeTabIndex": 2, "tabs": [
            tab(11, "받은편지함 (3)", "https://mail.example/inbox"),
            tab(12, "견적서 - 문서", "https://docs.example/quote?v=2#total"),
            tab(13, "YouTube", "https://video.example/watch?v=abc")] },
        { "mode": "normal", "activeTabIndex": 1, "tabs": [
            tab(21, "Release notes", "https://docs.example/notes")] }
    ] } })
}

fn of(app: App, more: Value) -> Value {
    let mut params = json!({ "bundle": app.bundle(), "name": app.name() });
    for (key, value) in more.as_object().unwrap() {
        params[key] = value.clone();
    }
    params
}

fn titles(answer: &Value) -> Vec<&str> {
    let tabs = answer["tabs"].as_array().unwrap();
    tabs.iter().map(|t| t["title"].as_str().unwrap()).collect()
}

#[test]
fn every_window_s_tabs_are_told_with_the_one_in_front() {
    let Some(all) = in_node(&BROWSER_TABS, chrome(), of(App::Chrome, json!({}))) else {
        return;
    };
    let all = all.unwrap();
    assert_eq!(all["tabs"].as_array().unwrap().len(), 4);
    assert_eq!(
        all["tabs"][1],
        json!({ "window": 1, "tab": 2, "title": "견적서 - 문서",
            "url": "https://docs.example/quote?v=2#total", "current": true, "front": true })
    );
    let behind = &all["tabs"][3];
    assert_eq!((&behind["window"], &behind["tab"]), (&json!(2), &json!(1)));
    assert_eq!(
        (&behind["current"], &behind["front"]),
        (&json!(true), &json!(false))
    );
    assert_eq!((&all["more"], &all["private"]), (&json!(0), &json!(0)));
}

#[test]
fn some_text_picks_tabs_by_title_or_address_and_a_limit_ends_them() {
    let list = |more: Value| in_node(&BROWSER_TABS, chrome(), of(App::Chrome, more));
    let Some(docs) = list(json!({ "text": " DOCS.example " })) else {
        return;
    };
    assert_eq!(titles(&docs.unwrap()), ["견적서 - 문서", "Release notes"]);
    // Hangul as a file's name on a Mac spells it, in its parts.
    let apart = list(json!({ "text": "\u{1100}\u{1167}\u{11ab}\u{110c}\u{1165}\u{11a8}" }));
    assert_eq!(titles(&apart.unwrap().unwrap()), ["견적서 - 문서"]);
    let none = list(json!({ "text": "없는 탭" })).unwrap().unwrap();
    assert_eq!(
        (none["tabs"].clone(), none["more"].clone()),
        (json!([]), json!(0))
    );
    let first = list(json!({ "limit": 1 })).unwrap().unwrap();
    assert_eq!(
        (titles(&first), &first["more"]),
        (vec!["받은편지함 (3)"], &json!(3))
    );
    let refused = list(json!({ "limit": 0 })).unwrap().unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams);
}

#[test]
fn arc_tells_which_tab_is_in_front_and_not_its_number() {
    let arc = json!({ "company.thebrowser.Browser": { "running": true, "windows": [
        { "activeTab": { "id": "B" }, "tabs": [
            { "id": "A", "title": "Notes", "url": "https://a.example" },
            { "id": "B", "title": "Plan", "url": "https://b.example" }] },
        // A small window with no tab of its own, which a link opened.
        { "tabs": [] }
    ] } });
    let Some(answer) = in_node(&BROWSER_TABS.of(App::Arc), arc, of(App::Arc, json!({}))) else {
        return;
    };
    let answer = answer.unwrap();
    assert_eq!(titles(&answer), ["Notes", "Plan"]);
    assert_eq!(answer["tabs"][0]["front"], false);
    assert_eq!(answer["tabs"][1]["front"], true);
}

#[test]
fn a_tab_that_tells_nothing_and_one_as_long_as_a_file_do_not_stop_the_list() {
    let long = format!("data:text/html,{}", "가".repeat(400_000));
    let odd = json!({ "com.naver.Whale": { "running": true, "windows": [
        { "mode": "normal", "activeTabIndex": 1, "tabs": [
            { "id": 1, "title": { "$error": -1728 }, "url": { "$error": -1728 } },
            { "id": 2, "title": null, "url": "about:blank" },
            { "id": 3, "title": "제".repeat(2_000), "url": long }] },
        // A window that is closing answers nothing.
        { "tabs": { "$error": -1719 } }
    ] } });
    let Some(answer) = in_node(&BROWSER_TABS.of(App::Whale), odd, of(App::Whale, json!({}))) else {
        return;
    };
    let answer = answer.unwrap();
    let tabs = answer["tabs"].as_array().unwrap();
    assert_eq!(tabs.len(), 3);
    assert_eq!(
        (&tabs[0]["title"], &tabs[0]["url"]),
        (&json!(""), &json!(""))
    );
    assert_eq!(tabs[1]["url"], "about:blank");
    let length = |key: &str| tabs[2][key].as_str().unwrap().chars().count();
    assert_eq!((length("title"), length("url")), (300, 2_000));
}

#[test]
fn a_private_window_s_tabs_are_counted_and_not_named() {
    let secret = |window: Value| {
        json!({ "com.google.Chrome": { "running": true, "windows": [
            window,
            { "mode": "normal", "activeTabIndex": 1, "tabs": [tab(1, "News", "https://n.example")] }
        ] } })
    };
    let tabs = [
        tab(8, "비밀 선물", "https://gift.example"),
        tab(9, "Bank", "https://bank.example"),
    ];
    for window in [
        json!({ "mode": "incognito", "activeTabIndex": 1, "tabs": tabs }),
        json!({ "incognito": true, "activeTab": { "id": 8 }, "tabs": tabs }),
    ] {
        let Some(answer) = in_node(&BROWSER_TABS, secret(window), of(App::Chrome, json!({})))
        else {
            return;
        };
        let answer = answer.unwrap();
        assert_eq!(titles(&answer), ["News"]);
        assert_eq!(answer["private"], 2);
        assert_eq!(
            answer["tabs"][0]["front"], false,
            "the private window is in front"
        );
    }
}

#[test]
fn a_closed_browser_is_left_closed() {
    let closed = json!({ "com.brave.Browser": { "running": false } });
    let brave = BROWSER_TABS.of(App::Brave);
    let Some((answer, calls)) = in_node_calls(&brave, closed, of(App::Brave, json!({}))) else {
        return;
    };
    let error = answer.unwrap_err();
    assert_eq!(error.code, ErrorCode::NotFound);
    assert_eq!(error.message, "Brave Browser is not open");
    assert!(calls.is_empty());
}
