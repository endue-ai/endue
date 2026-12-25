//! How long each act takes, from the call until it is done: the middle and the slowest of several,
//! at the desk's own rate (`docs/qa/computer-latency.md`).

use std::time::Duration;

use desk_computer::input::{Button, Mouse};
use desk_computer::keys::Chord;
use desk_computer::screen::{Capture, Target, WindowScope};
use desk_computer::{Action, Rect};

use super::driver::{Check, Practice};
use super::seen::{LIST, PAD, STILL, TRACK};
use super::table;

pub const CHECKS: &[Check] = &[("how_long_each_act_takes", measured)];

/// Between two, so the rate's burst is full again, as it is after a brain's answer.
const REST: Duration = Duration::from_millis(180);

fn measured(p: &Practice) {
    let click = |count| {
        Action::Mouse(Mouse::Click {
            at: p.window.on_screen(STILL.middle()),
            button: Button::Left,
            count,
        })
    };
    let drag = Action::Mouse(Mouse::Drag {
        from: p.window.on_screen(TRACK.at(20, 20)),
        to: p.window.on_screen(TRACK.at(260, 20)),
    });
    let scroll = Action::Mouse(Mouse::Scroll {
        at: Some(p.window.on_screen(LIST.middle())),
        dx: 0,
        dy: 3,
    });
    let acts = [
        ("move the pointer", {
            let to = p.window.on_screen(PAD.middle());
            Action::Mouse(Mouse::Move { to })
        }),
        ("click", click(1)),
        ("double click", click(2)),
        ("drag 240 points", drag),
        ("scroll 3 lines", scroll),
        (
            "press a chord",
            Action::Key(Chord::parse("ctrl+a").unwrap()),
        ),
        (
            "type 40 letters",
            Action::Text("practice ".repeat(5)[..40].to_owned()),
        ),
        (
            "type 10 Korean letters",
            Action::Text("가나다라마바사아자차".to_owned()),
        ),
    ];
    table::head("act");
    for (name, action) in acts {
        p.stays_home(&action);
        row(name, || {
            p.control.act(action.clone()).unwrap();
        });
        p.window.quiet();
    }
    let computer = p.control.computer();
    let look = |capture: Capture| {
        computer.screenshot(&capture).unwrap();
    };
    row("list the windows", || {
        computer.windows(WindowScope::OnScreen).unwrap();
    });
    row("look at the window", || {
        look(Capture::of(Target::Window(p.window.id)));
    });
    row("look at the display, at most 1280×800", || {
        look(Capture::of(Target::MainDisplay).fit(1280, 800));
    });
    let at = p.window.origin;
    row("look closely at 300×200 points", || {
        let part = Rect::new(at.x, at.y, 300.0, 200.0);
        look(Capture::of(Target::Region(part)));
    });
}

fn row(name: &str, act: impl Fn()) {
    table::row(name, |_| std::thread::sleep(REST), |_| act());
}
