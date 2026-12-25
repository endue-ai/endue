//! The page an app shows, as text (ADR 0898): of any browser, with its title and address; the page
//! behind the desk when the desk is in front; nothing of an app or a window kept from agents; and
//! what is said when there is no page.

use std::path::Path;
use std::sync::Arc;

use desk_bridge::ErrorCode;
use desk_computer::Rect;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_computer::front::Front;
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

const CHROME: &str = "com.google.Chrome";
const PAGE: &str = "endue.computer";

fn words(words: &str) -> Node {
    Node::new(Element::new("AXStaticText").value(words))
}

/// A browser window named `title` at `x`, showing a page of `said`.
fn shown(title: &str, x: f64, said: &str) -> Node {
    let area = Node::new(Element::new("AXWebArea").title(title)).with(vec![words(said)]);
    let field = Node::new(
        Element::new("AXTextField")
            .title("Search")
            .value("비밀 계획"),
    );
    let frame = Rect::new(x, 0.0, 700.0, 800.0);
    Node::new(Element::new("AXWindow").title(title).frame(frame)).with(vec![field, area])
}

fn front(title: &str, url: &str) -> Front {
    Front {
        title: Some(title.to_owned()),
        url: Some(url.to_owned()),
        ..Front::default()
    }
}

/// Chrome behind Safari, with two windows: the quote in front and the bank behind it.
fn chrome() -> FakeComputer {
    let mut quote = window(11, 700, "Google Chrome", CHROME, 0.0);
    quote.title = Some("견적서".to_owned());
    let mut bank = window(12, 700, "Google Chrome", CHROME, 720.0);
    bank.title = Some("은행".to_owned());
    let tree = Node::new(Element::new("AXApplication").title("Google Chrome")).with(vec![
        shown("견적서", 0.0, "데스크 1,200,000원"),
        shown("은행", 720.0, "잔액 0원"),
    ]);
    let url = "https://docs.example/quote?token=8f2c#total";
    fake_computer()
        .with_apps(vec![
            app(412, "Safari", SAFARI, true),
            app(700, "Google Chrome", CHROME, false),
        ])
        .with_windows(vec![window(7, 412, "Safari", SAFARI, 0.0), quote, bank])
        .with_tree(700, tree)
        .with_front(700, Ok(front("견적서", url)))
}

fn reading(tag: &str, fake: &Arc<FakeComputer>) -> Core {
    let core = core(&home(tag), fake);
    for who in [MIRA, APP] {
        grant(&core, who, see(None));
    }
    core
}

fn page(core: &Core, who: &str, root: Value) -> Result<Value, desk_bridge::BridgeError> {
    let mut params = json!({ "scope": see(None) });
    if !root.is_null() {
        params["root"] = root;
    }
    call(core, who, "computer.page", params)
}

fn refused(answer: Result<Value, desk_bridge::BridgeError>) -> ErrorCode {
    answer.unwrap_err().code
}

#[test]
fn any_browsers_page_is_read_with_its_title_and_address() {
    let fake = Arc::new(chrome());
    let core = reading("computer-page", &fake);
    let read = page(&core, MIRA, json!({ "pid": 700, "path": [] })).unwrap();
    assert_eq!(read["app"]["bundleId"], CHROME);
    assert_eq!(read["title"], "견적서");
    assert_eq!(read["url"], "https://docs.example/quote", "no token in it");
    assert_eq!(read["text"], "데스크 1,200,000원");
    assert_eq!(read["cut"], false);
    let behind = page(&core, MIRA, json!({ "pid": 700, "path": [1] })).unwrap();
    assert_eq!(behind["title"], "은행");
    assert_eq!(behind["text"], "잔액 0원");
    assert!(behind.get("url").is_none(), "the address is the other's");
    assert!(fake.acts().is_empty(), "nothing is brought to the front");
}

