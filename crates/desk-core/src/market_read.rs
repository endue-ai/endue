//! A market's index read entry by entry (ADR 0934), the app market's `entries` and the theme
//! market's `themes` alike: a field the desk does not know, on the index or on an entry, is ignored;
//! an entry it cannot read, or whose `needs` names a field it does not read, is left out alone with
//! why. What answers for the whole index (that it is an object, its format, its size limit) refuses
//! it as before, and so does a signature or a digest, which are checked on the bytes and the bundle.

use std::collections::BTreeSet;

use desk_bridge::SCHEMAS;
use serde::de::DeserializeOwned;
use serde_json::Value;

/// How many entries left out a market's problems name; the rest are counted in one line more.
const NAMED: usize = 20;

/// What a desk knows of an index: its fields, the list its entries are in, and an entry's fields.
pub(crate) struct Shape {
    fields: BTreeSet<String>,
    list: &'static str,
    entry: BTreeSet<String>,
}

impl Shape {
    /// The fields of the definitions `index` and `entry` in the embedded schema `schema`, the
    /// entries in `list`.
    #[expect(
        clippy::expect_used,
        reason = "the schemas come with the build, whatever the desk is given"
    )]
    pub(crate) fn of(schema: &str, index: &str, entry: &str, list: &'static str) -> Self {
        let text = SCHEMAS
            .iter()
            .find(|(id, _)| *id == schema)
            .map(|(_, t)| *t);
        let doc: Value = serde_json::from_str(text.expect("the schema is embedded"))
            .expect("an embedded schema is JSON");
        let fields = |name: &str| -> BTreeSet<String> {
            let properties = doc["$defs"][name]["properties"].as_object();
            properties
                .into_iter()
                .flatten()
                .map(|(k, _)| k.clone())
                .collect()
        };
        Self {
            fields: fields(index),
            list,
            entry: fields(entry),
        }
    }
}

/// The index `value` as `T`, and each entry left out with why (the first `NAMED`, then a count).
/// Fields the desk does not know are taken out first; `upgrade` brings an entry of an earlier
/// format up. Then `validator` (the index's definition) checks it: an error inside an entry leaves
/// that entry out, any other refuses the index, as `what` says.
pub(crate) fn read<T: DeserializeOwned>(
    mut value: Value,
    shape: &Shape,
    validator: &jsonschema::Validator,
    what: &str,
    upgrade: impl Fn(&mut Value) -> Result<(), String>,
) -> Result<(T, Vec<String>), String> {
    let mut why: Vec<Option<String>> = Vec::new();
    if let Some(index) = value.as_object_mut() {
        index.retain(|key, _| shape.fields.contains(key));
        if let Some(Value::Array(entries)) = index.get_mut(shape.list) {
            why = entries
                .iter_mut()
                .map(|e| fit(e, shape, &upgrade))
                .collect();
        }
    }
    let list = format!("/{}/", shape.list);
    for problem in validator.iter_errors(&value) {
        let at = problem.instance_path().to_string();
        let Some((n, inside)) = entry_at(&at, &list) else {
            return Err(format!("{what}: {at}: {problem}"));
        };
        if let Some(slot) = why.get_mut(n).filter(|slot| slot.is_none()) {
            *slot = Some(match inside {
                "" => problem.to_string(),
                inside => format!("{inside}: {problem}"),
            });
        }
    }
    let mut left_out = Vec::new();
    if let Some(Value::Array(entries)) = value.get_mut(shape.list) {
        let all = std::mem::take(entries);
        for (n, (entry, why)) in all.into_iter().zip(why).enumerate() {
            match why {
                None => entries.push(entry),
                Some(why) => left_out.push(format!("{} is left out: {why}", name(&entry, n))),
            }
        }
    }
    if left_out.len() > NAMED {
        let more = left_out.len() - NAMED;
        left_out.truncate(NAMED);
        left_out.push(format!("{more} more entries are left out"));
    }
    let index = serde_json::from_value(value).map_err(|e| format!("{what}: {e}"))?;
    Ok((index, left_out))
}

/// `entry` without the fields the desk does not know and brought up to this format, or why the
/// desk leaves it out before it is checked.
fn fit(
    entry: &mut Value,
    shape: &Shape,
    upgrade: &impl Fn(&mut Value) -> Result<(), String>,
) -> Option<String> {
    let object = entry.as_object_mut()?;
    let needs = object.get("needs").and_then(Value::as_array);
    let unknown = needs.into_iter().flatten().filter_map(Value::as_str);
    if let Some(field) = unknown
        .filter(|field| plain(field))
        .find(|field| !shape.entry.contains(*field))
    {
        return Some(format!("it needs {field}, which this desk does not read"));
    }
    object.retain(|key, _| shape.entry.contains(key));
    upgrade(entry).err()
}

/// The entry and the path inside it an error at `at` is about, when it is inside one of `list`.
fn entry_at<'a>(at: &'a str, list: &str) -> Option<(usize, &'a str)> {
    let rest = at.strip_prefix(list)?;
    let (n, inside) = rest.find('/').map_or((rest, ""), |i| rest.split_at(i));
    Some((n.parse().ok()?, inside))
}

/// How an entry is named when it is left out: its id when that is a plain one, else its place.
fn name(entry: &Value, n: usize) -> String {
    let id = entry
        .get("id")
        .and_then(Value::as_str)
        .filter(|id| plain(id));
    id.map_or_else(|| format!("entry {}", n + 1), str::to_owned)
}

/// A name a desk may repeat in a message: 64 letters, digits, dots, dashes or underscores at most.
fn plain(name: &str) -> bool {
    let fine = |c: char| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_');
    !name.is_empty() && name.len() <= 64 && name.chars().all(fine)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_error_is_placed_in_its_entry_or_on_the_index() {
        assert_eq!(
            entry_at("/entries/3/sha256", "/entries/"),
            Some((3, "/sha256"))
        );
        assert_eq!(entry_at("/entries/0", "/entries/"), Some((0, "")));
        assert_eq!(entry_at("/entries", "/entries/"), None);
        assert_eq!(entry_at("/format", "/entries/"), None);
        assert_eq!(entry_at("", "/entries/"), None);
        assert_eq!(entry_at("/entries/x/id", "/entries/"), None);
    }

    #[test]
    fn a_left_out_entry_is_named_by_a_plain_id_or_its_place() {
        assert_eq!(
            name(&serde_json::json!({ "id": "acme.board" }), 0),
            "acme.board"
        );
        assert_eq!(name(&serde_json::json!(42), 3), "entry 4");
        let odd = serde_json::json!({ "id": "acme\u{202e}.board" });
        assert_eq!(name(&odd, 1), "entry 2");
        assert_eq!(
            name(&serde_json::json!({ "id": "a".repeat(65) }), 0),
            "entry 1"
        );
    }
}
