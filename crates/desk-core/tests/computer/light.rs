//! Where an agent's light stands (ADR 0925): the core says, in the process and never on an event,
//! where the act goes before it says that it acts; a drag takes it along and the pointer given back
//! does not, a control pressed by name or filled in has it with no pointer taken, one that moved
//! while the card was up has it where it is now. On other apps' windows: `light_windows.rs`.

use std::sync::Arc;
use std::time::Duration;

use desk_bridge::BridgeEvent;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_computer::{Place, Point, Rect, SystemClock};
use desk_core::{ComputerHand, Core};
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

pub(super) const SECOND: Duration = Duration::from_secs(1);

/// Safari in front with a button and a field, TextEdit beside it.
pub(super) fn page() -> FakeComputer {
    let button = Element::new("AXButton").title("Send");
    let button = button.frame(Rect::new(100.0, 100.0, 80.0, 24.0));
    let field = Element::new("AXTextField").title("To");
    let field = field.frame(Rect::new(100.0, 200.0, 300.0, 22.0));
    let window = Node::new(Element::new("AXWindow").title("Mail"));
    let window = window.with(vec![Node::new(button), Node::new(field)]);
    let app = Node::new(Element::new("AXApplication").title("Safari"));
    fake_computer().with_tree(412, app.with(vec![window]))
}

pub(super) fn seat(name: &str, fake: FakeComputer) -> (Core, Arc<FakeComputer>) {
    let fake = Arc::new(fake.with_clock(Arc::new(SystemClock::new())));
    let core = core(&home(name), &fake);
    grant(&core, MIRA, control(None));
    grant(&core, APP, control(None));
    (core, fake)
}

/// `act` as Mira's, allowed, and where the light was at each `computer.activity` it told.
pub(super) fn mira(core: &Core, method: &str, mut params: Value) -> Vec<(String, Option<Point>)> {
    params["scope"] = control(None);
    let deliveries = core.events().subscribe_addressed();
    let activity = |event: &BridgeEvent| matches!(event, BridgeEvent::ComputerActivity(_));
    let told = core.events().subscribe_to(activity);
    let at = std::thread::scope(|s| {
        let watching = s.spawn(move || {
            let mut at = Vec::new();
            while let Ok(event) = told.recv_timeout(SECOND * 10) {
                let place = core.computer_hand(SECOND).place.hand;
                let event = serde_json::to_value(event).unwrap();
                let state = event["data"]["state"].as_str().unwrap().to_owned();
                let ended = ["done", "failed"].contains(&state.as_str());
                assert!(!event.to_string().contains("\"x\""), "no place on it");
                at.push((state, place));
                if ended {
                    break;
                }
            }
            at
        });
        let (_, done) = held(core, &deliveries, "once", || {
            call(core, MIRA, method, params)
        });
        done.unwrap();
        watching.join().unwrap()
    });
    assert_eq!(at.first().map(|(state, _)| state.as_str()), Some("acting"));
    at
}

#[test]
fn before_any_act_there_is_no_place() {
    let (core, _) = seat("computer-light-none", page());
    let hand = core.computer_hand(SECOND);
    assert_eq!(hand.place, Place::default());
    let nothing = Core::new(roots(&home("computer-light-driverless")));
    assert_eq!(nothing.computer_hand(SECOND), ComputerHand::default());
}

#[test]
fn it_is_where_she_clicks_and_stays_when_the_pointer_goes_back_to_the_person() {
    let (core, fake) = seat("computer-light-click", page());
    let theirs = Point::new(610.0, 420.0);
    fake.press_at(theirs);
    fake.touch();
    std::thread::sleep(Duration::from_millis(1_050));
    let told = mira(
        &core,
        "computer.input.click",
        json!({ "x": 90.0, "y": 80.0 }),
    );
    let pressed = Some(Point::new(90.0, 80.0));
    assert!(told.iter().all(|(_, at)| *at == pressed), "{told:?}");
    assert_eq!(fake.pointer(), theirs);
    let place = core.computer_hand(SECOND).place;
    assert_eq!((place.hand, place.put), (pressed, Some(theirs)));
}

