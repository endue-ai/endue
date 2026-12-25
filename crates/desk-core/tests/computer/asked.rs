//! A press whose button does not say what it costs (ADR 0896): "OK" is asked with the question over
//! it at every call, Return by the button it presses, and a chord that the ones before it led to a
//! costly button is not sent.

use std::sync::Arc;

use desk_bridge::{BridgeError, ErrorCode};
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

const SURE: &str = "이 사진 3장을 삭제할까요?";
const YES: [u32; 3] = [0, 0, 2];

fn button(name: &str) -> Node {
    Node::new(Element::new("AXButton").title(name))
}

/// Safari with a sheet that says `question` over 취소 and 확인.
fn asks(question: &str) -> Node {
    let text = Node::new(Element::new("AXStaticText").value(question));
    let sheet = Node::new(Element::new("AXSheet")).with(vec![text, button("취소"), button("확인")]);
    let window = Node::new(Element::new("AXWindow").title("사진")).with(vec![sheet]);
    Node::new(Element::new("AXApplication").title("Safari")).with(vec![window])
}

fn sheet(question: &str) -> FakeComputer {
    fake_computer().with_tree(412, asks(question))
}

/// A core with Eris's agent let in, speaking Korean.
fn ready(name: &str, fake: &Arc<FakeComputer>) -> Core {
    let core = core(&home(name), fake);
    grant(&core, MIRA, control(None));
    let korean = json!({ "key": "language", "value": "ko" });
    call(&core, "desk", "settings.set", korean).unwrap();
    core
}

fn press(core: &Core, path: &[u32]) -> Result<Value, BridgeError> {
    let element = json!({ "pid": 412, "path": path, "role": "AXButton" });
    let params = json!({ "element": element, "action": "press", "scope": control(None) });
    call(core, MIRA, "computer.ax.perform", params)
}

fn keys(core: &Core, chords: &[&str]) -> Result<Value, BridgeError> {
    let params = json!({ "keys": chords, "scope": control(None) });
    call(core, MIRA, "computer.input.keys", params)
}

fn card(approval: &Seen) -> &str {
    approval.data()["preview"]["text"].as_str().unwrap()
}

#[test]
fn a_plain_yes_is_asked_with_the_question_over_it() {
    let fake = Arc::new(sheet(SURE));
    let core = ready("computer-asked", &fake);
    let deliveries = core.events().subscribe_addressed();
    let (approval, done) = held(&core, &deliveries, "once", || press(&core, &YES));
    assert_eq!(
        card(&approval),
        format!("Safari에서 “확인” 버튼 누르기\n“{SURE}”")
    );
    assert_eq!(approval.data()["risk"], "delete");
    assert!(
        approval.data().get("untilStopApp").is_none(),
        "asked at every call"
    );
    done.unwrap();
    // The way out of it, and a question that costs nothing, are asked as any press is.
    let (approval, _) = held(&core, &deliveries, "deny", || press(&core, &[0, 0, 1]));
    assert!(approval.data().get("risk").is_none());
    fake.show(412, asks("지금 새로 고칠까요?"));
    let (approval, _) = held(&core, &deliveries, "deny", || press(&core, &YES));
    assert!(approval.data().get("risk").is_none());
    assert_eq!(card(&approval), "Safari에서 “확인” 버튼 누르기");
}

#[test]
fn another_question_under_the_same_button_by_the_time_of_the_answer_is_not_agreed_to() {
    let fake = Arc::new(sheet("지금 새로 고칠까요?"));
    let core = ready("computer-asked-late", &fake);
    let deliveries = core.events().subscribe_addressed();
    let done = std::thread::scope(|s| {
        let acting = s.spawn(|| press(&core, &YES));
        let approval = wait_for(&deliveries, "perm.approval");
        fake.show(412, asks(SURE));
        approve_as_desk(&core, &approval, "once");
        acting.join().unwrap()
    });
    let error = done.unwrap_err();
    assert_eq!(error.code, ErrorCode::NotFound, "{}", error.message);
    assert!(
        error.message.contains("another question"),
        "{}",
        error.message
    );
    assert!(fake.acts().is_empty(), "nothing was pressed");
}

