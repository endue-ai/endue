//! A press in a window behind (ADR 1015): it brings the window forward once the person's hands rest, asks
//! nobody twice, and one that does not come gets the press where it is.

use desk_computer::screen::Window;
use desk_computer::{Action, HandsState, Point, Rect};

use super::{
    BEHIND, CHROME, NOTES, click, ms, never, on, on_clock, raised, screen, sent_at, window,
};

#[test]
fn a_press_in_a_window_behind_brings_it_forward_once_their_hands_rest() {
    let (fake, clock, control) = on_clock();
    clock.advance(ms(5000));
    // Their hand is on the pointer, in the window that is about to lose the front.
    fake.touch();
    let press = || Action::Mouse(click(BEHIND));
    assert!(control.takes_front(&press()));
    control.act_watching(press(), &|_| Ok(())).unwrap();
    assert_eq!(raised(&fake), [(ms(6000), 1)]);
    assert_eq!(sent_at(&fake), ms(6000), "and the press goes after it");
    assert!(fake.running().iter().any(|a| a.pid == CHROME && a.active));
    // It is in front now: the next press waits for no hand on the pointer.
    fake.touch();
    assert!(!control.takes_front(&press()));
    control.act_watching(press(), &never).unwrap();
    assert_eq!(raised(&fake).len(), 1);
}

#[test]
fn the_person_who_brought_it_forward_meanwhile_is_not_asked_twice() {
    let (fake, clock, control) = on_clock();
    clock.advance(ms(5000));
    fake.touch();
    let watch = |state| {
        if state == HandsState::Waiting {
            fake.bring_to_front(CHROME);
        }
        Ok(())
    };
    let press = Action::Mouse(click(BEHIND));
    control.act_watching(press, &watch).unwrap();
    assert!(raised(&fake).is_empty());
    assert_eq!(fake.inside().len(), 3);
}

#[test]
fn another_window_of_the_app_in_front_is_behind_as_well() {
    let own = |id, x: f64, y: f64, width: f64, height: f64, layer| Window {
        layer,
        ..window(id, NOTES, "com.apple.Notes", Rect::new(x, y, width, height))
    };
    let front = |windows: Vec<Window>| on(screen().with_windows(windows));
    let (one, two) = (
        own(4, -900.0, 25.0, 300.0, 600.0, 0),
        own(5, -600.0, 25.0, 300.0, 600.0, 0),
    );
    let press = |x: f64, y: f64| Action::Mouse(click(Point::new(x, y)));

    let (fake, control) = front(vec![one.clone(), two.clone()]);
    assert!(!control.takes_front(&press(-800.0, 200.0)), "the first one");
    control.act(press(-500.0, 200.0)).unwrap();
    assert_eq!(raised(&fake).len(), 1, "the one beside it");

    // A hint, a window no one can see, and a panel ahead of it are no window that has the front.
    let hint = own(6, -900.0, 600.0, 200.0, 20.0, 0);
    let unseen = Window {
        alpha: 0.0,
        ..own(7, -900.0, 25.0, 600.0, 600.0, 0)
    };
    let panel = own(8, -900.0, 25.0, 100.0, 100.0, 3);
    let (fake, control) = front(vec![panel, unseen, hint, one]);
    control.act(press(-700.0, 200.0)).unwrap();
    // Nor is the panel behind: it is where its app has it.
    control.act(press(-850.0, 100.0)).unwrap();
    assert!(raised(&fake).is_empty(), "{:?}", raised(&fake));
    let windows: Vec<u32> = fake.inside().iter().map(|(id, _)| *id).collect();
    assert_eq!(windows, [4, 4, 4, 8, 8, 8]);
}

#[test]
fn a_window_that_does_not_come_forward_gets_the_press_where_it_is() {
    let (fake, control) = on(screen().keeping_behind(vec![1]));
    let done = control.mouse(click(BEHIND)).unwrap();
    assert_eq!(done.events, 3);
    assert_eq!((raised(&fake).len(), fake.inside().len()), (1, 3));
    assert!(fake.posted().is_empty());
}
