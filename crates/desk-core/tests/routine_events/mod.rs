//! Event routines for the book's and the core's tests (routine_events.rs, routine_events_core.rs):
//! a routine an event starts, and the events a test hands the book.
#![allow(dead_code)]

use desk_bridge::Routine;
use desk_core::routines::Happening;
use serde_json::{Value, json};

/// A routine `on` starts, `extra` over it; its events join for `join` seconds.
pub fn on(id: &str, on: Value, join: u64, extra: Value) -> Routine {
    let mut on = on;
    on["join"] = json!(join);
    let mut base = json!({
        "id": id, "name": format!("On {id}"),
        "when": { "on": on },
        "line": "Tell me what happened.",
        "allow": ["example.mail.latest"],
        "output": "notice", "missed": "skip", "enabled": true,
    });
    for (key, value) in extra.as_object().unwrap() {
        base[key] = value.clone();
    }
    serde_json::from_value(base).unwrap()
}

/// A file landing at `path`, as the core hands it to the book.
pub fn landed(path: &str) -> Happening {
    Happening {
        subjects: vec![path.to_owned()],
        about: format!("A file was created: {path}"),
    }
}
