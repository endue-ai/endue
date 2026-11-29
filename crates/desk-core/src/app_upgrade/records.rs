use std::io;

use serde_json::Value;

use super::{Document, EARLIER, invalid};

type Edit = fn(&mut Value) -> io::Result<bool>;

/// Follow only known fields. A star traverses the entries of this particular map or array.
fn at(value: &mut Value, path: &[&str], edit: Edit) -> io::Result<bool> {
    let Some((first, rest)) = path.split_first() else {
        return edit(value);
    };
    if *first != "*" {
        return match value.get_mut(*first) {
            Some(next) => at(next, rest, edit),
            None => Ok(false),
        };
    }
    let mut changed = false;
    match value {
        Value::Array(rows) => {
            for row in rows {
                changed |= at(row, rest, edit)?;
            }
        }
        Value::Object(rows) => {
            for row in rows.values_mut() {
                changed |= at(row, rest, edit)?;
            }
        }
        _ => {}
    }
    Ok(changed)
}

fn key(value: &mut Value, before: &str, after: &str) -> io::Result<bool> {
    let Some(obj) = value.as_object_mut() else {
        return Ok(false);
    };
    if !obj.contains_key(before) {
        return Ok(false);
    }
    if obj.contains_key(after) {
        return Err(invalid(format!("two fields map to {after}")));
    }
    let old = obj.remove(before).expect("the previous field exists");
    obj.insert(after.to_owned(), old);
    Ok(true)
}

fn owner(value: &mut Value) -> io::Result<bool> {
    key(value, &EARLIER.one, "app")
}
fn members(value: &mut Value) -> io::Result<bool> {
    key(value, &EARLIER.many, "apps")
}

fn prefix(value: &mut Value, before: &str, after: &str) -> bool {
    let Some(rest) = value.as_str().and_then(|s| s.strip_prefix(before)) else {
        return false;
    };
    *value = Value::String(format!("{after}{rest}"));
    true
}

fn command(value: &mut Value) -> io::Result<bool> {
    Ok(prefix(value, &EARLIER.command_prefix, "desk.apps."))
}

fn event(value: &mut Value) -> io::Result<bool> {
    Ok(prefix(value, &EARLIER.event_prefix, "app."))
}

fn view(value: &mut Value) -> io::Result<bool> {
    Ok(prefix(value, &EARLIER.view_prefix, "app:"))
}

fn app_path(value: &mut Value) -> io::Result<bool> {
    if let Some(path) = value.as_str()
        && let Some(suffix) = path.strip_prefix(&EARLIER.root)
        && (suffix.is_empty() || suffix.starts_with('/'))
    {
        *value = format!("${{app}}{suffix}").into();
        return Ok(true);
    }
    Ok(false)
}

fn permission(value: &mut Value) -> io::Result<bool> {
    match value.get("permission").and_then(Value::as_str) {
        Some(scope) if scope == EARLIER.scope => {
            value["permission"] = "app:manage".into();
            Ok(true)
        }
        Some("fs:read" | "fs:write" | "shell:open") => at(value, &["paths", "*"], app_path),
        Some("cmd:invoke") => at(value, &["ids", "*"], command),
        Some("events:subscribe") => at(value, &["names", "*"], event),
        _ => Ok(false),
    }
}

fn binding(value: &mut Value) -> io::Result<bool> {
    let mut changed = at(value, &["command"], command)?;
    match value.get("command").and_then(Value::as_str) {
        Some("desk.shortcuts.add" | "desk.shortcuts.remove") => {
            changed |= at(value, &["args"], owner)?;
            changed |= at(value, &["args", "command"], command)?;
        }
        Some("desk.customize.restore-style") => {
            changed |= at(value, &["args", "result"], owner)?;
        }
        Some(
            "desk.apps.open"
            | "desk.apps.turn-off"
            | "desk.apps.turn-on-again"
            | "desk.files.open"
            | "desk.display.show"
            | "desk.frames.wait"
            | "desk.frames.stop"
            | "desk.frames.reload"
            | "desk.customize.get"
            | "desk.customize.style"
            | "desk.customize.script"
            | "desk.customize.clear",
        ) => {
            changed |= at(value, &["args"], owner)?;
        }
        _ => {}
    }
    Ok(changed)
}

fn pane(value: &mut Value) -> io::Result<bool> {
    let mut changed = at(value, &["view"], view)?;
    for part in ["a", "b"] {
        changed |= at(value, &[part], pane)?;
    }
    Ok(changed)
}

fn item_node(value: &mut Value) -> io::Result<bool> {
    Ok(at(value, &["actions", "*"], binding)? | at(value, &["children", "*"], item_node)?)
}

fn section(value: &mut Value) -> io::Result<bool> {
    Ok(at(value, &["source"], binding)?
        | at(value, &["actions", "*"], binding)?
        | at(value, &["move"], binding)?
        | at(value, &["send"], binding)?)
}

fn saved_view(value: &mut Value) -> io::Result<bool> {
    Ok(section(value)?
        | at(value, &["sections", "*"], section)?
        | at(value, &["layout"], item_node)?)
}

