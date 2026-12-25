//! What an act changed, on a fake computer whose apps answer at once: changed, the same or unsure,
//! and the line on what the act was for.

use desk_bridge::ComputerOutcome;
use desk_computer::ax::{Element, ElementRef, Node, Setting};
use desk_computer::fake::FakeComputer;
use desk_computer::input::{Button, Mouse};
use desk_computer::keys::{Chord, Key, Modifiers};
use desk_computer::screen::{Screenshot, Target, Window};
use desk_computer::{Action, Point, Rect};

use super::*;

#[path = "outcome_quiet_tests.rs"]
mod quiet;

const PID: i32 = 412;

fn page(children: Vec<Element>) -> Node {
    let window = Element::new("AXWindow").title("설정");
    Node::new(Element::new("AXApplication").title("Safari")).with(vec![
        Node::new(window).with(children.into_iter().map(Node::new).collect()),
    ])
}

fn fake(before: Vec<Element>) -> FakeComputer {
    FakeComputer::new()
        .with_apps(vec![desk_computer::apps::App {
            pid: PID,
            name: "Safari".to_owned(),
            bundle_id: Some("com.apple.Safari".to_owned()),
            path: None,
            active: true,
            hidden: false,
            regular: true,
        }])
        .with_tree(PID, page(before))
        .with_focus(Some(vec![0]), None)
}

fn window(id: u32, pid: i32) -> Window {
    Window {
        id,
        pid,
        app: "App".to_owned(),
        bundle_id: None,
        title: Some("창".to_owned()),
        bounds: Rect::new(0.0, 0.0, 400.0, 300.0),
        layer: 0,
        on_screen: true,
        alpha: 1.0,
    }
}

fn click() -> Action {
    Action::Mouse(Mouse::Click {
        at: Point::new(10.0, 10.0),
        button: Button::Left,
        count: 1,
    })
}

/// The app as it is before `actions`, its window's picture beside its controls.
fn began(computer: &FakeComputer, actions: &[Action], aim: &Aim) -> Option<Watch> {
    let watch = Watch::begin(computer, actions, aim, Some(PID))?;
    Some(watch.seen(Face::of(computer, PID, None)))
}

/// What `action` answers when the app shows `before` and then `after`, aimed at the control `at`.
fn outcome(
    action: Action,
    at: Option<Element>,
    before: Vec<Element>,
    after: Vec<Element>,
) -> Outcome {
    let computer = fake(before);
    let aim = Aim {
        element: at,
        ..Aim::default()
    };
    let watch = began(&computer, &[action], &aim).expect("it shows something");
    computer.show(PID, page(after));
    watch.end(&computer, false).expect("it says what it saw")
}

fn command(key: Key) -> Action {
    let modifiers = Modifiers {
        command: true,
        ..Modifiers::default()
    };
    Action::Key(Chord { modifiers, key })
}

/// `element` where it stands in the page.
fn placed(mut element: Element, index: u32) -> Element {
    element.path = vec![0, index];
    element
}

fn checkbox(value: &str) -> Element {
    Element::new("AXCheckBox").title("알림 받기").value(value)
}

#[test]
fn a_slow_reading_is_part_of_the_time_between_two() {
    let ms = Duration::from_millis;
    for (took, left) in [
        (0, 40),
        (12, 28),
        (35, 5),
        (39, 5),
        (40, 5),
        (45, 5),
        (400, 5),
    ] {
        assert_eq!(rest(ms(took)), ms(left), "{took} ms");
    }
}

#[test]
fn a_window_that_looks_the_same_says_so_and_one_that_changed_too() {
    let button = Element::new("AXButton").title("저장");
    let same = outcome(click(), None, vec![button.clone()], vec![button.clone()]);
    assert_eq!((same.seen, same.note), (ComputerOutcome::Same, None));
    let gone = outcome(click(), None, vec![button], vec![]);
    assert_eq!(gone.seen, ComputerOutcome::Changed);
}

