//! What macOS alone has the practice window for: the accessibility tree of an app of another
//! process and its actions, text recognition, and a field of the system's own that gets the keys.

use desk_computer::ax::{AxAction, Budget, Checked, Element, ElementRef, Query, Setting, numbered};
use desk_computer::input::{Button, Mouse};
use desk_computer::screen::{Capture, Target, WindowAct};
use desk_computer::{Action, ErrorCode, Point};

use super::driver::{Check, Practice};
use super::pointer::clicked;
use super::seen::{BUTTON, BUTTON_TITLE, ENTRY, PAD, Part, STILL, Seen, WORDS, WORDS_TEXT, What};
use super::window::Window;

pub const CHECKS: &[Check] = &[
    ("the_controls_are_found_where_they_stand", found),
    ("a_button_is_pressed_without_the_pointer", performed),
    ("a_button_is_pressed_by_a_click_on_it", clicked_on),
    ("a_button_that_is_not_the_one_seen_is_left_alone", another),
    ("a_field_takes_a_value_and_what_is_typed", filled),
    ("the_words_in_a_picture_are_read_where_they_are", words),
    ("the_pointer_is_given_back", given_back),
    ("a_window_behind_comes_forward_with_its_app", raised),
];

fn pressed(heard: &[Seen]) -> bool {
    heard.iter().any(|s| s.what == What::Pressed)
}

fn find(p: &Practice, role: &str) -> Vec<Element> {
    let app = ElementRef::app(p.window.pid);
    let query = Query::any().role(role);
    let found = p.control.computer().find(&app, &query, Budget::default());
    found.unwrap()
}

fn button(p: &Practice) -> Element {
    let mut buttons = find(p, "AXButton");
    buttons.retain(|b| b.name() == Some(BUTTON_TITLE));
    assert_eq!(buttons.len(), 1, "{buttons:?}");
    buttons.remove(0)
}

fn entry(p: &Practice) -> Element {
    let mut fields = find(p, "AXTextField");
    fields.retain(Element::takes_text);
    assert_eq!(fields.len(), 1, "{fields:?}");
    fields.remove(0)
}

fn middle(p: &Practice, part: Part) -> Point {
    p.window.on_screen(part.middle())
}

fn click(at: Point) -> Action {
    Action::Mouse(Mouse::Click {
        at,
        button: Button::Left,
        count: 1,
    })
}

fn found(p: &Practice) {
    for (element, part) in [(button(p), BUTTON), (entry(p), ENTRY)] {
        let frame = element.frame.expect("it says where it is");
        assert!(frame.contains(middle(p, part)), "{frame} for {part:?}");
        let hit = p.control.computer().element_at(middle(p, part)).unwrap();
        assert_eq!(hit.role, element.role, "what a click there reaches");
    }
    let app = ElementRef::app(p.window.pid);
    let tree = p.control.computer().tree(&app, Budget::default()).unwrap();
    let numbers = numbered(&tree, None);
    let ours = |n: &&desk_computer::ax::Numbered| n.element.name() == Some(BUTTON_TITLE);
    assert_eq!(numbers.iter().filter(ours).count(), 1, "it gets a number");
}

fn performed(p: &Practice) {
    let element = button(p).reference(p.window.pid);
    let press = Action::Perform {
        element,
        action: AxAction::Press,
    };
    let heard = p.hears(press, pressed);
    assert_eq!(
        heard.len(),
        1,
        "once, and no click of the view's: {heard:?}"
    );
}

fn clicked_on(p: &Practice) {
    let heard = p.hears(click(middle(p, BUTTON)), pressed);
    assert_eq!(heard.len(), 1, "{heard:?}");
}

fn another(p: &Practice) {
    let seen = button(p).reference(p.window.pid);
    let other = seen.clone().named("Delete everything");
    let checked = seen.in_state(Some(Checked::On), None);
    for element in [other, checked] {
        let press = Action::Perform {
            element,
            action: AxAction::Press,
        };
        let error = p.control.act(press).unwrap_err();
        assert_eq!(error.code, ErrorCode::NotFound, "{}", error.message);
    }
    assert!(p.window.quiet().is_empty(), "nothing was pressed");
}

fn filled(p: &Practice) {
    let element = entry(p).reference(p.window.pid);
    let set = |setting| Action::Set {
        element: element.clone(),
        setting,
    };
    p.act(set(Setting::Value("값을 넣음".to_owned())));
    assert_eq!(entry(p).value.as_deref(), Some("값을 넣음"));
    p.act(set(Setting::Value(String::new())));
    // The system's field offers no press of its own: the keys go to it all the same.
    let action = AxAction::Press;
    p.act(Action::Perform {
        element: element.clone(),
        action,
    });
    // Whichever keyboard is in use, Korean too: text arrives as it was written.
    let text = "한글 abc, café 1!";
    p.act(Action::Text(text.to_owned()));
    std::thread::sleep(std::time::Duration::from_millis(300));
    let read = entry(p).value;
    p.hears(click(middle(p, STILL)), clicked(1));
    assert_eq!(read.as_deref(), Some(text));
}

fn words(p: &Practice) {
    let computer = p.control.computer();
    let window = Capture::of(Target::Window(p.window.id));
    let lines = computer
        .read_text(&computer.screenshot(&window).unwrap())
        .unwrap();
    let line = lines.iter().find(|line| line.text.contains(WORDS_TEXT));
    let line = line.unwrap_or_else(|| panic!("{WORDS_TEXT} is not in {lines:?}"));
    let at = Point::new(
        line.frame.x + line.frame.width / 2.0,
        line.frame.y + line.frame.height / 2.0,
    );
    let there = p.window.on_screen((WORDS.x, WORDS.y));
    let (right, down) = (at.x - there.x, at.y - there.y);
    assert!(
        (0.0..=f64::from(WORDS.width)).contains(&right) && (-4.0..=24.0).contains(&down),
        "{at} for {WORDS:?}"
    );
}

fn given_back(p: &Practice) {
    let (hand, act) = (middle(p, PAD), middle(p, STILL));
    p.act(Action::Mouse(Mouse::Move { to: hand }));
    p.hears(click(act), clicked(1));
    assert!(
        p.control.give_back(act, hand),
        "it was where the act left it"
    );
    let at = p.control.computer().pointer_position().unwrap();
    assert!(at.distance(hand) <= 1.0, "{at} is not {hand}");
    assert!(!p.control.give_back(act, hand), "moved since: it stays");
}

fn raised(p: &Practice) {
    let other = Window::open_at((900, 90));
    let front = || p.control.computer().front_app().unwrap().map(|app| app.pid);
    for window in [&p.window, &other, &p.window] {
        let (id, act) = (window.id, WindowAct::Raise);
        p.act(Action::Window { id, act });
        assert_eq!(
            front(),
            Some(window.pid),
            "it is there once that is answered"
        );
    }
    assert!(other.quiet().is_empty() && p.window.quiet().is_empty());
}
