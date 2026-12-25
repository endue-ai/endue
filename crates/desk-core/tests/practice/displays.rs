//! Two displays side by side, on the one screen of the checks' own X server: Eris looks at the one
//! she means, and a change of how they stand stops a press that was aimed before it.

use desk_bridge::ErrorCode;
use serde_json::{Value, json};
use x11rb::connection::Connection as _;
use x11rb::protocol::randr::{ConnectionExt as _, MonitorInfo};
use x11rb::protocol::xproto::ConnectionExt as _;
use x11rb::rust_connection::RustConnection;
use x11rb::wrapper::ConnectionExt as _;

use super::desk::{Check, Desk, released};
use super::seen::PAD;

pub const CHECKS: &[Check] = &[
    ("eris_looks_at_the_display_she_means", chosen),
    (
        "a_press_aimed_before_the_displays_changed_is_not_sent",
        moved,
    ),
];

const SIDE: (u16, u16) = (1280, 800);

/// The main display and another, and where each stands, until it is dropped.
struct Two(RustConnection);

impl Two {
    fn stand(main: i16, other: i16) -> Self {
        let two = Self(RustConnection::connect(None).unwrap().0);
        two.arrange(main, other);
        two
    }

    fn arrange(&self, main: i16, other: i16) {
        let root = self.0.setup().roots[0].root;
        let screen = self.0.randr_get_screen_resources(root).unwrap();
        let outputs = screen.reply().unwrap().outputs;
        for (name, x, outputs) in [("main", main, outputs), ("other", other, Vec::new())] {
            let name = self.atom(name);
            let _ = self.0.randr_delete_monitor(root, name).unwrap().check();
            let monitor = MonitorInfo {
                name,
                primary: x == main,
                automatic: false,
                x,
                y: 0,
                width: SIDE.0,
                height: SIDE.1,
                width_in_millimeters: 300,
                height_in_millimeters: 190,
                outputs,
            };
            let set = self.0.randr_set_monitor(root, monitor).unwrap();
            set.check().unwrap();
        }
        self.0.sync().unwrap();
    }

    fn atom(&self, name: &str) -> u32 {
        let atom = self.0.intern_atom(false, name.as_bytes()).unwrap();
        atom.reply().unwrap().atom
    }
}

impl Drop for Two {
    fn drop(&mut self) {
        let root = self.0.setup().roots[0].root;
        for name in ["main", "other"] {
            let name = self.atom(name);
            let _ = self.0.randr_delete_monitor(root, name).unwrap().check();
        }
    }
}

fn chosen(desk: &Desk) {
    let _two = Two::stand(0, 1280);
    let seen = desk.see("computer.windows", json!({})).unwrap();
    let displays = seen["displays"].as_array().unwrap();
    assert_eq!(displays.len(), 2, "{displays:?}");
    let left = |shot: &Value| shot["bounds"]["x"].as_f64().unwrap();
    for display in displays {
        let target = json!({ "target": { "display": display["id"] }, "maxWidth": 320 });
        let shot = desk.look(target).unwrap();
        assert_eq!(left(&shot), left(display), "{display}");
        assert_eq!(shot["bounds"]["width"], 1280.0);
    }
    let main = desk.look(json!({ "maxWidth": 320 })).unwrap();
    assert_eq!(left(&main), 0.0, "the main one unless told");
}

fn moved(desk: &Desk) {
    let two = Two::stand(0, 1280);
    desk.look(json!({ "maxWidth": 640 })).unwrap();
    two.arrange(1280, 0);
    let refused = desk.click(PAD.middle()).unwrap_err();
    assert_eq!(refused.code, ErrorCode::Cancelled, "{}", refused.message);
    assert!(refused.message.contains("displays"), "{}", refused.message);
    assert!(desk.window.quiet().is_empty(), "nothing was pressed");
    let there = desk.see("computer.windows", json!({})).unwrap();
    let main = there["displays"].as_array().unwrap();
    let left = main.iter().find(|d| d["bounds"]["x"] == 0.0).unwrap();
    desk.look(json!({ "target": { "display": left["id"] }, "maxWidth": 640 }))
        .unwrap();
    desk.click(PAD.middle()).unwrap();
    assert_eq!(desk.window.heard(released).len(), 2, "after a look it is");
}
