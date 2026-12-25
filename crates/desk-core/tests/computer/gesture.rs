//! Clicks and drags with more to them, text pasted in and the pointer given back (ADR 0899): keys
//! held through a click, a long press, the points a drag passes; a paste that puts the clipboard
//! back as it was unless the person copied meanwhile; and the pointer where the person had it.

use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

use desk_bridge::ErrorCode;
use desk_computer::fake::FakeComputer;
use desk_computer::input::Event;
use desk_computer::keys::{Chord, Key};
use desk_computer::{Point, SystemClock};
use desk_core::Core;
use desk_sys::clipboard::fake::FakeClipboard;
use desk_sys::clipboard::{Clipboard, Marks};
use serde_json::{Value, json};

use super::fake::*;
use super::support::*;

const COPIED: Marks = Marks {
    concealed: false,
    transient: false,
};

fn pasting(home: &Path, fake: &Arc<FakeComputer>) -> (Core, Arc<FakeClipboard>) {
    let clipboard = Arc::new(FakeClipboard::new());
    let core = core(home, fake).with_clipboard(Arc::clone(&clipboard) as _);
    grant(&core, APP, control(None));
    grant(&core, MIRA, control(None));
    (core, clipboard)
}

fn input(core: &Core, who: &str, act: &str, mut params: Value) -> Result<Value, ErrorCode> {
    params["scope"] = control(None);
    call(core, who, &format!("computer.input.{act}"), params).map_err(|e| e.code)
}

fn paste(core: &Core, who: &str, text: &str) -> Result<Value, ErrorCode> {
    input(core, who, "type", json!({ "text": text, "paste": true }))
}

