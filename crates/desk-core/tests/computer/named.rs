//! What an agent's act costs and hits is the desk's to say (ADR 0896): the card names the control
//! under the point and its app in the desk's language, with the whole text it types; a costly name
//! asks at every call whatever was allowed before; and what stays the person's is refused with no
//! card at all.

use std::sync::Arc;

use desk_bridge::ErrorCode;
use desk_computer::Rect;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

const KAKAO: &str = "com.kakao.KakaoTalkMac";
const TERMINAL: &str = "com.apple.Terminal";

/// Safari in front with a button 삭제 at (0…200, 50…150) and a button 새로 고침 beside it.
fn buttons() -> Arc<FakeComputer> {
    let button = |title: &str| Element::new("AXButton").title(title);
    Arc::new(
        fake_computer()
            .with_hit(Rect::new(0.0, 50.0, 200.0, 100.0), button("삭제"))
            .with_hit(Rect::new(200.0, 50.0, 200.0, 100.0), button("새로 고침")),
    )
}

/// `name` in front, the keys in `field` of its window.
fn typing(name: &str, id: &str, field: Element) -> Arc<FakeComputer> {
    let page = Node::new(Element::new("AXWindow").title("창")).with(vec![Node::new(field)]);
    Arc::new(
        FakeComputer::new()
            .with_apps(vec![app(700, name, id, true)])
            .with_windows(vec![window(3, 700, name, id, 0.0)])
            .with_tree(
                700,
                Node::new(Element::new("AXApplication").title(name)).with(vec![page]),
            )
            .with_focus(Some(vec![0]), Some(vec![0, 0])),
    )
}

fn in_korean(core: &Core) {
    let korean = json!({ "key": "language", "value": "ko" });
    call(core, "desk", "settings.set", korean).unwrap();
}

fn type_in(core: &Core, text: &str) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "text": text, "scope": control(None) });
    call(core, MIRA, "computer.input.type", params)
}

fn keys(core: &Core, chord: &str) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "keys": [chord], "scope": control(None) });
    call(core, MIRA, "computer.input.keys", params)
}

fn card(approval: &Seen) -> &str {
    approval.data()["preview"]["text"].as_str().unwrap()
}

#[test]
fn a_click_by_point_is_named_and_its_cost_is_the_buttons() {
    let (home, fake) = (home("computer-named"), buttons());
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    in_korean(&core);
    let (approval, done) = held(&core, &deliveries, "once", || {
        click(&core, MIRA, 100.0, control(None))
    });
    assert_eq!(card(&approval), "Safari에서 “삭제” 버튼 클릭");
    assert_eq!(approval.data()["risk"], "delete");
    assert_eq!(
        done.unwrap()["summary"],
        "click \"삭제\" (button) at (100, 100) in Safari",
        "the agent is told in English"
    );
    let (approval, _) = held(&core, &deliveries, "deny", || {
        click(&core, MIRA, 300.0, control(None))
    });
    assert_eq!(card(&approval), "Safari에서 “새로 고침” 버튼 클릭");
    assert!(
        approval.data().get("risk").is_none(),
        "nothing says it costs"
    );
}

#[test]
fn the_card_shows_the_whole_text_and_return_sends_it_in_a_messenger() {
    let field = Element::new("AXTextArea").title("메시지 입력");
    let (home, fake) = (
        home("computer-named-text"),
        typing("카카오톡", KAKAO, field),
    );
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    in_korean(&core);
    let text = "내일 3시에 봐요\n장소는 그대로예요";
    let (approval, _) = held(&core, &deliveries, "deny", || type_in(&core, text));
    let shown = card(&approval).to_owned();
    assert!(shown.starts_with("카카오톡에서 "), "{shown}");
    assert!(shown.contains("메시지 입력"), "the field: {shown}");
    assert!(shown.ends_with(text), "all of it, as typed: {shown}");
    assert_eq!(approval.data()["risk"], "send", "the line break sends");

    let (approval, _) = held(&core, &deliveries, "deny", || keys(&core, "return"));
    assert_eq!(approval.data()["risk"], "send");
    let (approval, _) = held(&core, &deliveries, "deny", || type_in(&core, "안녕"));
    assert!(approval.data().get("risk").is_none(), "nothing is sent yet");
}

