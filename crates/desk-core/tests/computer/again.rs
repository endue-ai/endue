//! The control a person was shown is the one an act reaches (ADR 0897): what the caller says it saw
//! at a point or in a field has to be there before anyone is asked, and the app, the window, the
//! control and the displays are looked at again once they answered. What moved on gets nothing.

use std::sync::Arc;

use desk_bridge::ErrorCode;
use desk_computer::Rect;
use desk_computer::ax::{Element, Node};
use desk_computer::screen::Display;
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

const AT: Rect = Rect {
    x: 0.0,
    y: 50.0,
    width: 200.0,
    height: 100.0,
};

fn page(fields: Vec<Element>) -> Node {
    let window = Node::new(Element::new("AXWindow").title("Start Page"));
    Node::new(Element::new("AXApplication").title("Safari")).with(vec![
        window.with(fields.into_iter().map(Node::new).collect()),
    ])
}

fn button(title: &str) -> Element {
    Element::new("AXButton").title(title).actions(&["AXPress"])
}

fn seen_click(core: &Core, role: &str, title: &str) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "x": 100.0, "y": 100.0, "seen": { "role": role, "title": title },
        "scope": control(None) });
    call(core, MIRA, "computer.input.click", params)
}

/// `act` waits on its card, `meanwhile` happens, the person says yes: what `act` came to.
fn answered(
    core: &Core,
    act: impl FnOnce() -> Result<Value, desk_bridge::BridgeError> + Send,
    meanwhile: impl FnOnce(),
) -> Result<Value, desk_bridge::BridgeError> {
    let deliveries = core.events().subscribe_addressed();
    std::thread::scope(|s| {
        let acting = s.spawn(act);
        let approval = wait_for(&deliveries, "perm.approval");
        meanwhile();
        approve_as_desk(core, &approval, "once");
        acting.join().unwrap()
    })
}

#[test]
fn a_point_with_another_control_than_the_one_seen_is_refused_before_a_card() {
    let home = home("computer-seen");
    let fake = Arc::new(fake_computer().with_hit(AT, button("삭제")));
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    let wrong = seen_click(&core, "AXButton", "저장").unwrap_err();
    assert_eq!(wrong.code, ErrorCode::NotFound);
    assert!(wrong.message.contains("삭제"), "{}", wrong.message);
    assert!(named(&deliveries, "perm.approval").is_empty());
    assert!(fake.posted().is_empty());
    let (_, right) = held(&core, &deliveries, "once", || {
        seen_click(&core, "button", "삭제")
    });
    assert!(right.is_ok(), "{right:?}");
}

#[test]
fn a_button_that_became_another_while_the_card_waited_is_not_clicked() {
    let home = home("computer-again");
    let fake = Arc::new(fake_computer().with_hit(AT, button("다음")));
    let core = core(&home, &fake);
    grant(&core, MIRA, control(None));
    let act = || click(&core, MIRA, 100.0, control(None));
    let refused = answered(&core, act, || fake.put_under(AT, button("결제"))).unwrap_err();
    assert_eq!(refused.code, ErrorCode::NotFound);
    assert!(refused.message.contains("결제"), "{}", refused.message);
    assert!(fake.posted().is_empty(), "nothing was sent");
    let run = &runs(&core)[0];
    assert_eq!(run["state"], "failed");
}

#[test]
fn a_window_that_came_over_the_point_is_not_clicked_even_of_the_same_app() {
    let home = home("computer-again-window");
    let fake = Arc::new(fake_computer());
    let core = core(&home, &fake);
    grant(&core, MIRA, control(None));
    let act = || click(&core, MIRA, 100.0, control(None));
    let refused = answered(&core, act, || {
        fake.set_windows(vec![
            window(8, 412, "Safari", SAFARI, 0.0),
            window(7, 412, "Safari", SAFARI, 0.0),
        ]);
    });
    assert_eq!(refused.unwrap_err().code, ErrorCode::NotFound);
    assert!(fake.posted().is_empty());
}