#[test]
fn it_goes_with_a_drag_to_its_end() {
    let (core, _) = seat("computer-light-drag", page());
    let at = |x: f64| json!({ "x": x, "y": 300.0 });
    let drag = json!({ "from": at(100.0), "to": at(500.0) });
    mira(&core, "computer.input.drag", drag);
    let end = Some(Point::new(500.0, 300.0));
    assert_eq!(core.computer_hand(SECOND).place.hand, end);
}

#[test]
fn a_press_by_name_and_a_field_filled_in_show_on_the_control_and_leave_the_pointer() {
    let (core, fake) = seat("computer-light-named", page());
    let element = |path: &[u32], role: &str| json!({ "pid": 412, "path": path, "role": role });
    let press = json!({ "element": element(&[0, 0], "AXButton"), "action": "press" });
    let told = mira(&core, "computer.ax.perform", press);
    let middle = Some(Point::new(140.0, 112.0));
    assert!(told.iter().all(|(_, at)| *at == middle), "{told:?}");
    let set = json!({ "element": element(&[0, 1], "AXTextField"), "value": "mina" });
    let told = mira(&core, "computer.ax.set", set);
    let end = Some(Point::new(386.0, 211.0));
    assert!(told.iter().all(|(_, at)| *at == end), "{told:?}");
    assert!(fake.posted().is_empty(), "no pointer was taken");
    assert_eq!(core.computer_hand(SECOND).place.put, None);
}

#[test]
fn a_control_that_moved_while_the_card_was_up_has_it_where_it_is_now() {
    let (core, fake) = seat("computer-light-moved", page());
    let deliveries = core.events().subscribe_addressed();
    let element = json!({ "pid": 412, "path": [0, 0], "role": "AXButton" });
    let press = json!({ "element": element, "action": "press", "scope": control(None) });
    std::thread::scope(|s| {
        let acting = s.spawn(|| call(&core, MIRA, "computer.ax.perform", press));
        let approval = wait_for(&deliveries, "perm.approval");
        // The person moves the window before they answer.
        let button = Element::new("AXButton").title("Send");
        let button = button.frame(Rect::new(300.0, 500.0, 80.0, 24.0));
        let window = Node::new(Element::new("AXWindow").title("Mail"));
        let app = Node::new(Element::new("AXApplication").title("Safari"));
        fake.show(412, app.with(vec![window.with(vec![Node::new(button)])]));
        approve_as_desk(&core, &approval, "once");
        acting.join().unwrap().unwrap();
    });
    let now = Some(Point::new(340.0, 512.0));
    assert_eq!(core.computer_hand(SECOND).place.hand, now);
}

#[test]
fn it_tells_the_persons_hands_from_hers() {
    let (core, fake) = seat("computer-light-person", page());
    assert_eq!(core.computer_hand(SECOND).person, Some(false));
    fake.touch();
    assert_eq!(core.computer_hand(SECOND).person, Some(true));
    std::thread::sleep(Duration::from_millis(1_050));
    mira(
        &core,
        "computer.input.click",
        json!({ "x": 90.0, "y": 80.0 }),
    );
    let after = core.computer_hand(SECOND).person;
    assert_eq!(after, Some(false), "her click is not the person's");
}

#[test]
fn each_step_sets_it_off_and_says_whether_it_presses() {
    let (core, _) = seat("computer-light-steps", page());
    let stride = || core.computer_hand(SECOND).place.stride;
    mira(
        &core,
        "computer.input.click",
        json!({ "x": 90.0, "y": 80.0 }),
    );
    assert_eq!((stride().nth, stride().presses), (1, true));
    mira(&core, "computer.input.keys", json!({ "keys": ["cmd+l"] }));
    assert_eq!((stride().nth, stride().presses), (2, false));
    assert!(!stride().along, "no window has it");
}

#[test]
fn an_act_that_goes_nowhere_and_one_of_the_persons_own_have_none() {
    let (core, _) = seat("computer-light-own", page());
    mira(&core, "computer.apps.quit", json!({ "pid": 530 }));
    assert_eq!(core.computer_hand(SECOND).place.hand, None);
    let nth = core.computer_hand(SECOND).place.stride.nth;
    let click = json!({ "x": 90.0, "y": 80.0, "scope": control(None) });
    call(&core, APP, "computer.input.click", click).unwrap();
    let after = core.computer_hand(SECOND).place.stride.nth;
    assert_eq!(after, nth, "no step of an agent's");
}
