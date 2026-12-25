//! What the desk could not read, what replaces, what opens a program and what a close leaves to the
//! app (ADR 0974); how a small act runs is in `tests/computer/small.rs`.

use desk_computer::Point;
use desk_computer::ax::ElementRef;
use desk_computer::keys::Chord;

use super::super::around::Asked;
use super::*;

fn app(id: &str) -> App {
    App {
        pid: 7,
        name: "An app".to_owned(),
        bundle_id: Some(id.to_owned()),
        path: None,
        active: true,
        hidden: false,
        regular: true,
    }
}

fn on(element: Element) -> Aim {
    Aim {
        element: Some(element),
        ..Aim::default()
    }
}

fn click(count: u8) -> Vec<Action> {
    vec![Action::Mouse(Mouse::Click {
        at: Point::new(1.0, 1.0),
        button: Button::Left,
        count,
    })]
}

fn keys(chords: &str) -> Vec<Action> {
    let chord = |chord| Action::Key(Chord::parse(chord).unwrap());
    chords.split(' ').map(chord).collect()
}

const CHROME: &str = "com.google.Chrome";
const FINDER: &str = "com.apple.finder";

#[test]
fn a_press_on_what_nothing_names_may_send_in_an_app_that_sends() {
    let talk = app("com.kakao.KakaoTalkMac");
    let read = |aim: &Aim| !unread(&click(1), Some(&talk), aim);
    assert!(!read(&Aim::default()), "nothing there could be read");
    assert!(!read(&on(Element::new("AXButton"))));
    assert!(!read(&on(Element::new("AXMenuItem").title("  "))));
    let mut icon = Element::new("AXButton");
    icon.help = Some("검색".to_owned());
    assert!(read(&on(icon)), "its tooltip names it");
    for role in ["AXTextField", "AXGroup", "AXLink", "AXImage", "AXCheckBox"] {
        assert!(read(&on(Element::new(role))), "{role}");
    }
    let mut right = click(1);
    right[0] = Action::Mouse(Mouse::Click {
        at: Point::new(1.0, 1.0),
        button: Button::Right,
        count: 1,
    });
    assert!(!unread(&right, Some(&talk), &Aim::default()), "only a menu");
    assert!(!unread(&keys("cmd+k"), Some(&talk), &Aim::default()));
    // Elsewhere it is like any other press.
    for id in [CHROME, FINDER, "com.figma.Desktop"] {
        assert!(!unread(&click(1), Some(&app(id)), &Aim::default()), "{id}");
    }
}

#[test]
fn a_drag_may_send_only_into_an_app_that_sends() {
    assert!(drops(Some(&app("com.kakao.KakaoTalkMac"))));
    assert!(drops(Some(&app("com.apple.mail"))));
    assert!(drops(None), "nobody knows what takes it");
    assert!(!drops(Some(&app(CHROME))));
    assert!(!drops(Some(&app(FINDER))));
}

#[test]
fn a_program_opened_in_a_file_manager_is_told_by_its_name() {
    let opens = |name: &str, id: &str, count| {
        let file = Element::new("AXTextField").value(name);
        opens_program(&click(count), Some(&app(id)), &on(file))
    };
    assert!(opens("install.command", FINDER, 2));
    assert!(opens("Setup.EXE ", FINDER, 2));
    assert!(
        !opens("install.command", FINDER, 1),
        "one click only chooses"
    );
    assert!(!opens("예매 내역.pdf", FINDER, 2));
    assert!(!opens("사진", FINDER, 2));
    assert!(!opens("Safari.app", FINDER, 2), "as launching it");
    assert!(!opens("install.command", CHROME, 2), "a page's text");
}

#[test]
fn a_move_that_takes_the_place_of_something_says_so_on_it_or_over_it() {
    assert!(replaces(&on(Element::new("AXButton").title("대치"))));
    assert!(!replaces(
        &on(Element::new("AXMenuItem").title("이름 변경"))
    ));
    assert!(!replaces(&Aim::default()));
    let over = Aim {
        asked: Some(Asked {
            risk: Risk::Move,
            words: Some("A file is there already. Replace it?".to_owned()),
            button: None,
        }),
        ..on(Element::new("AXButton").title("OK"))
    };
    assert!(replaces(&over));
}

#[test]
fn only_a_plain_close_or_quit_leaves_the_app_to_ask() {
    let aim = Aim::default();
    let window = |act| Action::Window { id: 3, act };
    let quit = |op| Action::App { pid: 7, op };
    for one in [
        window(WindowAct::Close),
        quit(AppOp::Quit),
        keys("cmd+q").remove(0),
    ] {
        assert!(closes(&one, &aim) && leaves(&one), "{one:?}");
    }
    for one in [
        quit(AppOp::ForceQuit),
        keys("cmd+shift+q").remove(0),
        keys("cmd+option+q").remove(0),
        keys("option+f4").remove(0),
    ] {
        assert!(closes(&one, &aim) && !leaves(&one), "{one:?}");
    }
    let press = Action::Perform {
        element: ElementRef::new(7, vec![0]),
        action: AxAction::Press,
    };
    let item = on(Element::new("AXMenuItem").title("시스템 종료…"));
    assert!(closes(&press, &item) && !leaves(&press));
    for one in [
        window(WindowAct::Minimize),
        quit(AppOp::Hide),
        keys("q").remove(0),
    ] {
        assert!(!closes(&one, &aim), "{one:?}");
    }
}
