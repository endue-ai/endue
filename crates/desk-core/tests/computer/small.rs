//! Eris does small acts with no card at her level `important` (ADR 0974): she opens a page in the
//! person's browser and presses what costs nothing, and waits until their hands rest instead of
//! asking to borrow them. What pays, deletes or sends still asks, once for more of the same in a
//! request, but for a payment; and every other agent asks as before.

use std::sync::Arc;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use desk_bridge::BridgeError;
use desk_computer::apps::AppOp;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::screen::WindowScope;
use desk_computer::{Computer, Rect, SystemClock};
use desk_core::{Core, Delivery};
use serde_json::{Value, json};

use super::common::Echo;
use super::fake::*;
use super::plan::{desk_with, play};
use super::support::*;

const ERIS: &str = "agent:eris";
const CHROME: &str = "com.google.Chrome";
const TALK: &str = "com.kakao.KakaoTalkMac";

/// Chrome in front with a page of `buttons`, and KakaoTalk behind it.
fn chrome(buttons: &[Element]) -> FakeComputer {
    let page = buttons.iter().cloned().map(Node::new).collect();
    let pane = Node::new(Element::new("AXWindow").title("코레일")).with(page);
    fake_computer()
        .with_apps(vec![
            app(412, "Google Chrome", CHROME, true),
            app(530, "KakaoTalk", TALK, false),
        ])
        .with_windows(vec![
            window(7, 412, "Google Chrome", CHROME, 0.0),
            window(9, 530, "KakaoTalk", TALK, 720.0),
        ])
        .with_tree(
            412,
            Node::new(Element::new("AXApplication").title("Google Chrome")).with(vec![pane]),
        )
}

fn eris(tag: &str, fake: &Arc<FakeComputer>) -> Core {
    let core = core(&home(tag), fake);
    grant(&core, ERIS, control(None));
    grant(&core, ERIS, see(None));
    core
}

fn level(core: &Core, level: &str) {
    let params = json!({ "key": "eris.approvals", "value": level });
    call(core, "desk", "settings.set", params).unwrap();
}

fn go(core: &Core, who: &str) -> Result<Value, BridgeError> {
    let params = json!({ "app": CHROME, "verb": "go", "about": "https://www.korail.com",
        "scope": control(None) });
    call(core, who, "computer.do", params)
}

/// Press the `at`th element of Chrome's page.
fn press(core: &Core, who: &str, at: u32) -> Result<Value, BridgeError> {
    let element = json!({ "pid": 412, "path": [0, at] });
    let params = json!({ "element": element, "action": "press", "scope": control(None) });
    call(core, who, "computer.ax.perform", params)
}

fn button(title: &str) -> Element {
    Element::new("AXButton").title(title)
}

#[test]
fn a_page_opens_with_no_card_while_the_person_works_once_their_hands_rest() {
    let fake = Arc::new(chrome(&[]).with_clock(Arc::new(SystemClock::new())));
    let core = eris("small-go", &fake);
    let deliveries = core.events().subscribe_addressed();
    fake.touch();
    let start = Instant::now();
    go(&core, ERIS).unwrap();
    assert!(named(&deliveries, "perm.approval").is_empty(), "no card");
    assert!(
        start.elapsed() >= Duration::from_millis(900),
        "their hands were on the keys"
    );
    assert!(!fake.posted().is_empty(), "it went there");

    // Her stricter level still asks to borrow them, and so does another agent.
    level(&core, "every");
    grant(&core, MIRA, control(None));
    for who in [ERIS, MIRA] {
        // Past the time the desk's own input may still count as the last.
        std::thread::sleep(Duration::from_millis(100));
        fake.touch();
        let (card, _) = held(&core, &deliveries, "deny", || go(&core, who));
        let asked = card.data()["preview"]["text"].as_str().unwrap().to_owned();
        assert!(
            asked.starts_with("borrow your mouse and keyboard: "),
            "{asked}"
        );
    }
}