#[test]
fn return_runs_a_line_in_a_terminal() {
    let field = Element::new("AXTextArea").title("shell");
    let (home, fake) = (
        home("computer-named-shell"),
        typing("Terminal", TERMINAL, field),
    );
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    for act in ["return", "ctrl+return"] {
        let (approval, _) = held(&core, &deliveries, "deny", || keys(&core, act));
        assert_eq!(approval.data()["risk"], "run", "{act}");
    }
    let (approval, _) = held(&core, &deliveries, "deny", || type_in(&core, "ls\n"));
    assert_eq!(approval.data()["risk"], "run");
}

#[test]
fn a_password_is_on_no_card_and_in_no_run() {
    let field = Element::new("AXTextField")
        .subrole("AXSecureTextField")
        .title("Password");
    let (home, fake) = (
        home("computer-named-secret"),
        typing("Safari", SAFARI, field),
    );
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    let (approval, done) = held(&core, &deliveries, "once", || type_in(&core, "hunter2"));
    assert!(
        !approval.event.to_string().contains("hunter2"),
        "{:?}",
        approval.event
    );
    assert!(card(&approval).contains("Password"), "the field is named");
    let done = done.unwrap();
    assert!(!done.to_string().contains("hunter2"), "{done}");
    let kept = serde_json::to_string(&runs(&core)).unwrap();
    assert!(!kept.contains("hunter2"), "{kept}");
    assert_eq!(fake.typed(), "hunter2", "it was typed");
}

#[test]
fn what_stays_the_persons_is_refused_with_no_card() {
    let dialog = |id: &str, name: &str| {
        Arc::new(
            FakeComputer::new()
                .with_apps(vec![app(900, name, id, true)])
                .with_windows(vec![window(3, 900, name, id, 0.0)]),
        )
    };
    let refused = |fake: Arc<FakeComputer>, says: &str| {
        let home = home("computer-doors");
        let core = core(&home, &fake);
        let deliveries = core.events().subscribe_addressed();
        grant(&core, MIRA, control(None));
        for act in [
            click(&core, MIRA, 100.0, control(None)),
            type_in(&core, "secret"),
            keys(&core, "return"),
        ] {
            let error = act.unwrap_err();
            assert_eq!(error.code, ErrorCode::PermissionDenied, "{}", error.message);
            assert!(error.message.contains(says), "{}", error.message);
        }
        assert!(named(&deliveries, "perm.approval").is_empty(), "no card");
        assert!(fake.posted().is_empty(), "nothing was sent");
        assert!(runs(&core).iter().all(|run| run["state"] == "failed"));
    };
    refused(
        dialog("com.apple.SecurityAgent", "SecurityAgent"),
        "dialogs are the person's",
    );
    refused(
        dialog("com.1password.1password", "1Password"),
        "passwords and the keychain",
    );
    // A settings pane that guards the computer, told by the row chosen.
    let row = Element::new("AXRow")
        .title("개인정보 보호 및 보안")
        .selected(true);
    let list = Node::new(Element::new("AXWindow").title("시스템 설정")).with(vec![Node::new(row)]);
    let settings = FakeComputer::new()
        .with_apps(vec![app(
            900,
            "System Settings",
            "com.apple.systempreferences",
            true,
        )])
        .with_windows(vec![window(
            3,
            900,
            "System Settings",
            "com.apple.systempreferences",
            0.0,
        )])
        .with_tree(
            900,
            Node::new(Element::new("AXApplication")).with(vec![list]),
        );
    refused(Arc::new(settings), "guards the computer");
}

#[test]
fn a_dialog_that_comes_up_takes_the_keys_from_the_app_in_front() {
    let (home, fake) = (home("computer-doors-up"), buttons());
    let core = core(&home, &fake);
    grant(&core, MIRA, control(None));
    let mut up = window(90, 901, "SecurityAgent", "com.apple.SecurityAgent", 200.0);
    up.layer = 8;
    let fake_windows = vec![up, window(7, 412, "Safari", SAFARI, 0.0)];
    fake.set_windows(fake_windows);
    let refused = keys(&core, "return").unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(fake.posted().is_empty());
}
