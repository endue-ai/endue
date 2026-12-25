//! The args the built-in connectors' commands take, declared here as every built-in's are (ADR 0481).

use serde_json::{Map, Value, json};

use crate::calendar_items::CALENDAR;

/// What the desk fills in for the card, whatever the caller sent.
fn filled() -> Value {
    json!({
        "calendarTitle": { "type": "string", "description": "Filled in by the desk." },
        "account": { "type": "string", "description": "Filled in by the desk." },
        "tells": { "type": "array", "items": { "type": "string" },
            "description": "Filled in by the desk: who else the changed events are with." },
    })
}

/// The args schema of `<connector>.save`.
pub(crate) fn save(connector: &str) -> Map<String, Value> {
    let (target, change) = if connector == CALENDAR {
        let change = json!({
            "type": "object",
            "required": ["do"],
            "properties": {
                "do": { "enum": ["add", "update", "delete"] },
                "id": { "type": "string", "description":
                    "The event item's id; a repeating event's occurrence is <eventId>@<start>." },
                "span": { "enum": ["this", "following", "all"], "description":
                    "For a repeating event: the occurrence, it and the later ones, or every one." },
                "title": { "type": "string", "minLength": 1 },
                "start": { "type": "string", "description": "RFC 3339 with an offset." },
                "end": { "type": "string", "description": "RFC 3339 with an offset, exclusive." },
                "allDay": { "type": "boolean" },
                "location": { "type": ["string", "null"], "description": "null removes it." },
                "notes": { "type": "string", "maxLength": 1000, "description": "add: its notes." }
            },
            "additionalProperties": false
        });
        ("calendar", change)
    } else {
        let change = json!({
            "type": "object",
            "required": ["do"],
            "properties": {
                "do": { "enum": ["add", "update", "complete", "delete"] },
                "id": { "type": "string", "description": "The task item's id." },
                "title": { "type": "string", "minLength": 1 },
                "due": { "type": ["string", "null"], "description": "RFC 3339; null removes it." },
                "priority": { "type": ["integer", "null"], "minimum": 1, "maximum": 4 },
                "done": { "type": "boolean", "description": "complete: false opens it again." }
            },
            "additionalProperties": false
        });
        ("list", change)
    };
    let mut properties = Map::new();
    let named =
        "The calendar or list, by its id (an item's raw calendarId or listId) or its title.";
    properties.insert(
        target.to_owned(),
        json!({ "type": "string", "minLength": 1, "description": named }),
    );
    properties.insert(
        "changes".to_owned(),
        json!({ "type": "array", "minItems": 1, "maxItems": 50, "items": change }),
    );
    if let Value::Object(filled) = filled() {
        properties.extend(filled);
    }
    let schema = json!({
        "type": "object",
        "required": [target, "changes"],
        "properties": properties,
        "additionalProperties": false
    });
    schema.as_object().cloned().unwrap_or_default()
}

/// The args schema of `<connector>.undo`: the save's args and result, as the undo stack gives them.
pub(crate) fn undo() -> Map<String, Value> {
    let schema = json!({
        "type": "object",
        "required": ["args", "result"],
        "properties": { "args": { "type": "object" }, "result": { "type": "object" } }
    });
    schema.as_object().cloned().unwrap_or_default()
}
