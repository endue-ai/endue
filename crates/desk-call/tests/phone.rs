//! A call through the person's iPhone, over a computer in memory (ADR 0966): what is pressed, how the
//! call stands, and whose microphone the call app listens to. No test calls anybody.

use std::sync::{Arc, Mutex};
use std::thread::sleep;
use std::time::Duration;

use desk_bridge::CallNeed;
use desk_call::fake::FakeMic;
use desk_call::{Line, Look, Mic, Phone, Waits};
use desk_computer::apps::{App, AppOp};
use desk_computer::ax::{AxAction, Element, Node};
use desk_computer::fake::{Call, FakeComputer};
use desk_computer::screen::{Screenshot, Target, Window};
use desk_computer::text::TextLine;
use desk_computer::{Computer, Point, Rect};

const NUMBER: &str = "+8223184477";
const PHONE: i32 = 40;
const NOTICES: i32 = 41;
const MIRROR: i32 = 42;

struct Desk {
    phone: Phone,
    computer: Arc<FakeComputer>,
    mic: Arc<FakeMic>,
    dialled: Arc<Mutex<Vec<String>>>,
}

fn quick() -> Waits {
    Waits {
        shows: Duration::from_millis(120),
        again: Duration::from_millis(60),
        gone: Duration::from_millis(60),
        still: Duration::from_millis(200),
        mute: Duration::from_millis(60),
        ends: Duration::from_millis(1),
    }
}

fn app(pid: i32, id: &str) -> App {
    App {
        pid,
        name: id.to_owned(),
        bundle_id: Some(id.to_owned()),
        path: None,
        active: false,
        hidden: false,
        regular: true,
    }
}

fn window(id: u32, pid: i32, owner: &str, bounds: Rect) -> Window {
    Window {
        id,
        pid,
        app: owner.to_owned(),
        bundle_id: Some(owner.to_owned()),
        title: None,
        bounds,
        layer: 0,
        on_screen: true,
        alpha: 1.0,
    }
}

fn desk(computer: FakeComputer, mic: FakeMic) -> Desk {
    let (computer, mic) = (Arc::new(computer), Arc::new(mic));
    let dialled: Arc<Mutex<Vec<String>>> = Arc::default();
    let links = Arc::clone(&dialled);
    let phone = Phone::new(
        Arc::clone(&computer) as Arc<dyn Computer>,
        Arc::clone(&mic) as Arc<dyn Mic>,
        Box::new(move |link| {
            links.lock().unwrap().push(link.to_owned());
            Ok(())
        }),
        quick(),
    );
    Desk {
        phone,
        computer,
        mic,
        dialled,
    }
}

const PANEL: Rect = Rect {
    x: 1100.0,
    y: 40.0,
    width: 300.0,
    height: 120.0,
};

fn button(name: &str, x: f64) -> Node {
    let frame = Rect::new(x, 90.0, 40.0, 40.0);
    let element = Element::new("AXButton").title(name).frame(frame);
    Node::new(element.actions(&["AXPress"]))
}

fn text(words: &str) -> Node {
    let frame = Rect::new(1120.0, 60.0, 120.0, 20.0);
    Node::new(Element::new("AXStaticText").value(words).frame(frame))
}

/// The call app: its menu bar with both microphones, and its panel with `inside`.
fn call_app(inside: Vec<Node>) -> Node {
    let microphone = |name: &str| Node::new(Element::new("AXMenuItem").title(name));
    let video = Node::new(Element::new("AXMenuBarItem").title("Video")).with(vec![
        Node::new(Element::new("AXMenu")).with(vec![
            microphone("Desk Microphone"),
            microphone("Eris (endue)"),
        ]),
    ]);
    Node::new(Element::new("AXApplication")).with(vec![
        Node::new(Element::new("AXMenuBar")).with(vec![video]),
        Node::new(Element::new("AXWindow").frame(PANEL)).with(inside),
    ])
}

fn mac() -> FakeComputer {
    FakeComputer::new()
        .with_apps(vec![app(PHONE, "com.apple.mobilephone")])
        .with_tree(PHONE, call_app(Vec::new()))
}

impl Desk {
    /// The call app shows `inside` in its panel from now on.
    fn shows(&self, inside: Vec<Node>) {
        let panel = window(7, PHONE, "com.apple.mobilephone", PANEL);
        self.computer.set_windows(vec![panel]);
        self.computer.show(PHONE, call_app(inside));
    }

    /// What was pressed, by its name or its place on the screen.
    fn pressed(&self) -> Vec<String> {
        let one = |call: Call| match call {
            Call::Perform(target, AxAction::Press) => target.title,
            Call::Post(desk_computer::input::Event::Down { at, .. }) => {
                Some(format!("{:.0},{:.0}", at.x, at.y))
            }
            Call::App(pid, AppOp::Quit) => Some(format!("quit {pid}")),
            _ => None,
        };
        self.computer.acts().into_iter().filter_map(one).collect()
    }

