//! What counts as a change of what an app shows, and what comes and goes by itself.

use desk_computer::apps::App;
use desk_computer::ax::Node;
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::screen::Screenshot;

use super::*;

const PID: i32 = 412;
const FRAME: Rect = Rect {
    x: 0.0,
    y: 0.0,
    width: 800.0,
    height: 500.0,
};

fn app(pid: i32, id: &str, active: bool) -> App {
    App {
        pid,
        name: id.to_owned(),
        bundle_id: Some(id.to_owned()),
        path: None,
        active,
        hidden: false,
        regular: true,
    }
}

fn window(id: u32, pid: i32, bundle: &str) -> Window {
    Window {
        id,
        pid,
        app: bundle.to_owned(),
        bundle_id: Some(bundle.to_owned()),
        title: Some("창".to_owned()),
        bounds: FRAME,
        layer: 0,
        on_screen: true,
        alpha: 1.0,
    }
}

fn mail() -> Window {
    window(1, PID, "com.apple.mail")
}

/// Mail's window with a field and a button; `keys` has the keys, if one of them does.
fn page(keys: Option<usize>) -> Node {
    let controls = [
        Element::new("AXTextField").title("받는 사람"),
        Element::new("AXButton").title("보내기"),
    ];
    let controls = controls.into_iter().enumerate().map(|(at, mut control)| {
        control.focused = keys == Some(at);
        Node::new(control)
    });
    let window = Node::new(Element::new("AXWindow").title("새 메시지"));
    Node::new(Element::new("AXApplication")).with(vec![window.with(controls.collect())])
}

fn computer(mail_in_front: bool) -> FakeComputer {
    FakeComputer::new()
        .with_apps(vec![
            app(PID, "com.apple.mail", mail_in_front),
            app(530, "com.apple.TextEdit", !mail_in_front),
        ])
        .with_windows(vec![mail()])
        .with_tree(PID, page(None))
}

fn now(computer: &FakeComputer, at: Option<u32>) -> Shown {
    let at = at.map(|control| ElementRef::new(PID, vec![0, control]));
    Shown::now(computer, Some(PID), at.as_ref())
}

#[test]
fn what_comes_and_goes_by_itself_is_no_change_and_a_dialog_of_another_is() {
    let fake = computer(true);
    let before = now(&fake, None);
    let desk = i32::try_from(std::process::id()).unwrap();
    let mut clear = window(8, 90, "com.example.clear");
    clear.alpha = 0.0;
    fake.set_windows(vec![
        window(5, desk, "ai.endue.desktop"),
        window(6, 80, "com.apple.notificationcenterui"),
        window(7, 81, "com.apple.TextInputUI.xpc.CursorUIViewService"),
        clear,
        mail(),
    ]);
    assert_eq!(now(&fake, None), before);
    let panel = window(9, 82, "com.apple.appkit.xpc.openAndSavePanelService");
    fake.set_windows(vec![panel, mail()]);
    assert_ne!(now(&fake, None), before, "a panel to choose a file");
}

#[test]
fn a_panel_of_the_control_centre_shows_when_the_act_is_in_it() {
    let fake = computer(true);
    let centre = |pid| Shown::now(&fake, Some(pid), None);
    let (own, others) = (centre(81), centre(PID));
    fake.set_windows(vec![window(6, 81, "com.apple.controlcenter"), mail()]);
    assert_ne!(centre(81), own);
    assert_eq!(centre(PID), others);
}

#[test]
fn an_app_that_only_came_to_the_front_did_nothing_more() {
    let fake = computer(false);
    fake.set_windows(vec![window(2, 530, "com.apple.TextEdit"), mail()]);
    let forward = |at: Option<u32>, show: &dyn Fn()| {
        fake.show(PID, page(None));
        fake.bring_to_front(530);
        fake.set_windows(vec![window(2, 530, "com.apple.TextEdit"), mail()]);
        let before = now(&fake, at);
        fake.bring_to_front(PID);
        fake.set_windows(vec![mail(), window(2, 530, "com.apple.TextEdit")]);
        show();
        let after = now(&fake, at);
        assert_ne!(after, before);
        after.only_came_forward(&before, Some(PID))
    };
    assert!(forward(None, &|| ()));
    // Its field has the keys again, as whenever it comes to the front.
    assert!(forward(Some(1), &|| fake.show(PID, page(Some(0)))));
    // The field that was pressed has them now: that is what the press was for.
    assert!(!forward(Some(0), &|| fake.show(PID, page(Some(0)))));
    assert!(!forward(None, &|| fake.set_windows(vec![mail()])));
    let gone = Node::new(Element::new("AXApplication"))
        .with(vec![Node::new(Element::new("AXWindow").title("새 메시지"))]);
    assert!(!forward(None, &|| fake.show(PID, gone.clone())));
}

#[test]
fn a_blinking_cursor_is_no_new_picture() {
    let shot = |drawn: &[Rect]| {
        let blank = Screenshot::solid(FRAME, 0.8, [255; 4]).unwrap();
        let mut picture = Picture::of(&blank).unwrap();
        for frame in drawn {
            assert!(picture.cover(*frame));
        }
        picture.shot().unwrap()
    };
    let (word, cursor) = (
        Rect::new(60.0, 80.0, 90.0, 14.0),
        Rect::new(152.0, 78.0, 1.5, 18.0),
    );
    let fake = computer(true);
    let shows = |drawn: &[Rect]| fake.paint(Target::Window(1), shot(drawn));
    shows(&[word]);
    let mut face = Face::of(&fake, PID, None).unwrap();
    assert!(!face.drawn(&fake), "nothing yet");
    shows(&[word, cursor]);
    assert!(!face.drawn(&fake));
    assert_eq!(face.repainted(&fake), Some(false));
    let more = Rect::new(60.0, 110.0, 40.0, 14.0);
    shows(&[word, cursor, more]);
    assert!(!face.drawn(&fake), "it may still be drawn");
    shows(&[word, more]);
    assert!(
        face.drawn(&fake),
        "it has settled, whatever the cursor does"
    );
    assert_eq!(face.repainted(&fake), Some(true));
}

#[test]
fn a_picture_that_is_none_tells_nothing_and_one_taken_already_serves() {
    let fake = computer(true);
    let window = Target::Window(1);
    let blank = Screenshot::solid(FRAME, 0.8, [255; 4]).unwrap();
    let broken = Screenshot {
        png: b"nothing drawn".to_vec(),
        ..blank.clone()
    };
    fake.paint(window, blank.clone());
    let taken = |shot| Face::of(&fake, PID, Some((Capture::of(window), shot)));
    let shots = || {
        let calls = fake.calls().into_iter();
        calls
            .filter(|call| matches!(call, Call::Screenshot(_)))
            .count()
    };
    let mut face = taken(&broken).unwrap();
    assert_eq!(shots(), 0, "it was taken before");
    assert_eq!(face.repainted(&fake), None);
    assert!(!face.drawn(&fake) && !face.drawn(&fake));
    let mut face = taken(&blank).unwrap();
    assert_eq!(face.repainted(&fake), Some(false));
    fake.paint(window, Screenshot::solid(FRAME, 0.8, [0; 4]).unwrap());
    assert_eq!(face.repainted(&fake), Some(true));
    assert!(!face.drawn(&fake), "it may still be drawn");
    assert!(face.drawn(&fake));
}