#[test]
fn typing_goes_only_into_the_field_it_was_meant_for() {
    let home = home("computer-again-field");
    let fields = vec![
        Element::new("AXTextField").title("제목"),
        Element::new("AXTextField").title("받는 사람"),
    ];
    let fake = Arc::new(
        fake_computer()
            .with_tree(412, page(fields))
            .with_focus(Some(vec![0]), Some(vec![0, 0])),
    );
    let core = core(&home, &fake);
    grant(&core, MIRA, control(None));
    let type_in = |seen: Value| {
        let params = json!({ "text": "회의록", "seen": seen, "scope": control(None) });
        call(&core, MIRA, "computer.input.type", params)
    };
    let title = json!({ "role": "AXTextField", "title": "제목" });
    let act = || type_in(title.clone());
    let to_the_next = || fake.move_focus(Some(vec![0]), Some(vec![0, 1]));
    let refused = answered(&core, act, to_the_next).unwrap_err();
    assert_eq!(refused.code, ErrorCode::NotFound);
    assert!(fake.typed().is_empty(), "the keys were in another field");
    // The caller saw the first field; the keys are in the second: no card.
    let refused = type_in(title.clone()).unwrap_err();
    assert_eq!(refused.code, ErrorCode::NotFound);
    fake.move_focus(Some(vec![0]), Some(vec![0, 0]));
    answered(&core, act, || ()).unwrap();
    assert_eq!(fake.typed(), "회의록");
}

#[test]
fn an_element_is_held_to_its_title_and_its_place() {
    let home = home("computer-again-element");
    let frame = Rect::new(10.0, 60.0, 80.0, 24.0);
    let fake = Arc::new(fake_computer().with_tree(412, page(vec![button("저장").frame(frame)])));
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    let press = |title: &str, y: f64| {
        let frame = json!({ "x": 10.0, "y": y, "width": 80.0, "height": 24.0 });
        let element = json!({ "pid": 412, "path": [0, 0], "role": "AXButton", "title": title,
            "frame": frame });
        let params = json!({ "element": element, "action": "press", "scope": control(None) });
        call(&core, MIRA, "computer.ax.perform", params)
    };
    for gone in [press("삭제", 60.0), press("저장", 400.0)] {
        assert_eq!(gone.unwrap_err().code, ErrorCode::NotFound);
    }
    assert!(named(&deliveries, "perm.approval").is_empty(), "no card");
    let (approval, done) = held(&core, &deliveries, "once", || press("저장", 60.0));
    assert!(
        approval.data()["preview"]["text"]
            .as_str()
            .unwrap()
            .contains("저장")
    );
    done.unwrap();
}

#[test]
fn a_point_seen_before_the_displays_moved_is_not_clicked() {
    let home = home("computer-again-displays");
    let fake = Arc::new(fake_computer());
    let core = core(&home, &fake);
    grant(&core, MIRA, control(None));
    grant(&core, MIRA, see(None));
    let look = || {
        call(
            &core,
            MIRA,
            "computer.screenshot",
            json!({ "scope": see(None) }),
        )
    };
    look().unwrap();
    let display = |id: u32, x: f64| Display {
        id,
        bounds: Rect::new(x, 0.0, 1440.0, 900.0),
        work: Rect::new(x, 0.0, 1440.0, 900.0),
        scale: 2.0,
        main: id == 1,
        builtin: id == 1,
    };
    fake.arrange(vec![display(1, 0.0), display(2, 1440.0)]);
    let act = || click(&core, MIRA, 100.0, control(None));
    let refused = act().unwrap_err();
    assert_eq!(refused.code, ErrorCode::Cancelled);
    assert!(
        refused.message.contains("look again"),
        "{}",
        refused.message
    );
    look().unwrap();
    answered(&core, act, || ()).unwrap();
}