#[test]
fn return_is_asked_by_the_button_it_presses() {
    let fake = Arc::new(sheet(SURE).with_default_button(YES.to_vec()));
    let core = ready("computer-asked-return", &fake);
    let deliveries = core.events().subscribe_addressed();
    let (approval, _) = held(&core, &deliveries, "deny", || keys(&core, &["return"]));
    assert_eq!(approval.data()["risk"], "delete");
    assert_eq!(
        card(&approval),
        format!("Safari에서 “확인” 버튼에서 return 키 누르기\n“{SURE}”")
    );
}

#[test]
fn a_chord_that_reaches_a_costly_button_no_card_named_is_not_sent() {
    let field = Node::new(Element::new("AXTextField").title("제목"));
    let page =
        Node::new(Element::new("AXWindow")).with(vec![field, button("보내기"), button("닫기")]);
    let root = Node::new(Element::new("AXApplication").title("Safari")).with(vec![page]);
    let fake = Arc::new(
        fake_computer()
            .with_tree(412, root)
            .with_focus(Some(vec![0]), Some(vec![0, 0])),
    );
    let core = ready("computer-asked-tab", &fake);
    let deliveries = core.events().subscribe_addressed();
    let tab = |to: u32| {
        fake.move_focus(Some(vec![0]), Some(vec![0, 0]));
        fake.leads_to(vec![0, to]);
        let before = fake.posted().len();
        let (approval, done) = held(&core, &deliveries, "once", || {
            keys(&core, &["tab", "return"])
        });
        assert!(approval.data().get("risk").is_none(), "no key says so yet");
        (done, fake.posted().len() - before)
    };
    let (done, sent) = tab(1);
    let error = done.unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled, "{}", error.message);
    for says in ["보내기", "may send", "a call of its own"] {
        assert!(error.message.contains(says), "{}", error.message);
    }
    let (done, whole) = tab(2);
    done.unwrap();
    assert_eq!((sent, whole), (2, 4), "the Tab alone, and both keys");
}

#[test]
fn a_line_break_in_a_page_s_comment_sends_it() {
    let area = |name: &str| Node::new(Element::new("AXTextArea").title(name));
    let page = Node::new(Element::new("AXWindow")).with(vec![area("댓글 추가"), area("본문")]);
    let root = Node::new(Element::new("AXApplication").title("Safari")).with(vec![page]);
    let fake = Arc::new(
        fake_computer()
            .with_tree(412, root)
            .with_focus(Some(vec![0]), Some(vec![0, 0])),
    );
    let core = ready("computer-asked-comment", &fake);
    let deliveries = core.events().subscribe_addressed();
    let type_in = |text: &str| {
        let params = json!({ "text": text, "scope": control(None) });
        let (approval, _) = held(&core, &deliveries, "deny", || {
            call(&core, MIRA, "computer.input.type", params)
        });
        approval.data().get("risk").cloned()
    };
    assert_eq!(type_in("좋아요\n"), Some(json!("send")));
    assert_eq!(type_in("좋아요"), None);
    fake.move_focus(Some(vec![0]), Some(vec![0, 1]));
    assert_eq!(type_in("첫 줄\n둘째 줄"), None, "a letter goes on");
}

#[test]
fn an_icon_is_known_by_its_tooltip() {
    let mut icon = Element::new("AXButton");
    icon.help = Some("보내기".to_owned());
    let window = Node::new(Element::new("AXWindow")).with(vec![Node::new(icon)]);
    let root = Node::new(Element::new("AXApplication").title("Safari")).with(vec![window]);
    let fake = Arc::new(fake_computer().with_tree(412, root));
    let core = ready("computer-asked-icon", &fake);
    let deliveries = core.events().subscribe_addressed();
    let (approval, _) = held(&core, &deliveries, "deny", || press(&core, &[0, 0]));
    assert_eq!(approval.data()["risk"], "send");
    assert_eq!(card(&approval), "Safari에서 “보내기” 버튼 누르기");
}
