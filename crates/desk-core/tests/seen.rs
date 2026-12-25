//! Acceptance tests of #1737 (ADR 0852) on desk-computer's fake: nothing on screen is read until
//! the person turns `eris.seen` on; then the window in front is kept with its app, window, page
//! and time once it settles, and found by a Korean word inside a sentence; password managers,
//! banks, private browser windows, the desk itself, listed apps, secure fields and a focused
//! password field are never kept; an unchanged window is not read again; the last minutes and
//! everything can be forgotten; "take me there" raises the window, opens the page or the app;
//! only the desk calls seen.*.

#[path = "seen/harness.rs"]
mod harness;
mod support;

use desk_bridge::ErrorCode;
use desk_computer::apps::AppOp;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::screen::WindowAct;
use harness::*;
use serde_json::json;
use support::*;

#[test]
fn nothing_is_read_until_the_person_turns_it_on() {
    let desk = desk(&home("seen-off"), screen());
    for secs in [0, 2, 4, 10] {
        desk.tick(secs);
    }
    let looked = desk.fake.calls().into_iter().any(|c| {
        matches!(
            c,
            Call::Tree(..) | Call::Focused | Call::FrontApp | Call::Windows(_)
        )
    });
    assert!(!looked, "the screen is not even looked at while it is off");
    let status = desk.call("seen.status", json!({}));
    assert_eq!(
        status,
        json!({ "on": false, "kept": 0, "bytes": status["bytes"], "days": 7 })
    );
    desk.set("eris.seen", json!(false));
    desk.tick(20);
    assert_eq!(desk.trees(), 0);
}

#[test]
fn the_window_in_front_is_kept_and_found() {
    let desk = desk(&home("seen-on"), screen());
    desk.set("eris.seen", json!(true));
    desk.tick(0);
    assert_eq!(
        desk.trees(),
        0,
        "a window that just came to the front waits"
    );
    desk.tick(2);
    assert_eq!(desk.trees(), 1);
    let status = desk.call("seen.status", json!({}));
    assert_eq!(status["on"], true);
    assert_eq!(status["kept"], 1);
    assert_eq!(status["oldest"], stamp(2));

    let hits = desk.find("가격");
    assert_eq!(hits.len(), 1, "a Korean word inside a sentence");
    let hit = &hits[0];
    assert_eq!(hit["app"], "Safari");
    assert_eq!(hit["bundleId"], "com.apple.Safari");
    assert_eq!(hit["window"], "MacBook Air - Shop");
    assert_eq!(
        hit["page"], "https://shop.example/item/1",
        "the page without its query"
    );
    assert_eq!(
        (&hit["at"], &hit["until"]),
        (&json!(stamp(2)), &json!(stamp(2)))
    );
    assert_eq!(hit["words"], json!(["가격"]));
    assert!(hit["snippet"].as_str().unwrap().contains("할인가격"));
    let amount = json!({ "text": "1,290,000원", "currency": "KRW", "value": 1_290_000.0 });
    assert_eq!(hit["amount"], amount);
    assert!(
        desk.find("Dear").is_empty(),
        "the window behind was never in front"
    );
}

#[test]
fn secrets_banks_private_windows_the_desk_and_listed_apps_are_left_out() {
    let me = i32::try_from(std::process::id()).unwrap();
    let private = vec![
        Node::new(Element::new("AXToolbar")).with(vec![Node::new(
            Element::new("AXButton").description("Incognito"),
        )]),
        text("private search for gifts"),
    ];
    let fake = screen()
        .with_apps(vec![
            app(601, "1Password", "com.1password.1password", true),
            app(602, "KB스타뱅킹", "com.kbstar.kbbank", false),
            app(603, "Google Chrome", "com.google.Chrome", false),
            app(604, "Notes", "com.apple.Notes", false),
            app(me, "endue", "ai.endue.desktop", false),
            app(605, "Mail", "com.apple.mail", false),
            app(TEXTEDIT, "TextEdit", "com.apple.TextEdit", false),
        ])
        .with_windows(
            [601, 602, 603, 604, me, 605, TEXTEDIT]
                .iter()
                .enumerate()
                .map(|(i, &pid)| window(20 + i as u32, pid, "App", "Window"))
                .collect(),
        )
        .with_tree(601, tree("Vault", vec![text("bank login hunter2")]))
        .with_tree(602, tree("계좌", vec![text("잔액 3,000,000원")]))
        .with_tree(603, tree("New Tab", private))
        .with_tree(604, tree("Diary", vec![text("diary words")]))
        .with_tree(me, tree("Desk", vec![text("desk words")]))
        .with_tree(605, tree("Sign in", vec![text("mail words")]))
        .with_front(605, Ok(front("Sign in", None, true)));
    let desk = desk(&home("seen-out"), fake);
    desk.set("eris.seen", json!(true));
    desk.set("eris.seen-skip", json!("com.example.other, notes"));
    let mut secs = 0;
    for pid in [601, 602, 603, 604, me, 605, TEXTEDIT] {
        desk.fake.bring_to_front(pid);
        for _ in 0..3 {
            desk.tick(secs);
            secs += 4;
        }
    }
    assert_eq!(desk.kept(), 1, "only the letter is kept");
    for words in [
        "hunter2",
        "잔액",
        "gifts",
        "diary",
        "desk words",
        "mail words",
    ] {
        assert!(desk.find(words).is_empty(), "{words} was kept");
    }
    let letter = desk.find("keys mat");
    assert_eq!(letter.len(), 1);
    assert_eq!(letter[0]["app"], "TextEdit");
    // Only a browser was read for privacy, and the password manager and the bank were never read.
    let read: Vec<i32> = (desk.fake.calls().into_iter())
        .filter_map(|c| match c {
            Call::Tree(root, _) => Some(root.pid),
            _ => None,
        })
        .collect();
    assert_eq!(read, [603, TEXTEDIT]);
}