#[test]
fn a_checkbox_tells_whether_it_is_on_and_whether_it_moved() {
    let at = Some(placed(checkbox("0"), 0));
    let on = outcome(
        click(),
        at.clone(),
        vec![checkbox("0")],
        vec![checkbox("1")],
    );
    assert_eq!(on.note.as_deref(), Some("it is on"));
    let still = outcome(click(), at, vec![checkbox("0")], vec![checkbox("0")]);
    assert_eq!(still.seen, ComputerOutcome::Same);
    assert_eq!(still.note.as_deref(), Some("it is still off"));
}

#[test]
fn text_is_looked_for_in_its_field_and_a_password_is_never_told() {
    let field = |value: &str| Element::new("AXTextField").title("제목").value(value);
    let at = Some(placed(field(""), 0));
    let text = |text: &str| Action::Text(text.to_owned());
    let took = outcome(
        text("회의록 "),
        at.clone(),
        vec![field("")],
        vec![field("3월 회의록")],
    );
    assert_eq!(took.note.as_deref(), Some("the text is in the field"));
    let lost = outcome(text("회의록"), at.clone(), vec![field("")], vec![field("")]);
    assert_eq!(lost.seen, ComputerOutcome::Same);
    assert_eq!(
        lost.note.as_deref(),
        Some("the field does not show the text")
    );
    // A line break sends the line, and the field is empty again: nothing is said of it.
    let sent = outcome(text("안녕\n"), at, vec![field("")], vec![field("")]);
    assert_eq!(sent.note, None);
    let secret = |value: &str| {
        Element::new("AXTextField")
            .subrole("AXSecureTextField")
            .value(value)
    };
    let at = Some(placed(secret(""), 0));
    let typed = outcome(
        text("hunter2"),
        at,
        vec![secret("")],
        vec![secret("•••••••")],
    );
    assert_eq!((typed.seen, typed.note), (ComputerOutcome::Changed, None));
}

#[test]
fn a_set_field_that_shows_other_text_is_told() {
    let field = |value: &str| Element::new("AXTextField").value(value);
    let set = |value: &str| Action::Set {
        element: ElementRef::new(PID, vec![0, 0]),
        setting: Setting::Value(value.to_owned()),
    };
    let took = outcome(set("12"), None, vec![field("")], vec![field("12")]);
    assert_eq!(took.note.as_deref(), Some("the text is in the field"));
    let kept = outcome(set("13"), None, vec![field("")], vec![field("12")]);
    assert_eq!(kept.note.as_deref(), Some("the field shows other text"));
}

#[test]
fn a_scroll_says_whether_anything_moved() {
    let row = |y: f64| {
        Element::new("AXRow")
            .title("행")
            .frame(Rect::new(0.0, y, 100.0, 20.0))
    };
    let scroll = || {
        Action::Mouse(Mouse::Scroll {
            at: None,
            dx: 0,
            dy: -3,
        })
    };
    let moved = outcome(scroll(), None, vec![row(0.0)], vec![row(-60.0)]);
    assert_eq!(moved.note.as_deref(), Some("it moved"));
    let end = outcome(scroll(), None, vec![row(0.0)], vec![row(0.0)]);
    assert_eq!(end.seen, ComputerOutcome::Same);
    assert_eq!(
        end.note.as_deref(),
        Some("nothing moved: it may be at its end")
    );
}

#[test]
fn an_app_that_did_not_answer_is_unsure_unless_something_shows() {
    let button = Element::new("AXButton").title("저장");
    let silent = |after: Vec<Element>| {
        let computer = fake(vec![button.clone()]);
        let watch = Watch::app(&computer, PID, false);
        computer.show(PID, page(after));
        watch.end(&computer, true).unwrap()
    };
    let waits = silent(vec![button.clone()]);
    assert_eq!(waits.seen, ComputerOutcome::Unsure);
    assert!(waits.note.unwrap().contains("look first"));
    assert_eq!(silent(vec![]).seen, ComputerOutcome::Changed);
}

