//! An act goes to what its agent saw (ADR 0897): a place still looks as it did on the picture, in the
//! same window; an element is still in the window its tree was read of; and keys go where they went,
//! to the same conversation of the same app. What nothing tells, and what moves by itself, stops
//! nothing.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use desk_bridge::{BridgeError, ErrorCode};
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_computer::picture::Picture;
use desk_computer::screen::{Screenshot, Target, Window};
use desk_computer::{Rect, SystemClock};
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

const SCREEN: Rect = Rect {
    x: 0.0,
    y: 0.0,
    width: 1440.0,
    height: 900.0,
};
/// The name of a conversation in Safari's window, near where the tests click (100, 100).
const NAME: Rect = Rect {
    x: 60.0,
    y: 95.0,
    width: 50.0,
    height: 14.0,
};
/// Another, longer one there.
const OTHER: Rect = Rect {
    width: 90.0,
    ..NAME
};

/// A picture of `bounds` with `drawn` on it.
fn picture(bounds: Rect, drawn: &[Rect]) -> Screenshot {
    let blank = Screenshot::solid(bounds, 0.5, [255, 255, 255, 255]).unwrap();
    let mut picture = Picture::of(&blank).unwrap();
    for frame in drawn {
        assert!(picture.cover(*frame));
    }
    picture.shot().unwrap()
}

fn paint(fake: &FakeComputer, drawn: &[Rect]) {
    fake.paint(Target::MainDisplay, picture(SCREEN, drawn));
}

/// Safari in front with two fields; the main display shows a conversation's name.
fn messenger() -> FakeComputer {
    let fields = ["메시지", "검색"].map(|title| Element::new("AXTextField").title(title));
    let window = Node::new(Element::new("AXWindow").frame(Rect::new(0.0, 0.0, 700.0, 800.0)));
    let tree = Node::new(Element::new("AXApplication").title("Safari"))
        .with(vec![window.with(fields.map(Node::new).to_vec())]);
    let fake = fake_computer()
        .with_tree(412, tree)
        .with_focus(Some(vec![0]), Some(vec![0, 0]))
        .with_clock(Arc::new(SystemClock::new()));
    paint(&fake, &[NAME]);
    fake
}

/// A core whose agent may act in both apps, and has looked at the screen.
fn looked(home: &str, fake: &Arc<FakeComputer>) -> Core {
    let core = core(&self::home(home), fake);
    grant(&core, MIRA, control(None));
    grant(&core, MIRA, see(None));
    look(&core);
    core
}

fn look(core: &Core) {
    call(
        core,
        MIRA,
        "computer.screenshot",
        json!({ "scope": see(None) }),
    )
    .unwrap();
}

fn answered(
    core: &Core,
    act: impl FnOnce() -> Result<Value, BridgeError> + Send,
) -> Result<Value, BridgeError> {
    let deliveries = core.events().subscribe_addressed();
    held(core, &deliveries, "once", act).1
}

fn clicking(core: &Core) -> Result<Value, BridgeError> {
    click(core, MIRA, 100.0, control(None))
}

fn typing(core: &Core) -> Result<Value, BridgeError> {
    let params = json!({ "text": "곧 갈게요", "scope": control(None) });
    call(core, MIRA, "computer.input.type", params)
}

/// A refusal before anyone was asked, that says to look again.
fn refuses(result: Result<Value, BridgeError>, says: &str) {
    let refused = result.unwrap_err();
    assert_eq!(refused.code, ErrorCode::NotFound, "{}", refused.message);
    for part in [says, "look again"] {
        assert!(refused.message.contains(part), "{}", refused.message);
    }
}

#[test]
fn a_place_that_shows_something_else_now_is_not_clicked() {
    let fake = Arc::new(messenger());
    let core = looked("as-seen-place", &fake);
    let deliveries = core.events().subscribe_addressed();
    // The list moved on: another person's row is at that place, in the same window.
    paint(&fake, &[OTHER]);
    refuses(clicking(&core), "does not look as it did");
    assert!(named(&deliveries, "perm.approval").is_empty(), "no card");
    assert!(fake.posted().is_empty());
    // A change elsewhere, and a text cursor right there, are no other place.
    let caret = Rect::new(130.0, 90.0, 1.5, 18.0);
    paint(&fake, &[NAME, caret, Rect::new(400.0, 600.0, 80.0, 80.0)]);
    answered(&core, || clicking(&core)).unwrap();
    // And what she looked at again is what she means.
    paint(&fake, &[OTHER]);
    look(&core);
    answered(&core, || clicking(&core)).unwrap();
}

#[test]
fn a_place_that_changed_while_the_card_waited_is_not_clicked() {
    let fake = Arc::new(messenger());
    let core = looked("as-seen-card", &fake);
    let deliveries = core.events().subscribe_addressed();
    let refused = std::thread::scope(|s| {
        let acting = s.spawn(|| clicking(&core));
        let approval = wait_for(&deliveries, "perm.approval");
        paint(&fake, &[OTHER]);
        approve_as_desk(&core, &approval, "once");
        acting.join().unwrap()
    });
    refuses(refused, "does not look as it did");
    assert!(fake.posted().is_empty());
}

