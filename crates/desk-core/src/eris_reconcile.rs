//! What agrees and what does not (#1500): `desk.eris.reconcile` takes the records Eris made of what
//! she read (`key`, `value`, `source` as a cite's ref) and answers them grouped by key. Values that
//! agree are one, with all their sources; values that differ are a conflict, each side with its
//! own sources. Nothing is decided for the person: a conflict goes into her brief as one, or she
//! asks. A source no read of the task gave is named, so she knows before the brief refuses it.

use serde_json::{Map, Value, json};

use desk_bridge::CommandInfo;

use crate::eris_brief::{PROVIDER, keywords};

pub(crate) const RECONCILE: &str = "desk.eris.reconcile";
/// The most records one call takes.
const RECORDS: u64 = 200;

pub(crate) fn info() -> CommandInfo {
    let value = json!({ "type": ["string", "number", "boolean"] });
    let record = json!({ "type": "object", "properties": {
            "key": { "type": "string", "minLength": 1, "maxLength": 120 },
            "value": value,
            "source": { "type": "string", "minLength": 1, "maxLength": 500 } },
        "required": ["key", "value", "source"], "additionalProperties": false });
    let args = json!({ "type": "object", "properties": {
            "records": { "type": "array", "minItems": 1, "maxItems": RECORDS, "items": record } },
        "required": ["records"], "additionalProperties": false });
    CommandInfo {
        id: RECONCILE.to_owned(),
        title: "Eris: put together what she read".to_owned(),
        description: Some(
            "Put together facts read from several places before writing them up: give each fact \
             as a record (key: what it is, such as \"Q4 revenue\" or \"meeting time\"; value; \
             source: the cite.ref of the answer it came from, with #<place> for a page, sheet \
             cell or heading of a file). Answers the records grouped by key: values that agree \
             are one with all their sources, values that differ are a conflict with each side's \
             sources. It decides nothing: put a conflict in the brief as one, or ask the person."
                .to_owned(),
        ),
        keywords: Some(keywords(&[
            "reconcile",
            "compare",
            "conflict",
            "agree",
            "figures",
            "맞춰",
            "비교",
            "대조",
            "照合",
            "比較",
            "核对",
            "对比",
            "comparer",
            "abgleichen",
        ])),
        args_schema: args.as_object().cloned(),
        when: None,
        provider: PROVIDER.to_owned(),
        undo: None,
        result_schema: None,
        agent: Some(true),
        read_only: Some(true),
        irreversible: None,
        risk: None,
    }
}

/// One value of a key, as first given, with the sources that gave it.
struct Side {
    value: String,
    sources: Vec<String>,
}

