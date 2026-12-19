//! Watching the person do a task once (ADR 0833): looks at the app in front, its focused element
//! and the count of presses become steps by app, role and title; the desk's own windows never do,
//! a press with nothing named under it is left, and a secure field's value is never written.

use desk_computer::apps::App;
use desk_computer::ax::Element;
use desk_computer::steps::{Doing, Named, Step, StepApp};
use desk_computer::watch::{Look, Watcher};

const DESK: i32 = 1;

fn app(pid: i32, name: &str, bundle: &str) -> App {
    App {
        pid,
        name: name.to_owned(),
        bundle_id: Some(bundle.to_owned()),
        path: None,
        active: true,
        hidden: false,
        regular: true,
    }
}

fn numbers() -> App {
    app(40, "Numbers", "com.apple.Numbers")
}

fn desk() -> App {
    app(DESK, "endue", "ai.endue.desk")
}

fn week(value: &str) -> Element {
    let mut field = Element::new("AXTextField").title("Week").value(value);
    field.path = vec![0, 2];
    field
}

fn export() -> Element {
    Element::new("AXButton").title("Export")
}

fn look(front: &App, focus: Option<Element>, presses: u64) -> Look {
    Look {
        front: Some(front.clone()),
        focus,
        presses,
        pressed: None,
        again: None,
    }
}

fn step(doing: Doing, element: Option<(&str, &str)>) -> Step {
    Step {
        app: StepApp::of(&numbers()).unwrap(),
        element: element.map(|(role, title)| Named {
            role: role.to_owned(),
            title: Some(title.to_owned()),
        }),
        doing,
    }
}

#[test]
fn a_field_typed_into_and_a_button_pressed_are_a_set_and_a_press() {
    let mut watcher = Watcher::new(DESK);
    watcher.look(look(&numbers(), None, 7));
    watcher.look(look(&numbers(), Some(week("50")), 8));
    watcher.look(look(&numbers(), Some(week("5")), 8));
    watcher.look(look(&numbers(), Some(week("51")), 8));
    let mut pressed = look(&numbers(), Some(week("51")), 9);
    pressed.pressed = Some((numbers(), export()));
    watcher.look(pressed);
    let (steps, left) = watcher.finish();
    assert_eq!(
        steps,
        [
            step(Doing::Open, None),
            step(Doing::Set("51".to_owned()), Some(("AXTextField", "Week"))),
            step(Doing::Press, Some(("AXButton", "Export"))),
        ],
        "the press into the field moved only the focus; the set came before the press"
    );
    assert_eq!(
        left, 1,
        "the press into the field had nothing named under it"
    );
}

#[test]
fn a_field_left_unchanged_is_no_step_and_the_last_keys_count_when_the_focus_moves() {
    let mut watcher = Watcher::new(DESK);
    watcher.look(look(&numbers(), Some(week("50")), 0));
    watcher.look(look(&numbers(), Some(week("50")), 0));
    let mut total = Element::new("AXTextField").title("Total").value("");
    total.path = vec![0, 3];
    let mut moved = look(&numbers(), Some(total), 0);
    moved.again = Some(week("50"));
    watcher.look(moved);
    assert_eq!(
        watcher.steps(),
        [step(Doing::Open, None)],
        "nothing changed"
    );

    let mut watcher = Watcher::new(DESK);
    watcher.look(look(&numbers(), Some(week("50")), 0));
    watcher.look(look(&numbers(), Some(week("5")), 0));
    let mut moved = look(&numbers(), None, 0);
    moved.again = Some(week("52"));
    watcher.look(moved);
    let (steps, _) = watcher.finish();
    assert_eq!(
        steps[1],
        step(Doing::Set("52".to_owned()), Some(("AXTextField", "Week"))),
        "the field read again when the focus left holds the last keys"
    );
}

#[test]
fn the_desk_where_the_person_says_done_is_never_a_step() {
    let mut watcher = Watcher::new(DESK);
    watcher.look(look(&numbers(), None, 0));
    let mut done = look(&desk(), None, 1);
    done.pressed = Some((desk(), Element::new("AXButton").title("Done")));
    watcher.look(done);
    let (steps, left) = watcher.finish();
    assert_eq!(steps, [step(Doing::Open, None)]);
    assert_eq!(left, 0);
}

#[test]
fn a_press_on_another_apps_window_opens_it_first() {
    let mut watcher = Watcher::new(DESK);
    watcher.look(look(&numbers(), None, 3));
    let mail = app(41, "Mail", "com.apple.mail");
    let mut pressed = look(&numbers(), None, 4);
    pressed.pressed = Some((mail.clone(), Element::new("AXButton").title("Send")));
    watcher.look(pressed);
    watcher.look(look(&mail, None, 4));
    let (steps, _) = watcher.finish();
    let doings: Vec<_> = steps
        .iter()
        .map(|s| (s.app.name.as_str(), s.doing.clone()))
        .collect();
    assert_eq!(
        doings,
        [
            ("Numbers", Doing::Open),
            ("Mail", Doing::Open),
            ("Mail", Doing::Press)
        ],
        "Mail came in front with the press: no second open"
    );
}

#[test]
fn a_secure_fields_value_is_never_read_into_a_step() {
    let mut watcher = Watcher::new(DESK);
    let mut password = Element::new("AXSecureTextField")
        .title("Password")
        .value("••••");
    password.path = vec![0, 1];
    watcher.look(look(&numbers(), Some(password.clone()), 0));
    password.value = Some("•••••••".to_owned());
    watcher.look(look(&numbers(), Some(password), 0));
    watcher.look(look(&numbers(), None, 0));
    let (steps, left) = watcher.finish();
    assert_eq!(steps, [step(Doing::Open, None)]);
    assert_eq!(left, 1, "the secure field is left once");
}

#[test]
fn many_presses_in_one_look_are_one_press() {
    let mut watcher = Watcher::new(DESK);
    watcher.look(look(&numbers(), None, 0));
    let mut double = look(&numbers(), None, 2);
    double.pressed = Some((numbers(), export()));
    watcher.look(double);
    let (steps, _) = watcher.finish();
    assert_eq!(steps.len(), 2, "{steps:?}");
}