#[test]
fn an_app_nothing_can_read_is_unsure_and_a_dialog_of_another_process_is_a_change() {
    let blank = FakeComputer::new().with_windows(vec![window(1, PID)]);
    let begin = || began(&blank, &[click()], &Aim::default()).unwrap();
    assert_eq!(
        begin().end(&blank, false).unwrap().seen,
        ComputerOutcome::Unsure
    );
    let watch = begin();
    let blank = blank.with_windows(vec![window(2, 99), window(1, PID)]);
    assert_eq!(
        watch.end(&blank, false).unwrap().seen,
        ComputerOutcome::Changed
    );
}

#[test]
fn an_app_that_draws_its_own_page_is_told_by_its_picture() {
    let canvas = Element::new("AXGroup").title("슬라이드");
    let shot = |color| Screenshot::solid(Rect::new(0.0, 0.0, 400.0, 300.0), 0.5, color).unwrap();
    let computer = fake(vec![canvas]).with_windows(vec![window(1, PID)]);
    let look = |action: Action, before, after| {
        computer.paint(Target::Window(1), shot(before));
        let watch = began(&computer, &[action], &Aim::default()).unwrap();
        computer.paint(Target::Window(1), shot(after));
        watch.end(&computer, false).unwrap()
    };
    let (white, black) = ([255; 4], [0, 0, 0, 255]);
    let next = look(click(), white, black);
    assert_eq!(next.seen, ComputerOutcome::Unsure, "not in vain");
    assert!(next.note.unwrap().contains("look at it"));
    assert_eq!(look(click(), white, white).seen, ComputerOutcome::Same);
    // A page that scrolls in the picture alone did scroll.
    let scroll = Action::Mouse(Mouse::Scroll {
        at: None,
        dx: 0,
        dy: 3,
    });
    let moved = look(scroll, white, black);
    assert_eq!(moved.seen, ComputerOutcome::Changed);
    assert_eq!(moved.note.as_deref(), Some("it moved"));
}

#[test]
fn an_app_that_tells_nothing_is_waited_for_by_its_picture() {
    let shot = |color| Screenshot::solid(Rect::new(0.0, 0.0, 400.0, 300.0), 0.5, color).unwrap();
    let time = |after| {
        let game = FakeComputer::new()
            .with_windows(vec![window(1, PID)])
            .with_settle(Duration::from_secs(3));
        game.paint(Target::Window(1), shot([255; 4]));
        let watch = began(&game, &[click()], &Aim::default()).unwrap();
        game.paint(Target::Window(1), shot(after));
        let start = Instant::now();
        let seen = watch.end(&game, false).unwrap().seen;
        (seen, start.elapsed())
    };
    let (seen, took) = time([0, 0, 0, 255]);
    assert_eq!(seen, ComputerOutcome::Unsure);
    assert!(
        took < Duration::from_secs(2),
        "it was drawn at once: {took:?}"
    );
    let (seen, took) = time([255; 4]);
    assert_eq!(seen, ComputerOutcome::Same);
    assert!(
        took >= Duration::from_secs(3),
        "it may still come: {took:?}"
    );
}

#[test]
fn a_press_that_only_brought_its_app_to_the_front_is_not_known_to_have_done_more() {
    let button = Element::new("AXButton").title("저장");
    let press = |after: Vec<Element>| {
        let computer = fake(vec![button.clone()]);
        let mut apps = computer.apps().unwrap();
        apps.push(desk_computer::apps::App {
            pid: 530,
            active: true,
            ..apps[0].clone()
        });
        apps[0].active = false;
        let computer = computer.with_apps(apps);
        let watch = began(&computer, &[click()], &Aim::default()).unwrap();
        computer.bring_to_front(PID);
        computer.show(PID, page(after));
        watch.end(&computer, false).unwrap()
    };
    let forward = press(vec![button.clone()]);
    assert_eq!(forward.seen, ComputerOutcome::Unsure);
    let note = forward.note.unwrap();
    assert!(note.contains("came to the front"), "{note}");
    let done = press(vec![button.clone().title("저장됨")]);
    assert_eq!((done.seen, done.note), (ComputerOutcome::Changed, None));
}
