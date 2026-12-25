//! The acts nothing is said of: those that show nothing, and those for which a window that looks the
//! same is no sign that they were in vain.

use desk_computer::gesture::Gesture;

use super::*;

#[test]
fn a_save_by_name_that_shows_nothing_says_nothing() {
    let button = Element::new("AXButton").title("저장");
    let saved = |quiet: bool, after: Vec<Element>| {
        let computer = fake(vec![button.clone()]);
        let watch = Watch::app(&computer, PID, quiet);
        computer.show(PID, page(after));
        watch.end(&computer, false).map(|outcome| outcome.seen)
    };
    assert_eq!(saved(true, vec![button.clone()]), None);
    assert_eq!(
        saved(false, vec![button.clone()]),
        Some(ComputerOutcome::Same)
    );
    // A panel that asks for a name is a change either way.
    assert_eq!(saved(true, vec![]), Some(ComputerOutcome::Changed));
}

#[test]
fn acts_that_show_nothing_are_not_watched() {
    let computer = fake(vec![]);
    let quiet = [
        Action::Mouse(Mouse::Move {
            to: Point::new(1.0, 1.0),
        }),
        command(Key::Char('c')),
        Action::Launch(desk_computer::apps::Launch::BundleId(
            "com.apple.Notes".to_owned(),
        )),
    ];
    for action in quiet {
        assert!(!shows(&action), "{action:?}");
        assert!(began(&computer, &[action], &Aim::default()).is_none());
    }
    let held = Mouse::Click {
        at: Point::new(1.0, 1.0),
        button: Button::Left,
        count: 1,
    };
    assert!(shows(&Action::Gesture(Gesture::new(held))));
}

#[test]
fn a_save_or_an_escape_that_shows_nothing_says_nothing() {
    let escape = Action::Key(Chord {
        modifiers: Modifiers::default(),
        key: Key::Escape,
    });
    for action in [command(Key::Char('s')), escape] {
        let end = |after: Vec<Element>| {
            let computer = fake(vec![]);
            let actions = [action.clone()];
            let watch = began(&computer, &actions, &Aim::default()).unwrap();
            computer.show(PID, page(after));
            watch.end(&computer, false)
        };
        assert!(end(vec![]).is_none(), "{action:?}: nothing was in vain");
        let dialog = vec![Element::new("AXTextField").title("별도 저장")];
        let seen = end(dialog).map(|outcome| outcome.seen);
        assert_eq!(seen, Some(ComputerOutcome::Changed), "{action:?}");
    }
    // Another shortcut that changed nothing did nothing.
    let paste = outcome(command(Key::Char('v')), None, vec![], vec![]);
    assert_eq!(paste.seen, ComputerOutcome::Same);
}

#[test]
fn a_press_on_a_field_that_has_the_keys_already_says_nothing() {
    let field = |focused: bool| {
        let mut field = Element::new("AXTextField").title("받는 사람");
        field.focused = focused;
        placed(field, 0)
    };
    let press = Action::Perform {
        element: ElementRef::new(PID, vec![0, 0]),
        action: AxAction::Press,
    };
    for action in [press, click()] {
        let had = Aim {
            element: Some(field(true)),
            ..Aim::default()
        };
        let watch = Watch::begin(
            &fake(vec![field(true)]),
            std::slice::from_ref(&action),
            &had,
            Some(PID),
        );
        let came = watch.unwrap().end(&fake(vec![field(true)]), false);
        assert_eq!(came, None, "{action:?}");
        // The keys went there: that is what the press was for.
        let without = Aim {
            element: Some(field(false)),
            ..Aim::default()
        };
        let watch = Watch::begin(
            &fake(vec![field(false)]),
            std::slice::from_ref(&action),
            &without,
            Some(PID),
        );
        let came = watch.unwrap().end(&fake(vec![field(true)]), false).unwrap();
        assert_eq!(came.seen, ComputerOutcome::Changed, "{action:?}");
        // They did not: the field takes none.
        let watch = Watch::begin(
            &fake(vec![field(false)]),
            std::slice::from_ref(&action),
            &without,
            Some(PID),
        );
        let came = watch
            .unwrap()
            .end(&fake(vec![field(false)]), false)
            .unwrap();
        assert_eq!(came.seen, ComputerOutcome::Same, "{action:?}");
    }
}
