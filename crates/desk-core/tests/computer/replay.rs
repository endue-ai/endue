//! Replays of agents' errands (ADR 0831): each act of an agent leaves a picture of the window it
//! reached before and after it, with where it went and the text to hide, under one replay;
//! computer.replays.* list, read and picture them under computer:see; replays go after 7 days or
//! on forget, nothing is recorded while the desk setting is off, and an agent may neither forget
//! nor save one. On macOS a replay saves as an MP4.

use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use desk_bridge::ErrorCode;
use desk_computer::Rect;
use desk_computer::ax::{Element, Node};
use desk_computer::fake::FakeComputer;
use desk_computer::screen::{Screenshot, Target};
use desk_core::Core;
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

const TEXTEDIT_PID: i32 = 530;

/// TextEdit's window, at (720, 0): a button, an address and an amount.
fn textedit_tree() -> Node {
    let at = |x, y, w, h| Rect::new(x, y, w, h);
    let send = Element::new("AXButton")
        .title("Send")
        .frame(at(760.0, 40.0, 80.0, 24.0));
    let to = Element::new("AXTextField")
        .value("minsu.kim@hanbit.example")
        .frame(at(760.0, 100.0, 300.0, 22.0));
    let total = Element::new("AXStaticText")
        .value("Total ₩3,410,000")
        .frame(at(760.0, 160.0, 200.0, 18.0));
    let plain = Element::new("AXStaticText")
        .value("Weekly report")
        .frame(at(760.0, 200.0, 200.0, 18.0));
    let window = Node::new(Element::new("AXWindow").title("New Message")).with(vec![
        Node::new(send.actions(&["AXPress"])),
        Node::new(to),
        Node::new(total),
        Node::new(plain),
    ]);
    Node::new(Element::new("AXApplication").title("TextEdit")).with(vec![window])
}

fn replaying() -> Arc<FakeComputer> {
    let screen = Rect::new(0.0, 0.0, 1440.0, 900.0);
    let shot = Screenshot::solid(screen, 0.1, [20, 40, 60, 255]).unwrap();
    let frame = Rect::new(720.0, 0.0, 700.0, 800.0);
    let picture = Screenshot::solid(frame, 1.0, [220, 220, 220, 255]).unwrap();
    let safari = Node::new(Element::new("AXApplication").title("Safari")).with(vec![Node::new(
        Element::new("AXWindow").title("Start Page"),
    )]);
    Arc::new(
        FakeComputer::new()
            .with_apps(vec![
                app(412, "Safari", SAFARI, true),
                app(TEXTEDIT_PID, "TextEdit", TEXTEDIT, false),
            ])
            .with_windows(vec![
                window(7, 412, "Safari", SAFARI, 0.0),
                window(9, TEXTEDIT_PID, "TextEdit", TEXTEDIT, 720.0),
            ])
            .with_screenshot(Target::MainDisplay, shot)
            .with_screenshot(Target::Window(9), picture)
            .with_tree(412, safari)
            .with_tree(TEXTEDIT_PID, textedit_tree())
            .with_focus(Some(vec![0]), None),
    )
}

/// A clock the test moves.
#[derive(Clone)]
struct Moved(Arc<Mutex<SystemTime>>);

impl desk_app_host::Clock for Moved {
    fn now(&self) -> SystemTime {
        *self.0.lock().unwrap()
    }
}

fn press_send(core: &Core) -> Result<Value, desk_bridge::BridgeError> {
    let element = json!({ "pid": TEXTEDIT_PID, "path": [0, 0], "role": "AXButton" });
    let params = json!({ "element": element, "action": "press", "scope": control(None) });
    call(core, MIRA, "computer.ax.perform", params)
}

fn replays(core: &Core) -> Vec<Value> {
    let list = call(
        core,
        "desk",
        "computer.replays.list",
        json!({ "scope": see(None) }),
    );
    list.unwrap()["replays"].as_array().unwrap().clone()
}

fn get(core: &Core, id: &Value) -> Value {
    let params = json!({ "id": id, "scope": see(None) });
    call(core, "desk", "computer.replays.get", params).unwrap()
}

#[test]
fn an_errand_leaves_a_replay_of_the_windows_it_acted_in() {
    let (home, fake) = (home("computer-replay"), replaying());
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    grant(&core, "desk", see(None));
    approved_once(&core, &deliveries, || {
        click(&core, MIRA, 800.0, control(None))
    })
    .unwrap();

    let all = replays(&core);
    assert_eq!(all.len(), 1, "{all:?}");
    let replay = &all[0];
    assert_eq!(replay["agent"], "mira");
    assert_eq!(replay["steps"], 1);
    assert_eq!(replay["frames"], 2);
    assert_eq!(replay["apps"], json!(["TextEdit"]));

    let got = get(&core, &replay["id"]);
    let step = &got["steps"][0];
    assert_eq!(step["action"], "click left at (800, 100) in TextEdit");
    assert_eq!(step["ok"], true);
    assert_eq!(step["frames"], json!([0, 1]));
    let frames = got["frames"].as_array().unwrap();
    assert_eq!(frames[0]["when"], "before");
    assert_eq!(frames[1]["when"], "after");
    // The click at (800, 100) in the window at (720, 0), a box 24 points wide round it.
    assert_eq!(
        frames[1]["mark"],
        json!({ "x": 68, "y": 88, "width": 24, "height": 24 })
    );

    let params = json!({ "id": replay["id"], "frame": 1, "scope": see(None) });
    let frame = call(&core, "desk", "computer.replays.frame", params).unwrap();
    assert!(frame["image"].as_str().is_some_and(|i| !i.is_empty()));
    assert_eq!(frame["width"], 700);

    let narrowed = json!({ "scope": see(Some(&[TEXTEDIT])) });
    let refused = call(&core, "desk", "computer.replays.list", narrowed).unwrap_err();
    assert_eq!(
        refused.code,
        ErrorCode::InvalidParams,
        "a replay pictures any app"
    );
}