fn placement(value: &mut Value) -> io::Result<bool> {
    Ok(owner(value)? | at(value, &["tabs", "*", "view"], view)? | at(value, &["panes"], pane)?)
}

fn closed_window(value: &mut Value) -> io::Result<bool> {
    Ok(owner(value)?
        | members(value)?
        | at(value, &["views", "*"], view)?
        | at(value, &["placement"], placement)?)
}

fn layout(value: &mut Value) -> io::Result<bool> {
    at(value, &["surfaces", "*"], placement)
}

fn layouts(value: &mut Value) -> io::Result<bool> {
    let mut changed = at(value, &["layout"], layout)?;
    changed |= at(value, &["desktops", "*", "layout"], layout)?;
    // Early mode recipes stored the layout directly under a desktop number.
    if value.get("desktops").is_some_and(Value::is_object) {
        changed |= at(value, &["desktops", "*"], layout)?;
    }
    // Earlier layouts were keyed by desktop number.
    if let Some(map) = value.as_object_mut() {
        for (id, item) in map {
            if id.parse::<u32>().is_ok() {
                changed |= layout(item)?;
            }
        }
    }
    Ok(changed)
}

fn shortcut(value: &mut Value) -> io::Result<bool> {
    Ok(owner(value)? | at(value, &["command"], command)?)
}

fn settings(value: &mut Value) -> io::Result<bool> {
    Ok(at(value, &["desk.keys.bindings", "*"], binding)?
        | at(value, &["desk.shell.shortcuts", "*"], shortcut)?
        | at(value, &["desk.shell.mode"], layouts)?
        | at(value, &["desk.shell.layouts"], layouts)?)
}

fn profile(value: &mut Value) -> io::Result<bool> {
    Ok(members(value)? | at(value, &["settings"], settings)?)
}

fn store(value: &mut Value) -> io::Result<bool> {
    let Some(desk) = value.get_mut("desk") else {
        return Ok(false);
    };
    let mut changed = key(desk, &EARLIER.quarantine, "apps.quarantined")?;
    changed |= key(desk, &EARLIER.failures, "apps.failures")?;
    changed |= at(desk, &["files.recent", "*"], owner)?;
    if let Some(log) = desk.get_mut("shell.closed-windows")
        && log["version"] == 1
    {
        changed |= at(log, &["closed", "*"], closed_window)?;
    }
    changed |= at(desk, &["session", "files", "*"], owner)?;
    changed |= at(desk, &["session", "parts", "keys", "*"], binding)?;
    changed |= at(desk, &["session", "notices", "*", "actions", "*"], binding)?;
    changed |= at(desk, &["session", "parts", "shell", "layouts"], layouts)?;
    changed |= at(
        desk,
        &["session", "parts", "shell", "drawer", "*", "placement"],
        placement,
    )?;
    changed |= at(desk, &["preferences", "values"], settings)?;
    changed |= at(desk, &["profiles", "*"], profile)?;
    Ok(changed)
}

pub(super) fn convert(doc: Document, value: &mut Value) -> io::Result<bool> {
    match doc {
        Document::Init => {
            Ok(profile(value)? | at(value, &["agents", "*", "allow", "*"], permission)?)
        }
        Document::Profile => profile(value),
        Document::View | Document::JsonView => saved_view(value),
        Document::Keys => at(value, &["bindings", "*"], binding),
        Document::Lock => members(value),
        Document::Store => store(value),
        Document::Grants => at(value, &["grants", "*", "grant", "permission"], permission),
        Document::Settings => {
            let mut changed = at(value, &["desk.shell", "shortcuts", "*"], shortcut)?;
            changed |= at(value, &["desk.keys", "bindings", "*"], binding)?;
            for key in ["mode", "layouts"] {
                changed |= at(value, &["desk.shell", key], layouts)?;
            }
            Ok(changed)
        }
        Document::Manifest => {
            let mut changed = at(value, &["permissions", "*"], permission)?;
            changed |= at(value, &["contributes", "profiles", "*"], profile)?;
            changed |= at(value, &["contributes", "display", "*", "match"], owner)?;
            changed |= at(value, &["contributes", "files", "*"], owner)?;
            changed |= at(value, &["contributes", "keys", "*"], binding)?;
            changed |= at(value, &["contributes", "commands", "*", "runs"], binding)?;
            changed |= at(value, &["view"], saved_view)?;
            changed |= at(value, &["pack"], members)?;
            changed |= at(value, &["pack", "opens", "*"], binding)?;
            Ok(changed)
        }
        Document::SyncCopy => {
            let Some(text) = value.get("text").and_then(Value::as_str) else {
                return Ok(false);
            };
            if let Some(bytes) = Document::Init.convert(text.as_bytes())? {
                value["text"] = String::from_utf8(bytes)
                    .map_err(|e| invalid(e.to_string()))?
                    .into();
                return Ok(true);
            }
            Ok(false)
        }
        Document::MarketRecord => at(value, &["permissions", "*"], permission),
    }
}