#[test]
fn a_click_with_command_held_adds_to_a_selection() {
    let (home, fake) = (home("computer-gesture"), fake());
    let core = core(&home, &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    let params = json!({ "x": 100.0, "y": 100.0, "modifiers": ["command"] });
    let (approval, done) = held(&core, &deliveries, "once", || {
        input(&core, MIRA, "click", params)
    });
    let card = approval.data()["preview"]["text"].as_str().unwrap();
    assert!(card.contains("cmd"), "the key is on the card: {card}");
    let done = done.unwrap();
    assert!(
        done["summary"].as_str().unwrap().contains("with cmd"),
        "{done}"
    );
    let posted = fake.posted();
    let place = |find: &dyn Fn(&Event) -> bool| posted.iter().position(find).unwrap();
    let down = place(&|e| {
        matches!(
            e,
            Event::KeyDown {
                key: Key::Command,
                ..
            }
        )
    });
    let press = place(&|e| matches!(e, Event::Down { .. }));
    let release = place(&|e| matches!(e, Event::Up { .. }));
    let up = place(&|e| {
        matches!(
            e,
            Event::KeyUp {
                key: Key::Command,
                ..
            }
        )
    });
    assert!(
        down < press && press < release && release < up,
        "{posted:?}"
    );
}

#[test]
fn a_long_press_holds_and_a_drag_passes_its_points() {
    let (home, fake) = (home("computer-gesture-long"), fake());
    let core = core(&home, &fake);
    grant(&core, APP, control(None));
    let at = |x: f64, y: f64| json!({ "x": x, "y": y });
    let hold = json!({ "x": 100.0, "y": 100.0, "hold": 0.1 });
    let start = std::time::Instant::now();
    input(&core, APP, "click", hold).unwrap();
    assert!(start.elapsed() >= Duration::from_millis(100));
    let drag = json!({ "from": at(100.0, 100.0), "to": at(300.0, 100.0),
        "through": [at(200.0, 300.0)], "modifiers": ["option"] });
    let done = input(&core, APP, "drag", drag).unwrap();
    assert!(
        done["summary"].as_str().unwrap().contains("past 1 point"),
        "{done}"
    );
    let passed = |at: Point| {
        let near = |to: &Point| (to.x - at.x).abs() < 0.5 && (to.y - at.y).abs() < 0.5;
        fake.posted()
            .iter()
            .any(|e| matches!(e, Event::Drag { to, .. } if near(to)))
    };
    assert!(passed(Point::new(200.0, 300.0)), "{:?}", fake.posted());
    for (act, odd) in [
        (
            "click",
            json!({ "x": 1.0, "y": 1.0, "count": 2, "hold": 0.5 }),
        ),
        ("click", json!({ "x": 1.0, "y": 1.0, "hold": 5.1 })),
        (
            "drag",
            json!({ "from": at(1.0, 1.0), "to": at(2.0, 2.0), "hold": 5.1 }),
        ),
    ] {
        assert_eq!(
            input(&core, APP, act, odd.clone()),
            Err(ErrorCode::InvalidParams),
            "{odd}"
        );
    }
}

#[test]
fn a_paste_goes_in_at_once_and_the_clipboard_is_as_it_was() {
    let home = home("computer-paste");
    let fake = fake();
    let (core, clipboard) = pasting(&home, &fake);
    clipboard.write_text("내가 복사한 것", COPIED).unwrap();
    let text = "긴 글 ".repeat(400);
    paste(&core, APP, &text).unwrap();
    let v = Chord::parse(if cfg!(target_os = "macos") {
        "cmd+v"
    } else {
        "ctrl+v"
    })
    .unwrap();
    let pasted = |e: &Event| matches!(e, Event::KeyDown { key, .. } if *key == v.key);
    assert_eq!(fake.posted().iter().filter(|e| pasted(e)).count(), 1);
    assert!(fake.typed().is_empty(), "no key for each letter");
    assert_eq!(clipboard.read_text(), Ok(Some("내가 복사한 것".to_owned())));
}

#[test]
fn a_copy_made_while_the_paste_is_read_is_the_persons() {
    let home = home("computer-paste-copy");
    let fake = fake();
    let (core, clipboard) = pasting(&home, &fake);
    clipboard.write_text("먼저", COPIED).unwrap();
    std::thread::scope(|s| {
        let pasting = s.spawn(|| paste(&core, APP, "붙여 넣을 글"));
        while fake.posted().is_empty() {
            std::thread::sleep(Duration::from_millis(5));
        }
        let marks = clipboard.state().unwrap().marks;
        assert!(marks.concealed && marks.transient, "no history keeps it");
        assert_eq!(clipboard.read_text(), Ok(Some("붙여 넣을 글".to_owned())));
        clipboard.write_text("방금 복사", COPIED).unwrap();
        pasting.join().unwrap().unwrap();
    });
    assert_eq!(clipboard.read_text(), Ok(Some("방금 복사".to_owned())));
}

#[test]
fn a_clipboard_that_cannot_be_kept_is_left_alone() {
    let home = home("computer-paste-kept");
    let fake = fake();
    let (core, clipboard) = pasting(&home, &fake);
    clipboard.write_text("그림", COPIED).unwrap();
    clipboard.refuse_save();
    assert_eq!(paste(&core, APP, "글"), Err(ErrorCode::Unsupported));
    assert!(fake.posted().is_empty(), "nothing was pasted");
    assert_eq!(clipboard.read_text(), Ok(Some("그림".to_owned())));
}

#[test]
fn a_paste_that_breaks_half_way_gives_back_what_was_there_or_says_it_is_lost() {
    let home = home("computer-paste-broken");
    let fake = fake();
    let (core, clipboard) = pasting(&home, &fake);
    clipboard.write_text("내가 복사한 것", COPIED).unwrap();
    clipboard.break_on("write_text");
    assert_eq!(paste(&core, APP, "글"), Err(ErrorCode::IoError));
    assert!(fake.posted().is_empty(), "nothing was pasted");
    assert_eq!(clipboard.read_text(), Ok(Some("내가 복사한 것".to_owned())));
    // It went in and the clipboard is lost: said so, it is not pasted twice.
    clipboard.break_on("restore");
    let params = json!({ "text": "글", "paste": true, "scope": control(None) });
    let error = call(&core, APP, "computer.input.type", params).unwrap_err();
    assert!(!fake.posted().is_empty());
    for says in ["was pasted", "do not paste it again"] {
        assert!(error.message.contains(says), "{}", error.message);
    }
}

#[test]
fn the_pointer_goes_back_where_the_person_had_it() {
    let clock = Arc::new(SystemClock::new());
    let fake = Arc::new(fake_computer().with_clock(clock));
    let core = core(&home("computer-pointer"), &fake);
    let deliveries = core.events().subscribe_addressed();
    grant(&core, MIRA, control(None));
    grant(&core, APP, control(None));
    fake.press_at(Point::new(610.0, 420.0));
    fake.touch();
    std::thread::sleep(Duration::from_millis(1_050));
    let (_, done) = held(&core, &deliveries, "once", || {
        click(&core, MIRA, 100.0, control(None))
    });
    done.unwrap();
    assert_eq!(fake.pointer(), Point::new(610.0, 420.0));
    // A move is what was asked for, and an app's own act is no agent's: both leave it there.
    input(&core, MIRA, "move", json!({ "x": 50.0, "y": 60.0 })).unwrap();
    assert_eq!(fake.pointer(), Point::new(50.0, 60.0));
    click(&core, APP, 100.0, control(None)).unwrap();
    assert_eq!(fake.pointer(), Point::new(100.0, 100.0));
}

#[test]
fn an_act_waits_while_the_person_holds_the_button() {
    let clock = Arc::new(SystemClock::new());
    let fake = Arc::new(fake_computer().with_clock(clock));
    let core = core(&home("computer-dragging"), &fake);
    grant(&core, APP, control(None));
    fake.hold_button(true);
    std::thread::scope(|s| {
        let acting = s.spawn(|| click(&core, APP, 100.0, control(None)));
        std::thread::sleep(Duration::from_millis(300));
        assert!(fake.posted().is_empty(), "the person is dragging");
        fake.hold_button(false);
        acting.join().unwrap().unwrap();
    });
    assert_eq!(fake.posted().len(), 3);
}