#[test]
fn a_click_and_typing_borrow_nothing_and_ask_nothing() {
    let field = Rect::new(280.0, 0.0, 100.0, 800.0);
    let fake = chrome(&[]).with_clock(Arc::new(SystemClock::new()));
    let fake = fake.with_hit(field, Element::new("AXTextField").title("출발역"));
    let fake = Arc::new(fake);
    let core = eris("small-hands", &fake);
    let deliveries = core.events().subscribe_addressed();
    fake.touch();
    click(&core, ERIS, 300.0, control(None)).unwrap();
    let typed = json!({ "text": "서울에서 부산", "scope": control(None) });
    call(&core, ERIS, "computer.input.type", typed).unwrap();
    let tab = json!({ "keys": ["cmd+t"], "scope": control(None) });
    call(&core, ERIS, "computer.input.keys", tab).unwrap();
    assert!(named(&deliveries, "perm.approval").is_empty());
}

#[test]
fn what_pays_deletes_or_sends_still_asks_and_what_costs_nothing_does_not() {
    let page = [
        button("조회하기"),
        button("결제하기"),
        button("삭제"),
        button("보내기"),
        button("이름 변경"),
        button("대치"),
        button("허용"),
        Element::new("AXButton"),
        Element::new("AXCheckBox").title("KTX만 보기"),
    ];
    let fake = Arc::new(chrome(&page));
    let core = eris("small-costs", &fake);
    let deliveries = core.events().subscribe_addressed();
    for free in [0, 4, 7, 8] {
        press(&core, ERIS, free).unwrap();
    }
    assert!(named(&deliveries, "perm.approval").is_empty());
    for (at, risk) in [
        (1, json!("pay")),
        (2, json!("delete")),
        (3, json!("send")),
        (5, json!("move")),
        (6, json!("agree")),
    ] {
        let (card, refused) = held(&core, &deliveries, "deny", || press(&core, ERIS, at));
        assert_eq!(card.data()["risk"], risk, "{at}");
        assert!(refused.is_err());
    }
    assert_eq!(fake.acts().len(), 4, "{:?}", fake.acts());
}

#[test]
fn what_her_brain_says_it_costs_is_asked_though_no_word_does() {
    let fake = Arc::new(chrome(&[button("계속")]));
    let core = eris("small-said", &fake);
    let deliveries = core.events().subscribe_addressed();
    let element = json!({ "pid": 412, "path": [0, 0] });
    let params = json!({ "element": element, "action": "press", "costs": "pay",
        "scope": control(None) });
    let (card, _) = held(&core, &deliveries, "deny", || {
        call(&core, ERIS, "computer.ax.perform", params)
    });
    assert_eq!(card.data()["risk"], "pay");
}

fn as_eris(method: &str, mut params: Value) -> String {
    params["scope"] = control(None);
    format!("tool computer.{method} as eris: {params}")
}

/// A press on the `at`th element of Chrome's page, as her brain calls it.
fn pressing(at: u32) -> String {
    let element = json!({ "pid": 412, "path": [0, at] });
    as_eris(
        "ax.perform",
        json!({ "element": element, "action": "press" }),
    )
}

/// A desk whose brain does each line it is told, with Eris let control the computer.
fn desk(tag: &str, fake: &Arc<FakeComputer>) -> (Echo, Arc<Core>, Receiver<Delivery>) {
    let (echo, core, deliveries) = desk_with(fake, tag);
    grant(&core, ERIS, control(None));
    (echo, core, deliveries)
}

