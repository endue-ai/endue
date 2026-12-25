//! The Linux OS clipboard (feature `clipboard`). Both tests need a display session and replace the
//! clipboard for a moment, so they are ignored by default:
//!
//! - X11: `xvfb-run cargo test -p desk-sys --features clipboard --test clipboard_linux -- --ignored x11`
//!   (with `WAYLAND_DISPLAY` unset); another X11 client copies while the desk watches.
//! - Wayland: in a compositor with data-control (Sway, KDE), `cargo test ... -- --ignored wayland`.
#![cfg(target_os = "linux")]

use std::sync::mpsc;
use std::time::Duration;

use desk_sys::clipboard::{self, Clipboard, Marks, State};

const PLAIN: Marks = Marks {
    concealed: false,
    transient: false,
};
const BOTH: Marks = Marks {
    concealed: true,
    transient: true,
};

/// Write, read back, count and mark, on whichever server `os()` reached.
fn writes_reads_and_marks(os: &dyn Clipboard) {
    let before = os.state().unwrap();
    let text = format!("desk-sys {}\r\nhéllo wörld 😀", std::process::id());

    os.write_text(&text, PLAIN).unwrap();
    let written = os.state().unwrap();
    assert_ne!(written.count, before.count, "a copy changes the count");
    assert!(written.has_text);
    assert_eq!(written.marks, PLAIN);
    assert_eq!(os.read_text().unwrap().as_deref(), Some(text.as_str()));
    assert_eq!(
        os.state().unwrap().count,
        written.count,
        "a read never does"
    );

    os.write_text(&text, PLAIN).unwrap();
    let again = os.state().unwrap();
    assert_ne!(
        again.count, written.count,
        "the same text twice is a change"
    );

    // Linux has one mark, KDE's hint: either asks for it and it reads back as both.
    for marks in [
        BOTH,
        Marks {
            concealed: false,
            transient: true,
        },
    ] {
        os.write_text("one-time 123456", marks).unwrap();
        let marked = os.state().unwrap();
        assert!(marked.has_text);
        assert_eq!(marked.marks, BOTH);
    }

    // What was there comes back after a passing write, marks and all.
    os.write_text(&text, PLAIN).unwrap();
    let saved = os.save().unwrap();
    os.write_text("passing", BOTH).unwrap();
    os.restore(saved).unwrap();
    assert_eq!(os.read_text().unwrap().as_deref(), Some(text.as_str()));
    assert_eq!(os.state().unwrap().marks, PLAIN);
}

/// A watch on the OS clipboard, one `State` per callback.
fn watched(os: &std::sync::Arc<dyn Clipboard>) -> (clipboard::Watch, mpsc::Receiver<State>) {
    let (sender, receiver) = mpsc::channel();
    let watch = clipboard::watch(os.clone(), Duration::from_millis(20), move |state| {
        let _ = sender.send(state);
    });
    (watch, receiver)
}

#[test]
#[ignore = "needs an X11 session (xvfb-run) and replaces the clipboard for a moment"]
fn the_x11_clipboard_writes_reads_marks_and_watches_text() {
    assert!(
        std::env::var_os("WAYLAND_DISPLAY").is_none(),
        "unset WAYLAND_DISPLAY so the desk speaks X11"
    );
    let os = clipboard::os().unwrap_or_else(|err| panic!("the X11 clipboard: {err}"));
    writes_reads_and_marks(os.as_ref());

    let (_watch, reports) = watched(&os);
    let other = other_app::copy("copied by another X11 client");
    let state = reports
        .recv_timeout(Duration::from_secs(5))
        .expect("the other client's copy within 5 s");
    assert!(state.has_text);
    assert_eq!(state.marks, PLAIN);
    assert_eq!(
        os.read_text().unwrap().as_deref(),
        Some("copied by another X11 client")
    );
    // The desk takes it back; the other client hears it lost the selection.
    os.write_text("the desk again", PLAIN).unwrap();
    other.join().expect("the other client serves and ends");
    assert_eq!(os.read_text().unwrap().as_deref(), Some("the desk again"));
}

