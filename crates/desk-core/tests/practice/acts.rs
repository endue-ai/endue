//! What Eris does reaches the window, and what she is told of it is so.

use desk_computer::input::Mouse;
use desk_computer::{Action, Control, Verdict};
use desk_sys::clipboard::{Clipboard, Marks, Saved};
use serde_json::json;

use super::desk::{Check, Desk, pressed, released, shows};
use super::seen::{PAD, STILL, Seen, TRACK, What};

pub const CHECKS: &[Check] = &[
    (
        "eris_is_told_what_a_press_changed_and_what_it_did_not",
        told,
    ),
    ("typed_and_pasted_text_arrives_as_written", texts),
    ("a_drag_through_points_with_a_key_held_arrives_whole", drag),
    ("a_close_up_has_at_most_four_pixels_a_point", close_up),
    (
        "the_pointer_goes_back_to_where_the_person_had_it",
        given_back,
    ),
];

fn told(desk: &Desk) {
    desk.look(json!({ "maxWidth": 1280 })).unwrap();
    let done = desk.click(PAD.middle()).unwrap();
    let heard = desk.window.heard(released);
    let (x, y) = PAD.middle();
    let at = (f64::from(x), f64::from(y));
    assert_eq!(
        pressed(&heard),
        [(What::Down, at.0, at.1), (What::Up, at.0, at.1)]
    );
    assert!(shows(&done), "the pad turned: {done}");
    desk.look(json!({ "maxWidth": 1280 })).unwrap();
    let vain = desk.click(STILL.middle()).unwrap();
    assert_eq!(desk.window.heard(released).len(), 2, "it was pressed");
    assert_eq!(vain["outcome"], "same", "nothing shows: {vain}");
}

fn texts(desk: &Desk) {
    let text = "오늘 회의는 3시입니다. See you!";
    desk.takes_keys();
    desk.look(json!({ "maxWidth": 1280 })).unwrap();
    let done = desk
        .act("computer.input.type", json!({ "text": text }))
        .unwrap();
    let length = text.chars().count();
    let typed = |heard: &[Seen]| -> String { heard.iter().filter_map(Seen::typed).collect() };
    let heard = desk
        .window
        .heard(|heard| typed(heard).chars().count() >= length);
    assert_eq!(typed(&heard), text);
    assert!(shows(&done), "{done}");

    let clipboard = desk.clipboard.as_ref();
    let Ok(theirs) = clipboard.save() else {
        println!("practice: no paste: what the clipboard holds now could not be put back");
        return;
    };
    let _back = PutBack(clipboard, Some(theirs));
    let own = "what the person had copied 복사한 것";
    // Not for a clipboard manager to keep: on a Mac this is the person's own clipboard.
    let passing = Marks {
        concealed: false,
        transient: true,
    };
    clipboard.write_text(own, passing).unwrap();
    let paste = json!({ "text": text, "paste": true });
    desk.act("computer.input.type", paste).unwrap();
    let heard = desk
        .window
        .heard(|heard| heard.iter().any(|s| s.what == What::Pasted));
    let pasted = heard.iter().find(|s| s.what == What::Pasted).unwrap();
    assert_eq!(pasted.text, text);
    let now = clipboard.read_text().unwrap();
    assert_eq!(now.as_deref(), Some(own), "the clipboard is as it was");
}

/// Puts back what the person had copied once the check ends, however it ends.
struct PutBack<'a>(&'a dyn Clipboard, Option<Saved>);

impl Drop for PutBack<'_> {
    fn drop(&mut self) {
        if let Some(theirs) = self.1.take() {
            let _ = self.0.restore(theirs);
        }
    }
}

fn drag(desk: &Desk) {
    desk.look(json!({ "maxWidth": 1280 })).unwrap();
    let point = |at| {
        let at = desk.window.on_screen(at);
        json!({ "x": at.x, "y": at.y })
    };
    let stops = [
        TRACK.at(40, 30),
        TRACK.at(250, 30),
        TRACK.at(250, 130),
        TRACK.at(60, 130),
    ];
    let done = desk.act(
        "computer.input.drag",
        json!({
            "from": point(stops[0]),
            "through": [point(stops[1]), point(stops[2])],
            "to": point(stops[3]),
            "modifiers": ["shift"],
        }),
    );
    let done = done.unwrap();
    let heard = desk.window.heard(released);
    let path: Vec<(f64, f64)> = heard
        .iter()
        .filter(|s| s.what == What::Drag)
        .map(|s| (s.x.round(), s.y.round()))
        .collect();
    for (x, y) in &stops[1..] {
        let at = (f64::from(*x), f64::from(*y));
        assert!(path.contains(&at), "{at:?} is not on the way: {path:?}");
    }
    let held = heard.iter().filter(|s| s.what == What::Drag);
    assert!(held.clone().count() > 5 && held.clone().all(|s| s.held == ["shift"]));
    assert!(shows(&done), "the knob went along: {done}");
}

fn close_up(desk: &Desk) {
    let from = desk.window.on_screen((TRACK.x, TRACK.y));
    let whole = desk.look(json!({ "maxWidth": 640 })).unwrap();
    let crop = json!({ "x": from.x, "y": from.y, "width": 60.0, "height": 60.0 });
    let close = desk
        .look(json!({ "crop": crop, "maxWidth": 1280 }))
        .unwrap();
    let scale = close["scale"].as_f64().unwrap();
    assert!(scale > whole["scale"].as_f64().unwrap(), "{scale}");
    assert!(scale <= 4.0, "{scale}");
    let bounds = &close["bounds"];
    let side = |key: &str| bounds[key].as_f64().unwrap();
    assert!((side("x") - from.x).abs() <= 1.0, "{bounds}");
    assert!((side("width") - 60.0).abs() <= 2.0, "{bounds}");
}

fn given_back(desk: &Desk) {
    // A hand that is not the desk's: what the desk's own control did not send is the person's.
    let person = Control::new(desk_computer::os(), |_: &Action| Verdict::Allow);
    let hand = desk.window.on_screen(STILL.at(250, 120));
    person.mouse(Mouse::Move { to: hand }).unwrap();
    desk.look(json!({ "maxWidth": 1280 })).unwrap();
    desk.click(PAD.middle()).unwrap();
    assert_eq!(desk.window.heard(released).len(), 2);
    let at = person.computer().pointer_position().unwrap();
    assert!(at.distance(hand) <= 1.0, "{at} is not {hand}");
}