#[test]
fn a_long_page_ends_where_the_answer_does() {
    let long = "가".repeat(20_001);
    for (said, cut) in [(&long[..60_000], false), (&long[..], true)] {
        let tree = Node::new(Element::new("AXApplication")).with(vec![shown("긴 글", 0.0, said)]);
        let fake = Arc::new(chrome().with_tree(700, tree));
        let core = reading("computer-page-long", &fake);
        let read = page(&core, MIRA, json!({ "pid": 700, "path": [] })).unwrap();
        assert_eq!(read["text"].as_str().unwrap().chars().count(), 20_000);
        assert_eq!(read["cut"], cut);
    }
}

#[test]
fn asked_from_the_desk_it_is_the_page_behind_it() {
    let desk = i32::try_from(std::process::id()).unwrap();
    let mut own = window(1, desk, "endue", "ai.endue.desk", 0.0);
    own.title = Some("endue".to_owned());
    let mut quote = window(11, 700, "Google Chrome", CHROME, 0.0);
    quote.title = Some("견적서".to_owned());
    let fake = chrome()
        .with_apps(vec![
            app(412, "Safari", SAFARI, false),
            app(700, "Google Chrome", CHROME, false),
            app(desk, "endue", "ai.endue.desk", true),
        ])
        .with_windows(vec![own, quote, window(7, 412, "Safari", SAFARI, 0.0)]);
    let core = reading("computer-page-desk", &Arc::new(fake));
    let read = page(&core, MIRA, Value::Null).unwrap();
    assert_eq!(read["app"]["name"], "Google Chrome");
    assert_eq!(read["text"], "데스크 1,200,000원");
}

#[test]
fn what_is_kept_from_agents_has_no_page_for_them() {
    let fake = Arc::new(chrome());
    let core = reading("computer-page-kept", &fake);
    let root = || json!({ "pid": 700, "path": [] });
    let list = json!({ "key": "eris.seen-skip", "value": "google chrome" });
    call(&core, "desk", "settings.set", list).unwrap();
    for who in [MIRA, APP] {
        assert_eq!(
            refused(page(&core, who, root())),
            ErrorCode::PermissionDenied
        );
    }
    let scoped = json!({ "scope": see(Some(&[SAFARI])), "root": root() });
    grant(&core, "example.other", see(Some(&[SAFARI])));
    let other = call(&core, "example.other", "computer.page", scoped);
    assert_eq!(refused(other), ErrorCode::PermissionDenied);
}

#[test]
fn agents_kept_to_one_window_read_its_page_alone() {
    let fake = Arc::new(chrome());
    let core = reading("computer-page-only", &fake);
    let bundle = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/computer");
    assert!(core.install_app(&bundle, true).built_in);
    grant(&core, "desk", app_manage());
    set_enabled(&core, PAGE, true);
    grant(&core, PAGE, control(None));
    let kept = json!({ "window": 12, "scope": control(None) });
    call(&core, PAGE, "computer.only", kept).unwrap();
    let read = page(&core, MIRA, json!({ "pid": 700, "path": [] })).unwrap();
    assert_eq!(
        read["text"], "잔액 0원",
        "the window chosen, not the one in front"
    );
    let other = page(&core, MIRA, json!({ "pid": 700, "path": [0] }));
    assert_eq!(refused(other), ErrorCode::PermissionDenied);
}

#[test]
fn no_page_and_no_permission_are_said() {
    let fake = Arc::new(chrome());
    let core = reading("computer-page-none", &fake);
    let none = page(&core, MIRA, Value::Null).unwrap_err();
    assert_eq!(none.code, ErrorCode::NotFound, "Safari's start page");
    let gone = page(&core, MIRA, json!({ "pid": 999, "path": [] }));
    assert_eq!(refused(gone), ErrorCode::NotFound);
    let blind = Arc::new(chrome().with_permissions(false, true));
    let core = reading("computer-page-blind", &blind);
    let unread = page(&core, MIRA, json!({ "pid": 700, "path": [] }));
    assert_eq!(refused(unread), ErrorCode::PermissionDenied);
}