#[test]
#[ignore = "needs a Wayland compositor with data-control and replaces the clipboard for a moment"]
fn the_wayland_clipboard_writes_reads_and_watches_text() {
    assert!(
        std::env::var_os("WAYLAND_DISPLAY").is_some(),
        "run inside a Wayland session"
    );
    let os = clipboard::os().unwrap_or_else(|err| panic!("the Wayland clipboard: {err}"));
    writes_reads_and_marks(os.as_ref());

    let (_watch, reports) = watched(&os);
    os.write_text("watched", PLAIN).unwrap();
    let state = reports
        .recv_timeout(Duration::from_secs(5))
        .expect("the copy within 5 s");
    assert!(state.has_text);
    assert_eq!(os.read_text().unwrap().as_deref(), Some("watched"));
}

/// Another X11 client that owns `CLIPBOARD` and serves `TARGETS` and `UTF8_STRING`.
mod other_app {
    use std::thread::{self, JoinHandle};

    use x11rb::connection::Connection;
    use x11rb::protocol::Event;
    use x11rb::protocol::xproto::{
        AtomEnum, ConnectionExt as _, CreateWindowAux, EventMask, PropMode, SELECTION_NOTIFY_EVENT,
        SelectionNotifyEvent, WindowClass,
    };
    use x11rb::wrapper::ConnectionExt as _;
    use x11rb::{COPY_DEPTH_FROM_PARENT, COPY_FROM_PARENT, CURRENT_TIME, NONE};

    /// Copy `text` and serve it until another client takes the clipboard.
    pub fn copy(text: &'static str) -> JoinHandle<()> {
        let (conn, screen) = x11rb::connect(None).expect("the X server");
        let root = conn.setup().roots[screen].root;
        let window = conn.generate_id().unwrap();
        let aux = CreateWindowAux::new();
        conn.create_window(
            COPY_DEPTH_FROM_PARENT,
            window,
            root,
            0,
            0,
            1,
            1,
            0,
            WindowClass::INPUT_ONLY,
            COPY_FROM_PARENT,
            &aux,
        )
        .unwrap();
        let atom = |name: &str| {
            conn.intern_atom(false, name.as_bytes())
                .unwrap()
                .reply()
                .unwrap()
                .atom
        };
        let (clipboard, targets, utf8) = (atom("CLIPBOARD"), atom("TARGETS"), atom("UTF8_STRING"));
        conn.set_selection_owner(window, clipboard, CURRENT_TIME)
            .unwrap();
        conn.flush().unwrap();
        thread::spawn(move || {
            while let Ok(event) = conn.wait_for_event() {
                match event {
                    Event::SelectionRequest(request) => {
                        let (to, property) = (request.requestor, request.property);
                        let served = if request.target == targets {
                            let atoms = [targets, utf8];
                            conn.change_property32(
                                PropMode::REPLACE,
                                to,
                                property,
                                AtomEnum::ATOM,
                                &atoms,
                            )
                            .unwrap();
                            property
                        } else if request.target == utf8 {
                            conn.change_property8(
                                PropMode::REPLACE,
                                to,
                                property,
                                utf8,
                                text.as_bytes(),
                            )
                            .unwrap();
                            property
                        } else {
                            NONE
                        };
                        let notify = SelectionNotifyEvent {
                            response_type: SELECTION_NOTIFY_EVENT,
                            sequence: 0,
                            time: request.time,
                            requestor: to,
                            selection: request.selection,
                            target: request.target,
                            property: served,
                        };
                        conn.send_event(false, to, EventMask::NO_EVENT, notify)
                            .unwrap();
                        conn.flush().unwrap();
                    }
                    Event::SelectionClear(_) => return,
                    _ => {}
                }
            }
        })
    }
}