#[test]
fn a_window_is_read_again_only_when_it_changes() {
    let desk = desk(&home("seen-again"), screen());
    desk.set("eris.seen", json!(true));
    for secs in [0, 2, 4, 10, 30, 60, 100] {
        desk.tick(secs);
    }
    assert_eq!(desk.trees(), 1, "an unchanged window in front is read once");
    desk.fake.bring_to_front(TEXTEDIT);
    desk.tick(102);
    desk.tick(104);
    assert_eq!(
        desk.trees(),
        2,
        "another window in front is read once it settles"
    );
    desk.fake.bring_to_front(SAFARI);
    desk.tick(110);
    desk.tick(112);
    assert_eq!(desk.trees(), 3);
    assert_eq!(
        desk.kept(),
        2,
        "the shop read again unchanged is one moment"
    );
}

#[test]
fn forget_and_take_me_there() {
    let home = home("seen-there");
    let desk_a = desk(&home, screen());
    desk_a.set("eris.seen", json!(true));
    desk_a.tick(0);
    desk_a.tick(2);
    desk_a.fake.bring_to_front(TEXTEDIT);
    desk_a.tick(1000);
    desk_a.tick(1002);
    assert_eq!(desk_a.kept(), 2);
    let shop = desk_a.find("무료배송")[0]["id"].clone();
    let letter = desk_a.find("Dear")[0]["id"].clone();
    // Its window is still there with its title: it comes forward.
    let shown = desk_a.call("seen.show", json!({ "id": shop }));
    assert_eq!(
        shown,
        json!({ "shown": "window", "app": "Safari", "window": "MacBook Air - Shop" })
    );
    assert!(
        desk_a
            .fake
            .acts()
            .contains(&Call::Window(7, WindowAct::Raise))
    );
    drop(desk_a);

    // On a desk where those windows are gone: the page opens again, and the app comes forward.
    let gone = FakeComputer::new().with_apps(vec![
        app(SAFARI, "Safari", "com.apple.Safari", false),
        app(TEXTEDIT, "TextEdit", "com.apple.TextEdit", true),
    ]);
    let desk_b = desk(&home, gone);
    desk_b.clock.set(1100);
    let shown = desk_b.call("seen.show", json!({ "id": shop }));
    assert_eq!(shown, json!({ "shown": "page", "app": "Safari" }));
    // In the browser it was seen in, without the query the page had (PAGE's `?ref=mail`).
    assert_eq!(
        *desk_b.opened.0.lock().unwrap(),
        ["com.apple.Safari https://shop.example/item/1"]
    );
    let shown = desk_b.call("seen.show", json!({ "id": letter }));
    assert_eq!(shown, json!({ "shown": "app", "app": "TextEdit" }));
    assert!(
        desk_b
            .fake
            .acts()
            .contains(&Call::App(TEXTEDIT, AppOp::Activate))
    );

    // The last ten minutes, at 1100 s: the letter goes, the shop stays.
    let forgot = desk_b.call("seen.forget", json!({ "minutes": 10 }));
    assert_eq!(forgot, json!({ "forgotten": 1 }));
    assert!(desk_b.find("Dear").is_empty());
    assert_eq!(desk_b.find("가격").len(), 1);
    let missing = call(&desk_b.core, "desk", "seen.show", json!({ "id": letter })).unwrap_err();
    assert_eq!(missing.code, ErrorCode::NotFound);
    let forgot = desk_b.call("seen.forget", json!({ "all": true }));
    assert_eq!(forgot, json!({ "forgotten": 1 }));
    assert_eq!(desk_b.kept(), 0);
}

#[test]
fn only_the_desk_calls_seen() {
    let desk = desk(&home("seen-only"), screen());
    let asks = [
        ("seen.status", json!({})),
        ("seen.search", json!({ "words": "가격" })),
        ("seen.forget", json!({ "all": true })),
        ("seen.show", json!({ "id": 1 })),
    ];
    for (method, params) in asks {
        let refused = call(&desk.core, NOTES, method, params).unwrap_err();
        assert_eq!(refused.code, ErrorCode::Forbidden, "{method}");
    }
}