/// The records of `args` grouped by key, in the order keys first come; `label` names a source a
/// read of the task gave, and the others are listed as unknown.
pub(crate) fn reconcile(
    args: &Map<String, Value>,
    label: impl Fn(&str) -> Option<String>,
) -> Value {
    let records = args.get("records").and_then(Value::as_array);
    let mut keys: Vec<(String, String, Vec<Side>)> = Vec::new();
    for record in records.into_iter().flatten() {
        let key = record["key"].as_str().unwrap_or_default().trim();
        let source = record["source"]
            .as_str()
            .unwrap_or_default()
            .trim()
            .to_owned();
        let value = match &record["value"] {
            Value::String(text) => text.trim().to_owned(),
            other => other.to_string(),
        };
        let folded = fold(key);
        let at = match keys.iter().position(|(k, _, _)| *k == folded) {
            Some(at) => at,
            None => {
                keys.push((folded, key.to_owned(), Vec::new()));
                keys.len() - 1
            }
        };
        let sides = &mut keys[at].2;
        match sides.iter_mut().find(|side| same(&side.value, &value)) {
            Some(side) if side.sources.contains(&source) => {}
            Some(side) => side.sources.push(source),
            None => sides.push(Side {
                value,
                sources: vec![source],
            }),
        }
    }
    let mut unknown: Vec<String> = Vec::new();
    let mut cited = |sources: &[String]| -> Vec<Value> {
        let named = sources.iter().map(|source| match label(source) {
            Some(label) => json!({ "ref": source, "label": label }),
            None => {
                if !unknown.contains(source) {
                    unknown.push(source.clone());
                }
                json!({ "ref": source })
            }
        });
        named.collect()
    };
    let mut conflicts = 0;
    let mut groups = Vec::new();
    for (_, key, sides) in &keys {
        if let [side] = &sides[..] {
            let sources = cited(&side.sources);
            groups.push(
                json!({ "key": key, "agreed": true, "value": side.value, "sources": sources }),
            );
            continue;
        }
        conflicts += 1;
        let values: Vec<Value> = sides
            .iter()
            .map(|side| json!({ "value": side.value, "sources": cited(&side.sources) }))
            .collect();
        groups.push(json!({ "key": key, "agreed": false, "values": values }));
    }
    let say = match (conflicts, unknown.is_empty()) {
        (0, true) => "Every key agrees. Cite each line of the brief with its sources.",
        (_, true) => {
            "Nothing is decided: put each conflict in the brief as one (conflict: true, \
            each value with its own sources), or ask the person which is right."
        }
        _ => {
            "Some sources were given by no read of this task: read them first, or leave them \
            out; the brief refuses them."
        }
    };
    json!({ "groups": groups, "conflicts": conflicts, "unknown": unknown, "say": say })
}

/// A key as it is compared: lower case, one space between words.
fn fold(text: &str) -> String {
    let words: Vec<String> = text.split_whitespace().map(str::to_lowercase).collect();
    words.join(" ")
}

/// Whether two values agree: the same number however it is written ("1,200" and "1200.0"), or the
/// same words whatever their case and spacing.
fn same(a: &str, b: &str) -> bool {
    match (number(a), number(b)) {
        (Some(x), Some(y)) => (x - y).abs() <= f64::EPSILON * x.abs().max(y.abs()).max(1.0),
        _ => fold(a) == fold(b),
    }
}

fn number(text: &str) -> Option<f64> {
    let bare: String = text
        .chars()
        .filter(|c| *c != ',' && !c.is_whitespace())
        .collect();
    bare.parse::<f64>().ok().filter(|n| n.is_finite())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_that_agree_are_one_and_those_that_differ_a_conflict() {
        let args = json!({ "records": [
            { "key": "Revenue", "value": "1,200", "source": "file:~/q4.xlsx#Sheet1!D4" },
            { "key": "revenue ", "value": 1200, "source": "mail:7" },
            { "key": "Meeting", "value": "10:00", "source": "endue.calendar:ev-1" },
            { "key": "meeting", "value": "11:00", "source": "mail:9" },
            { "key": "meeting", "value": "10:00", "source": "made-up:1" }] });
        let known = |r: &str| (r != "made-up:1").then(|| format!("label of {r}"));
        let answer = reconcile(args.as_object().unwrap(), known);
        let groups = answer["groups"].as_array().unwrap();
        assert_eq!(groups[0]["agreed"], true, "{answer}");
        assert_eq!(groups[0]["value"], "1,200");
        assert_eq!(groups[0]["sources"].as_array().unwrap().len(), 2);
        assert_eq!(groups[1]["agreed"], false);
        assert_eq!(groups[1]["values"][0]["value"], "10:00");
        assert_eq!(
            groups[1]["values"][0]["sources"][1],
            json!({ "ref": "made-up:1" })
        );
        assert_eq!(
            groups[1]["values"][1]["sources"][0]["label"],
            "label of mail:9"
        );
        assert_eq!(answer["conflicts"], 1);
        assert_eq!(answer["unknown"], json!(["made-up:1"]));
        assert!(same("Ship it", "ship  IT") && !same("1200", "1250"));
    }
}