    /// The clock runs: the call was answered.
    fn answers(&self) -> Look {
        for clock in ["0:00", "0:01"] {
            self.shows(vec![
                text("02-318-4477"),
                text(clock),
                button("종료", 1300.0),
            ]);
            self.phone.look();
        }
        self.phone.look()
    }
}

#[test]
fn a_call_is_dialled_pressed_answered_and_hung_up_with_her_voice_in_it() {
    let desk = desk(mac(), FakeMic::default());
    assert_eq!(desk.phone.needs(), []);
    desk.phone.dial(NUMBER).unwrap();
    assert_eq!(*desk.dialled.lock().unwrap(), ["tel:+8223184477"]);
    // Nothing shows yet.
    assert_eq!(desk.phone.look(), Look::Calling);
    desk.shows(vec![
        text("02-318-4477"),
        button("취소", 1250.0),
        button("통화", 1300.0),
    ]);
    assert_eq!(desk.phone.look(), Look::Calling);
    desk.shows(vec![
        text("02-318-4477"),
        text("통화 중…"),
        button("종료", 1300.0),
    ]);
    assert_eq!(desk.phone.look(), Look::Calling);
    assert_eq!(desk.answers(), Look::Talking { pid: Some(77) });
    assert_eq!(desk.pressed(), ["Eris (endue)", "통화"]);
    // End, and then the person's own microphone again.
    desk.computer
        .after(PHONE, call_app(vec![text("통화 종료됨")]));
    desk.phone.hang_up();
    assert_eq!(desk.pressed()[2..], ["종료", "Desk Microphone"]);
    assert_eq!(desk.mic.all(), ["open", "close"]);
    assert_eq!(desk.phone.look(), Look::Gone);
    // Twice is once.
    desk.phone.hang_up();
    assert_eq!(desk.mic.all(), ["open", "close"]);
}

#[test]
fn a_call_whose_clock_stops_is_over() {
    let desk = desk(mac(), FakeMic::default());
    desk.phone.dial(NUMBER).unwrap();
    assert!(matches!(desk.answers(), Look::Talking { .. }));
    desk.shows(vec![text("02-318-4477"), text("통화 종료됨")]);
    // One look that misses the clock is no end; a while of it is.
    assert!(matches!(desk.phone.look(), Look::Talking { .. }));
    sleep(Duration::from_millis(210));
    assert_eq!(desk.phone.look(), Look::Gone);
}

#[test]
fn nobody_elses_call_button_is_pressed() {
    let desk = desk(mac(), FakeMic::default());
    // The call app stood there with its list of earlier calls.
    desk.shows(vec![text("Mina"), button("통화", 1300.0), text("12:05")]);
    desk.phone.dial(NUMBER).unwrap();
    for _ in 0..3 {
        assert_eq!(desk.phone.look(), Look::Calling);
    }
    // A notice of a missed call beside the question: only the one by the number is pressed.
    let far = Rect::new(1300.0, 900.0, 40.0, 40.0);
    let missed = Element::new("AXButton").title("통화").frame(far);
    let mut asks = call_app(vec![
        Node::new(missed.actions(&["AXPress"])),
        text("02-318-4477"),
        button("통화", 1300.0),
    ]);
    asks.children[1].element.frame = Some(Rect::new(1080.0, 0.0, 360.0, 1000.0));
    let notices = "com.apple.notificationcenterui";
    let place = Rect::new(1080.0, 0.0, 360.0, 1000.0);
    desk.computer
        .set_windows(vec![window(3, NOTICES, notices, place)]);
    desk.computer.show(NOTICES, asks);
    assert_eq!(desk.phone.look(), Look::Calling);
    let presses = desk.computer.acts();
    let last = presses.last().unwrap();
    let Call::Perform(target, AxAction::Press) = last else {
        panic!("{last:?}");
    };
    assert_eq!(
        (target.pid, target.path.as_slice()),
        (NOTICES, [1, 2].as_slice())
    );
}

#[test]
fn the_person_is_asked_to_press_where_the_desk_cannot() {
    let desk = desk(mac(), FakeMic::default());
    desk.phone.dial(NUMBER).unwrap();
    desk.shows(vec![text("02-318-4477")]);
    assert_eq!(desk.phone.look(), Look::Press);
    // Pressed three times and still there.
    desk.shows(vec![text("02-318-4477"), button("Call", 1300.0)]);
    for _ in 0..3 {
        assert_eq!(desk.phone.look(), Look::Calling);
        assert_eq!(desk.phone.look(), Look::Calling, "it is given time");
        sleep(Duration::from_millis(65));
    }
    assert_eq!(desk.phone.look(), Look::Press);
    assert_eq!(desk.pressed(), ["Eris (endue)", "Call", "Call", "Call"]);
}