/// Frame `n` of a video at the place the tests click: a block for every bit of `n`, so no two of
/// its 256 frames look alike however far apart they are looked at.
fn frame(n: u32) -> Vec<Rect> {
    let block = |bit: u32| {
        let (column, row) = (f64::from(bit % 4), f64::from(bit / 4));
        Rect::new(62.0 + 20.0 * column, 76.0 + 26.0 * row, 16.0, 22.0)
    };
    (0..8)
        .filter(|bit| n & (1 << bit) != 0)
        .map(block)
        .collect()
}

/// Set however the act beside it ended, so one that fails is told and nothing plays for ever.
struct Over<'a>(&'a AtomicBool);

impl Drop for Over<'_> {
    fn drop(&mut self) {
        self.0.store(true, Ordering::Relaxed);
    }
}

#[test]
fn a_video_moves_by_itself_and_is_clicked() {
    let fake = Arc::new(messenger());
    let core = looked("as-seen-video", &fake);
    let done = AtomicBool::new(false);
    let clicked = std::thread::scope(|s| {
        let over = Over(&done);
        s.spawn(|| {
            for n in (1..=255).cycle() {
                if done.load(Ordering::Relaxed) {
                    break;
                }
                paint(&fake, &frame(n));
                std::thread::sleep(Duration::from_millis(37));
            }
        });
        let clicked = answered(&core, || clicking(&core));
        drop(over);
        clicked
    });
    clicked.unwrap();
}

#[test]
fn a_window_that_came_over_the_place_is_not_clicked() {
    let fake = Arc::new(messenger());
    let core = looked("as-seen-window", &fake);
    let deliveries = core.events().subscribe_addressed();
    let mut other = window(8, 412, "Safari", SAFARI, 0.0);
    other.title = Some("private words".to_owned());
    let windows = |front: Window| vec![front, window(7, 412, "Safari", SAFARI, 0.0)];
    fake.set_windows(windows(other));
    let refused = clicking(&core).unwrap_err();
    assert!(!refused.message.contains("private"), "{}", refused.message);
    refuses(Err(refused), "another window of Safari");
    assert!(named(&deliveries, "perm.approval").is_empty(), "no card");
    // The window the caller says it means decides, whatever the picture showed.
    let seen = |id: u32| {
        let params = json!({ "x": 100.0, "y": 100.0, "seen": { "window": id },
            "scope": control(None) });
        call(&core, MIRA, "computer.input.click", params)
    };
    refuses(seen(7), "covers that place");
    look(&core);
    answered(&core, || seen(8)).unwrap();
}

#[test]
fn a_scroll_turns_only_in_the_window_its_caller_means() {
    let fake = Arc::new(messenger());
    let core = looked("as-seen-scroll", &fake);
    fake.set_windows(vec![
        window(8, 412, "Safari", SAFARI, 0.0),
        window(7, 412, "Safari", SAFARI, 0.0),
    ]);
    // A scroll asks nobody.
    let scroll = |seen: Value| {
        let params = json!({ "at": { "x": 100.0, "y": 100.0 }, "dy": 3, "seen": seen,
            "scope": control(None) });
        call(&core, MIRA, "computer.input.scroll", params)
    };
    refuses(scroll(json!({ "window": 7 })), "covers that place");
    assert!(fake.posted().is_empty());
    scroll(json!({ "window": 8 })).unwrap();
    // A page that moved on by itself is scrolled as well, whatever stands there by now.
    paint(&fake, &[OTHER]);
    scroll(json!({ "window": 8, "title": "메시지" })).unwrap();
    assert_eq!(fake.posted().len(), 4, "a move and a turn each");
}

#[test]
fn keys_go_to_the_app_the_window_and_the_field_that_had_them() {
    let fake = Arc::new(messenger());
    let core = looked("as-seen-keys", &fake);
    let deliveries = core.events().subscribe_addressed();
    fake.move_focus(Some(vec![0]), Some(vec![0, 1]));
    refuses(typing(&core), "another field");
    // A shortcut is for the app, whichever field has the keys.
    let save = json!({ "keys": ["cmd+shift+k"], "scope": control(None) });
    let press = || call(&core, MIRA, "computer.input.keys", save.clone());
    answered(&core, press).unwrap();
    fake.set_windows(vec![
        window(8, 412, "Safari", SAFARI, 0.0),
        window(7, 412, "Safari", SAFARI, 0.0),
    ]);
    refuses(typing(&core), "another window");
    refuses(press(), "another window");
    fake.set_windows(vec![window(9, 530, "TextEdit", TEXTEDIT, 0.0)]);
    fake.bring_to_front(530);
    refuses(typing(&core), "TextEdit has the keyboard now");
    assert!(named(&deliveries, "perm.approval").len() <= 1, "one card");
    assert!(fake.typed().is_empty());
    look(&core);
    answered(&core, || typing(&core)).unwrap();
}