#[test]
fn one_yes_covers_more_of_the_same_in_the_request_and_never_a_payment() {
    let fake = Arc::new(chrome(&[
        button("삭제"),
        button("보내기"),
        button("결제하기"),
        button("삭제하기"),
    ]));
    let (_echo, core, deliveries) = desk("small-again", &fake);
    let risks = |presses: &[u32]| -> Vec<Value> {
        let lines: Vec<String> = presses.iter().map(|at| pressing(*at)).collect();
        let played = play(&core, &deliveries, &lines, |_| "once");
        let all = played.results.iter().all(|one| one["ok"] == true);
        assert!(all, "{:?}", played.results);
        played
            .cards
            .iter()
            .map(|card| card["risk"].clone())
            .collect()
    };
    assert_eq!(risks(&[0, 0, 3, 1, 1]), ["delete", "send"]);
    assert_eq!(risks(&[2, 2]), ["pay", "pay"]);
    assert_eq!(fake.acts().len(), 7, "{:?}", fake.acts());

    // Another request is another yes, and a no covers nothing.
    let played = play(&core, &deliveries, &[0, 0].map(pressing), |_| "deny");
    assert_eq!(played.cards.len(), 2, "asked again, and again after a no");
    assert_eq!(fake.acts().len(), 7);
    // At her stricter level every one asks, as before.
    level(&core, "every");
    assert_eq!(risks(&[1, 1]), ["send", "send"]);
}

#[test]
fn a_yes_in_one_app_says_nothing_of_another() {
    let fake = chrome(&[button("보내기")]);
    let talk = Node::new(Element::new("AXApplication").title("KakaoTalk"));
    let pane = Node::new(Element::new("AXWindow").title("친구"));
    let pane = pane.with(vec![Node::new(button("전송"))]);
    let fake = Arc::new(fake.with_tree(530, talk.with(vec![pane])));
    let (_echo, core, deliveries) = desk("small-apps", &fake);
    let element = json!({ "pid": 530, "path": [0, 0] });
    let there = as_eris(
        "ax.perform",
        json!({ "element": element, "action": "press" }),
    );
    let lines = [pressing(0), there.clone(), pressing(0), there];
    let played = play(&core, &deliveries, &lines, |_| "once");
    assert_eq!(played.cards.len(), 2, "{:?}", played.cards);
}

#[test]
fn a_window_closes_and_an_app_quits_with_no_card_but_never_by_force() {
    let fake = Arc::new(chrome(&[]));
    let (_echo, core, deliveries) = desk("small-close", &fake);
    let lines = [
        as_eris("windows.act", json!({ "window": 7, "act": "close" })),
        as_eris("apps.quit", json!({ "pid": 530 })),
    ];
    let played = play(&core, &deliveries, &lines, |_| "deny");
    assert!(played.cards.is_empty(), "{:?}", played.cards);
    let windows = fake.windows(WindowScope::All).unwrap();
    assert!(windows.iter().all(|w| w.id != 7), "closed");
    let quit = Call::App(530, AppOp::Quit);
    assert!(fake.acts().contains(&quit), "{:?}", fake.acts());
    // What logs the person out, and what loses what was not saved, still ask.
    let lines = [
        as_eris("input.keys", json!({ "keys": ["cmd+shift+q"] })),
        as_eris("apps.quit", json!({ "pid": 412, "force": true })),
    ];
    let played = play(&core, &deliveries, &lines, |_| "deny");
    assert!(!played.cards.is_empty());
    assert!(!fake.acts().contains(&Call::App(412, AppOp::ForceQuit)));
}

#[test]
fn a_plan_of_small_steps_asks_nothing_and_a_yes_to_a_dear_one_covers_its_list_alone() {
    let fake = Arc::new(chrome(&[button("보내기")]));
    let (_echo, core, deliveries) = desk("small-plan", &fake);
    let plan = |steps: Value| as_eris("plan", json!({ "pid": 412, "steps": steps }));
    let small = json!([{ "keys": ["cmd+t"] }, { "text": "korail.com" },
        { "window": 7, "act": "close" }]);
    let played = play(&core, &deliveries, &[plan(small)], |_| "deny");
    assert!(played.cards.is_empty(), "{:?}", played.cards);
    let sends = json!([{ "keys": ["cmd+return"] }]);
    let lines = [plan(sends), pressing(0)];
    let played = play(&core, &deliveries, &lines, |_| "once");
    assert_eq!(
        played.cards.len(),
        2,
        "the plan, and a press it does not list"
    );
}