#[test]
fn addresses_and_amounts_are_masked() {
    let (home, fake) = (home("computer-replay-masks"), replaying());
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    grant(&core, "desk", see(None));
    approved_once(&core, &deliveries, || press_send(&core)).unwrap();
    let got = get(&core, &replays(&core)[0]["id"]);
    let after = &got["frames"][1];
    assert_eq!(
        after["masks"],
        json!([
            { "x": 40, "y": 100, "width": 300, "height": 22 },
            { "x": 40, "y": 160, "width": 200, "height": 18 },
        ])
    );
    assert_eq!(
        after["mark"],
        json!({ "x": 40, "y": 40, "width": 80, "height": 24 })
    );
}

#[test]
fn a_window_that_closed_is_hidden_whole_and_one_that_tells_nothing_is_not() {
    let (home, fake) = (home("computer-replay-closed"), replaying());
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    grant(&core, "desk", see(None));
    // The press closes the message, so nobody can say where the address was on the picture before.
    fake.brings(vec![window(7, 412, "Safari", SAFARI, 0.0)]);
    approved_once(&core, &deliveries, || press_send(&core)).unwrap();
    let masks = |replay: &Value| get(&core, &replay["id"])["frames"][0]["masks"].clone();
    let whole = json!([{ "x": 0, "y": 0, "width": 700, "height": 800 }]);
    assert_eq!(masks(&replays(&core)[0]), whole);

    // The click in a window that draws itself: what it does not tell cannot be hidden (ADR 0831).
    fake.set_windows(vec![window(9, TEXTEDIT_PID, "TextEdit", TEXTEDIT, 720.0)]);
    let blank = Node::new(Element::new("AXApplication").title("TextEdit"));
    fake.show(TEXTEDIT_PID, blank);
    approved_once(&core, &deliveries, || {
        click(&core, MIRA, 800.0, control(None))
    })
    .unwrap();
    let all = replays(&core);
    let clicked = |replay: &&Value| masks(replay) != whole;
    assert_eq!(all.len(), 2);
    assert_eq!(all.iter().find(clicked).map(masks), Some(json!([])));
}

#[test]
fn replays_go_after_seven_days_and_on_forget() {
    let (home, fake) = (home("computer-replay-keep"), replaying());
    let clock = Moved(Arc::new(Mutex::new(SystemTime::now())));
    let core = core(&home, &fake).with_clock(Arc::new(clock.clone()));
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    grant(&core, MIRA, see(None));
    grant(&core, "desk", see(None));
    approved_once(&core, &deliveries, || press_send(&core)).unwrap();
    let first = replays(&core)[0]["id"].clone();

    *clock.0.lock().unwrap() += Duration::from_secs(8 * 24 * 60 * 60);
    approved_once(&core, &deliveries, || press_send(&core)).unwrap();
    let ids: Vec<Value> = replays(&core).iter().map(|r| r["id"].clone()).collect();
    assert_eq!(ids.len(), 1, "the week-old one went: {ids:?}");
    assert_ne!(ids[0], first);

    let mine = json!({ "id": ids[0], "scope": see(None) });
    for method in ["computer.replays.forget", "computer.replays.export"] {
        let refused = call(&core, MIRA, method, mine.clone()).unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{method}");
    }
    let forgot = call(
        &core,
        "desk",
        "computer.replays.forget",
        json!({ "scope": see(None) }),
    );
    assert_eq!(forgot.unwrap()["forgot"], 1);
    assert!(replays(&core).is_empty());

    let off = json!({ "key": "computer.replays", "value": false });
    call(&core, "desk", "settings.set", off).unwrap();
    approved_once(&core, &deliveries, || press_send(&core)).unwrap();
    assert!(
        replays(&core).is_empty(),
        "nothing is recorded while it is off"
    );
}

#[test]
fn a_replay_saves_as_a_video_to_share() {
    let (home, fake) = (home("computer-replay-video"), replaying());
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    grant(&core, "desk", see(None));
    approved_once(&core, &deliveries, || press_send(&core)).unwrap();
    let id = replays(&core)[0]["id"].clone();
    let params = json!({ "id": id, "mask": true, "scope": see(None) });
    match call(&core, "desk", "computer.replays.export", params) {
        Ok(saved) => {
            let path = saved["path"].as_str().unwrap();
            assert!(
                path.ends_with(".mp4") && path.contains("/Movies/eris-replay-"),
                "{path}"
            );
            assert!(std::fs::metadata(path).unwrap().len() > 100);
            assert_eq!(saved["seconds"], 2.0, "a step plays two seconds");
        }
        Err(error) => {
            if cfg!(target_os = "macos") {
                panic!("macOS saves video: {error:?}");
            }
            assert_eq!(error.code, ErrorCode::Unsupported);
        }
    }
}
