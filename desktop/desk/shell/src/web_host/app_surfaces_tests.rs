//! The surfaces out of the canvas, in a host without CEF.

use serde_json::{Value, json};

use super::*;
use crate::web_host::failed::tests::quiet_host;
use crate::web_host::lifecycle::State;

const NOTES: &str = "main.endue-notes";

fn send(host: &WebHost, message: Value) {
    host.send(&serde_json::from_value(message).unwrap());
}

/// A host whose window out of the canvas had its surface made, `hidden` or not, and then took
/// `message`, once it docked.
fn docked(hidden: bool, message: Value) -> WebHost {
    let host = quiet_host();
    let ask = OutAsk {
        window: "notes".into(),
        app: "endue.notes".into(),
        title: "Notes".into(),
    };
    host.load(NOTES, "desk-app-surface://main.endue-notes/");
    host.set_out(BTreeMap::from([(NOTES.to_owned(), ask)]));
    send(
        &host,
        json!({
            "type": "create", "surface": NOTES, "app": "endue.notes", "view": "main",
            "size": { "width": 4, "height": 4 }, "scale": 1, "format": "bgra8", "hidden": hidden,
        }),
    );
    send(&host, message);
    // With no document it makes no browser, which needs CEF.
    host.inner().sources.clear();
    host.set_out(BTreeMap::new());
    host
}

#[test]
fn a_surface_docks_at_the_size_it_was_given_since_it_was_made() {
    for kind in ["resize", "wake"] {
        let host = docked(
            false,
            json!({
                "type": kind, "surface": NOTES, "size": { "width": 8, "height": 6 }, "scale": 2,
            }),
        );
        let inner = host.inner();
        let view = inner.records[NOTES].view.lock();
        assert_eq!((view.size, view.scale), ((8, 6), 2.0), "{kind}");
    }
}

/// The window manager says a surface's sight once, when it changes: one made before its window was
/// there and shown while it was out hears of it no more once it docks.
#[test]
fn a_surface_docks_in_sight_or_out_of_it_as_it_was_told_since_it_was_made() {
    for (made_hidden, told, hidden) in [
        (true, "show", false),
        (false, "hide", true),
        (true, "hide", true),
        (false, "show", false),
    ] {
        let host = docked(made_hidden, json!({ "type": told, "surface": NOTES }));
        let inner = host.inner();
        let record = &inner.records[NOTES];
        assert_eq!(record.state, State::Live { hidden }, "{made_hidden} {told}");
        assert_eq!(record.view.lock().hidden, hidden, "{made_hidden} {told}");
    }
}
