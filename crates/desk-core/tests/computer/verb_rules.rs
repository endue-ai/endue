//! An app's verb is held to what any act is (ADR 0899): it borrows the person's hands on a card, it
//! goes into no password manager, its card says what it costs, and the agent is told what it
//! changed.

use std::sync::Arc;

use desk_bridge::{BridgeError, ErrorCode};
use desk_computer::SystemClock;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::{Call, FakeComputer};
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

const ERIS: &str = "agent:eris";
const MAIL: &str = "com.apple.mail";
const SAFE: &str = "com.1password.1password";

fn page(app: &str, titles: &[&str]) -> Node {
    let button = |title: &&str| Node::new(Element::new("AXButton").title(*title));
    let window = Node::new(Element::new("AXWindow").title("창"));
    Node::new(Element::new("AXApplication").title(app))
        .with(vec![window.with(titles.iter().map(button).collect())])
}

/// Safari in front; Mail and 1Password behind it.
fn apps() -> FakeComputer {
    fake_computer()
        .with_apps(vec![
            app(412, "Safari", SAFARI, true),
            app(650, "Mail", MAIL, false),
            app(660, "1Password", SAFE, false),
        ])
        .with_tree(650, page("Mail", &["새로운 메시지"]))
}

fn verb(core: &Core, who: &str, app: &str, verb: &str) -> Result<Value, BridgeError> {
    let params = json!({ "app": app, "verb": verb, "scope": control(None) });
    call(core, who, "computer.do", params)
}

fn mira(tag: &str, fake: &Arc<FakeComputer>) -> Core {
    let core = core(&home(tag), fake);
    grant(&core, MIRA, control(None));
    core
}

#[test]
fn a_verb_borrows_the_persons_hands_before_it_brings_its_app_forward() {
    let fake = Arc::new(apps().with_clock(Arc::new(SystemClock::new())));
    let core = mira("verb-borrow", &fake);
    let deliveries = core.events().subscribe_addressed();
    fake.touch();
    let (approval, denied) = held(&core, &deliveries, "deny", || {
        verb(&core, MIRA, MAIL, "new")
    });
    let preview = approval.data()["preview"]["text"].as_str().unwrap();
    assert!(
        preview.starts_with("borrow your mouse and keyboard: make a new one in Mail"),
        "{preview}"
    );
    assert_eq!(denied.unwrap_err().code, ErrorCode::PermissionDenied);
    assert!(fake.acts().is_empty(), "{:?}", fake.acts());

    // Lent, it still waits until they let go, and only then does Mail come forward.
    fake.touch();
    let start = std::time::Instant::now();
    let (_, done) = held(&core, &deliveries, "once", || {
        verb(&core, MIRA, MAIL, "new")
    });
    done.unwrap();
    assert!(start.elapsed() >= std::time::Duration::from_millis(900));
    assert!(matches!(fake.acts().first(), Some(Call::App(650, _))));
}

#[test]
fn a_verb_goes_into_no_password_manager() {
    let fake = Arc::new(apps());
    let core = mira("verb-doors", &fake);
    let deliveries = core.events().subscribe_addressed();
    let refused = verb(&core, MIRA, SAFE, "tab.new").unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(refused.message.contains("passwords"), "{}", refused.message);
    assert!(named(&deliveries, "perm.approval").is_empty(), "no card");
    assert!(fake.acts().is_empty());
}

#[test]
fn a_verb_is_asked_in_the_persons_words_with_all_it_types() {
    let fake = Arc::new(apps());
    let core = mira("verb-words", &fake);
    let korean = json!({ "key": "language", "value": "ko" });
    call(&core, "desk", "settings.set", korean).unwrap();
    let deliveries = core.events().subscribe_addressed();
    let about = "찾을 글 ".repeat(20);
    let params = json!({ "app": MAIL, "verb": "find", "about": about, "scope": control(None) });
    let (approval, done) = held(&core, &deliveries, "once", || {
        call(&core, MIRA, "computer.do", params)
    });
    let card = approval.data()["preview"]["text"].as_str().unwrap();
    assert!(card.starts_with("Mail에서 찾기: “찾을 글"), "{card}");
    assert!(card.ends_with(about.trim()), "all of it: {card}");
    let told = done.unwrap()["summary"].as_str().unwrap().to_owned();
    assert!(
        told.starts_with("find in Mail"),
        "the agent and the log: {told}"
    );
}

#[test]
fn a_verb_waits_while_a_dialog_of_the_system_is_up() {
    let fake = Arc::new(apps());
    let core = mira("verb-dialog", &fake);
    let mut up = window(90, 901, "SecurityAgent", "com.apple.SecurityAgent", 200.0);
    up.layer = 8;
    fake.set_windows(vec![up]);
    let refused = verb(&core, MIRA, MAIL, "new").unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(
        refused.message.contains("dialogs are the person's"),
        "{}",
        refused.message
    );
    assert!(fake.acts().is_empty());
}

#[test]
fn a_send_says_it_sends_and_the_agent_is_told_what_changed() {
    let fake = Arc::new(apps());
    let core = mira("verb-risk", &fake);
    let deliveries = core.events().subscribe_addressed();
    let (approval, _) = held(&core, &deliveries, "deny", || {
        verb(&core, MIRA, MAIL, "send")
    });
    assert_eq!(approval.data()["risk"], "send");
    let (approval, done) = held(&core, &deliveries, "once", || {
        verb(&core, MIRA, MAIL, "new")
    });
    assert!(approval.data().get("risk").is_none());
    assert_eq!(done.unwrap()["outcome"], "same", "nothing came up");

    grant(&core, ERIS, control(None));
    let never = json!({ "key": "eris.approvals", "value": "never" });
    call(&core, "desk", "settings.set", never).unwrap();
    // Each of the chord's keys that comes up may be what shows it.
    fake.after(650, page("Mail", &["새로운 메시지", "보내기"]));
    let done = verb(&core, ERIS, MAIL, "new").unwrap();
    assert_eq!(done["outcome"], "changed");
}