#[test]
fn a_call_window_that_tells_accessibility_nothing_is_read_from_its_picture() {
    let (green, red) = ([48, 209, 88, 255], [255, 69, 58, 255]);
    let line = |text: &str| TextLine {
        text: text.to_owned(),
        frame: Rect::new(1110.0, 60.0, 120.0, 20.0),
        confidence: Some(1.0),
    };
    let computer = mac().with_text(vec![line("02-318-4477")]);
    let desk = desk(computer, FakeMic::default());
    desk.phone.dial(NUMBER).unwrap();
    let paint = |colour| {
        let panel = window(9, PHONE, "com.apple.mobilephone", PANEL);
        desk.computer.set_windows(vec![panel]);
        desk.computer
            .show(PHONE, Node::new(Element::new("AXApplication")));
        desk.computer.paint(Target::Window(9), picture(colour));
    };
    paint(green);
    assert_eq!(desk.phone.look(), Look::Calling);
    let pressed = desk.pressed();
    let at: Vec<f64> = pressed[1].split(',').map(|n| n.parse().unwrap()).collect();
    assert!(Point::new(at[0], at[1]).distance(Point::new(1350.0, 100.0)) < 5.0);
    paint(red);
    assert_eq!(desk.phone.look(), Look::Calling);
    // End is the red one; it stays, so in the end the call app is asked to quit.
    desk.phone.hang_up();
    assert_eq!(desk.pressed().last().unwrap(), &format!("quit {PHONE}"));
}

/// The panel with a round button of `colour` at (1350, 100).
fn picture(colour: [u8; 4]) -> Screenshot {
    let mut rgba = Vec::new();
    for y in 0..120_u32 {
        for x in 0..300_u32 {
            let far = (f64::from(x) - 250.0).hypot(f64::from(y) - 60.0);
            rgba.extend(if far < 18.0 {
                colour
            } else {
                [30, 30, 34, 255]
            });
        }
    }
    Screenshot::from_rgba(300, 120, &rgba, PANEL).unwrap()
}

#[test]
fn a_call_that_does_not_take_her_voice_is_hung_up_and_not_made_again() {
    let mic = FakeMic::default();
    *mic.taken.lock().unwrap() = Some(false);
    let desk = desk(mac(), mic);
    desk.phone.dial(NUMBER).unwrap();
    // Nobody hears her, so it is not told as answered; it is tried once more meanwhile.
    assert_eq!(desk.answers(), Look::Calling);
    sleep(Duration::from_millis(70));
    assert_eq!(desk.phone.look(), Look::Mute);
    desk.phone.hang_up();
    assert_eq!(desk.mic.all(), ["open", "fails", "close"]);
    assert_eq!(desk.phone.needs(), [CallNeed::Voice]);
}

#[test]
fn a_call_that_never_shows_was_not_made_and_one_that_went_is_gone() {
    let desk = desk(mac(), FakeMic::default());
    desk.phone.dial(NUMBER).unwrap();
    sleep(Duration::from_millis(125));
    assert_eq!(desk.phone.look(), Look::Never);
    desk.phone.hang_up();
    desk.phone.dial(NUMBER).unwrap();
    desk.shows(vec![text("02-318-4477"), button("종료", 1300.0)]);
    assert_eq!(desk.phone.look(), Look::Calling);
    // They were busy: its window went.
    desk.computer.set_windows(Vec::new());
    assert_eq!(desk.phone.look(), Look::Calling);
    sleep(Duration::from_millis(65));
    assert_eq!(desk.phone.look(), Look::Gone);
}

#[test]
fn iphone_mirroring_lets_the_phone_go_before_it_dials() {
    let apps = vec![
        app(PHONE, "com.apple.mobilephone"),
        app(MIRROR, "com.apple.ScreenContinuity"),
    ];
    let desk = desk(mac().with_apps(apps), FakeMic::default());
    desk.phone.dial(NUMBER).unwrap();
    assert_eq!(desk.pressed()[0], format!("quit {MIRROR}"));
}

#[test]
fn what_is_missing_is_told_before_anything_is_dialled() {
    let refused = FakeComputer::new().with_permissions(false, false);
    let mic = FakeMic::broken();
    let desk = desk(refused, mic);
    let all = [CallNeed::Accessibility, CallNeed::Screen, CallNeed::Voice];
    assert_eq!(desk.phone.needs(), all);
    assert!(desk.phone.dial(NUMBER).is_err());
    assert!(desk.dialled.lock().unwrap().is_empty());
    assert_eq!(desk.phone.look(), Look::Gone);
}
