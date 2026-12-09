//! The surfaces out of the canvas, in a host without CEF.

use serde_json::{Value, json};

use super::*;
use crate::web_host::failed::tests::quiet_host;

const NOTES: &str = "main.endue-notes";

fn send(host: &WebHost, message: Value) {
    host.send(&serde_json::from_value(message).unwrap());
}

#[test]
fn a_surface_docks_at_the_size_it_was_given_since_it_was_made() {
    for kind in ["resize", "wake"] {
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
                "size": { "width": 4, "height": 4 }, "scale": 1, "format": "bgra8",
            }),
        );
        send(
            &host,
            json!({
                "type": kind, "surface": NOTES, "size": { "width": 8, "height": 6 }, "scale": 2,
            }),
        );
        // With no document it makes no browser, which needs CEF.
        host.inner().sources.clear();
        host.set_out(BTreeMap::new());
        let inner = host.inner();
        let view = inner.records[NOTES].view.lock();
        assert_eq!((view.size, view.scale), ((8, 6), 2.0), "{kind}");
    }
}