#[test]
fn what_its_own_act_opened_has_the_keys() {
    let fake = Arc::new(messenger());
    let core = looked("as-seen-own", &fake);
    let dialog = || {
        vec![
            window(11, 412, "Safari", SAFARI, 0.0),
            window(7, 412, "Safari", SAFARI, 0.0),
        ]
    };
    // Her click opens a window: her next keys are for it, with no look between.
    fake.brings(dialog());
    answered(&core, || clicking(&core)).unwrap();
    answered(&core, || typing(&core)).unwrap();
    assert_eq!(fake.typed(), "곧 갈게요");
    // One that opened by itself is not what she typed for.
    fake.set_windows(vec![window(12, 412, "Safari", SAFARI, 0.0)]);
    refuses(typing(&core), "another window");
}

#[test]
fn another_conversation_in_the_same_window_gets_no_words() {
    let fake = Arc::new(messenger());
    let core = looked("as-seen-conversation", &fake);
    std::thread::sleep(Duration::from_millis(80));
    // The person used the pointer, and the window shows what it did: no difference. Their hands
    // are still, so nothing waits for them.
    fake.touch();
    std::thread::sleep(Duration::from_millis(1_050));
    answered(&core, || typing(&core)).unwrap();
    assert_eq!(fake.typed(), "곧 갈게요");
    look(&core);
    std::thread::sleep(Duration::from_millis(80));
    fake.touch();
    paint(&fake, &[OTHER, Rect::new(20.0, 200.0, 300.0, 60.0)]);
    refuses(typing(&core), "the person used the computer");
    look(&core);
    answered(&core, || typing(&core)).unwrap();
}

#[test]
fn an_element_of_a_window_that_another_took_the_place_of_is_not_pressed() {
    let home = home("as-seen-root");
    let page = |x: f64| {
        let window = Element::new("AXWindow").frame(Rect::new(x, 0.0, 700.0, 800.0));
        let send = Element::new("AXButton").title("전송").actions(&["AXPress"]);
        Node::new(window).with(vec![Node::new(send)])
    };
    let app = |windows: Vec<Node>| Node::new(Element::new("AXApplication")).with(windows);
    let fake = Arc::new(
        fake_computer()
            .with_windows(vec![
                window(7, 412, "Safari", SAFARI, 0.0),
                window(8, 412, "Safari", SAFARI, 720.0),
            ])
            .with_tree(412, app(vec![page(0.0), page(720.0)])),
    );
    let core = core(&home, &fake);
    grant(&core, MIRA, control(None));
    grant(&core, MIRA, see(None));
    let press = || {
        let element = json!({ "pid": 412, "path": [0, 0], "role": "AXButton", "title": "전송" });
        let params = json!({ "element": element, "action": "press", "scope": control(None) });
        call(&core, MIRA, "computer.ax.perform", params)
    };
    let find = || {
        let params = json!({ "role": "button", "scope": see(None) });
        call(&core, MIRA, "computer.ax.find", params).unwrap()
    };
    // Never told of it: nothing tells which window it means.
    answered(&core, press).unwrap();
    find();
    // The person brought the other conversation forward: the app lists it first now.
    fake.show(412, app(vec![page(720.0), page(0.0)]));
    refuses(press(), "another window of Safari");
    find();
    answered(&core, press).unwrap();
}

#[test]
fn what_an_app_reads_for_its_agent_is_that_agents_look() {
    let home = home("as-seen-app");
    let fake = Arc::new(messenger());
    let core = core(&home, &fake);
    computer_app(&core, &home);
    grant(&core, APP, see(None));
    grant(&core, MIRA, control(None));
    let invoke = json!({ "permission": "cmd:invoke", "ids": ["example.computer.*"] });
    grant(&core, MIRA, invoke.clone());
    let invoked = || {
        let params = json!({ "id": "example.computer.click", "scope": invoke });
        let answer = call(&core, MIRA, "cmd.invoke", params).unwrap();
        answer["invocationId"].as_str().unwrap().to_owned()
    };
    let shot = |invocation: Option<&str>| {
        let mut params = json!({ "scope": see(None) });
        if let Some(id) = invocation {
            params["invocationId"] = json!(id);
        }
        call(&core, APP, "computer.screenshot", params)
    };
    let act = |invocation: &str| {
        let params = json!({ "x": 100.0, "y": 100.0, "invocationId": invocation,
            "scope": control(None) });
        call(&core, APP, "computer.input.click", params)
    };
    // A picture the app took for itself is nobody's look: the act is held to nothing.
    let first = invoked();
    shot(None).unwrap();
    paint(&fake, &[OTHER]);
    answered(&core, || act(&first)).unwrap();
    shot(Some(&first)).unwrap();
    paint(&fake, &[NAME]);
    // Another invocation of the same agent: what it saw last still counts.
    refuses(act(&invoked()), "does not look as it did");
    assert_eq!(
        shot(Some("never")).unwrap_err().code,
        ErrorCode::InvalidParams
    );
}
