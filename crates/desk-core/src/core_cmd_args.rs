use desk_bridge::ErrorCode;
use serde_json::{Map, Value};

use crate::handler::error;
use crate::manifest::schema_registry;

/// Validate cmd.invoke's args against the command's argsSchema (absent args are `{}`).
pub(crate) fn check_args(
    schema: &serde_json::Map<String, Value>,
    args: Option<&serde_json::Map<String, Value>>,
) -> Result<(), desk_bridge::BridgeError> {
    let validator = jsonschema::options()
        .with_registry(schema_registry())
        .should_validate_formats(false)
        .build(&Value::Object(schema.clone()))
        .map_err(|e| error(ErrorCode::InvalidParams, format!("argsSchema: {e}")))?;
    let args = Value::Object(args.cloned().unwrap_or_default());
    let problems: Vec<String> = validator
        .iter_errors(&args)
        .map(|e| format!("args{}: {e}", e.instance_path()))
        .collect();
    if problems.is_empty() {
        Ok(())
    } else {
        Err(error(ErrorCode::InvalidParams, problems.join("; ")))
    }
}

/// `args` with each value a model wrote as text where the schema takes no text read as the
/// schema asks: `"false"` a boolean, `"3"` a number, `"[\"a\"]"` a list, `"{…}"` an object.
/// A model's tool call often quotes them (`show: "false"`), and the call failed on a type its
/// words got right. A value the text does not read as stays as it was, so the check still says
/// what is wrong; a value the schema takes as text is never touched.
pub(crate) fn coerce_args(
    schema: &Map<String, Value>,
    args: Option<Map<String, Value>>,
) -> Option<Map<String, Value>> {
    let mut args = args?;
    coerce_fields(schema, &mut args);
    Some(args)
}

/// Each field of `object` its property's schema names.
fn coerce_fields(schema: &Map<String, Value>, object: &mut Map<String, Value>) {
    let Some(Value::Object(properties)) = schema.get("properties") else {
        return;
    };
    for (key, value) in object.iter_mut() {
        if let Some(Value::Object(property)) = properties.get(key) {
            coerce(property, value);
        }
    }
}

fn coerce(schema: &Map<String, Value>, value: &mut Value) {
    if let Value::String(text) = value
        && let Some(read) = read_as(schema, text)
    {
        *value = read;
    }
    match value {
        Value::Object(object) => coerce_fields(schema, object),
        Value::Array(items) => {
            if let Some(Value::Object(item)) = schema.get("items") {
                for each in items {
                    coerce(item, each);
                }
            }
        }
        _ => {}
    }
}

/// The types `schema` names, one or a list; none when it names no type.
fn types(schema: &Map<String, Value>) -> Vec<&str> {
    match schema.get("type") {
        Some(Value::String(one)) => vec![one.as_str()],
        Some(Value::Array(many)) => many.iter().filter_map(Value::as_str).collect(),
        _ => Vec::new(),
    }
}

/// `text` read as the first type of `schema` it is, unless the schema takes text as it is.
fn read_as(schema: &Map<String, Value>, text: &str) -> Option<Value> {
    let types = types(schema);
    if types.is_empty() || types.contains(&"string") {
        return None;
    }
    let trimmed = text.trim();
    types.iter().find_map(|kind| match *kind {
        "boolean" => match trimmed.to_ascii_lowercase().as_str() {
            "true" => Some(Value::Bool(true)),
            "false" => Some(Value::Bool(false)),
            _ => None,
        },
        "integer" => trimmed.parse::<i64>().ok().map(Value::from),
        "number" => trimmed
            .parse::<f64>()
            .ok()
            .filter(|n| n.is_finite())
            .and_then(|n| serde_json::Number::from_f64(n).map(Value::Number)),
        "array" => serde_json::from_str::<Value>(trimmed)
            .ok()
            .filter(Value::is_array),
        "object" => serde_json::from_str::<Value>(trimmed)
            .ok()
            .filter(Value::is_object),
        "null" => (trimmed == "null").then_some(Value::Null),
        _ => None,
    })
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn map(value: Value) -> Map<String, Value> {
        match value {
            Value::Object(map) => map,
            _ => unreachable!("an object"),
        }
    }

    fn coerced(schema: Value, args: Value) -> Value {
        Value::Object(coerce_args(&map(schema), Some(map(args))).unwrap_or_default())
    }

    #[test]
    fn a_quoted_boolean_is_read_as_one_and_then_passes() {
        let schema = json!({
            "type": "object",
            "properties": { "show": { "type": "boolean" }, "more": { "type": "boolean" } },
            "additionalProperties": false
        });
        let args = coerced(schema.clone(), json!({ "show": "false", "more": " TRUE " }));
        assert_eq!(args, json!({ "show": false, "more": true }));
        assert!(check_args(&map(schema.clone()), args.as_object()).is_ok());
        // As it came, the check refused it.
        let raw = map(json!({ "show": "false" }));
        let refused = check_args(&map(schema), Some(&raw)).unwrap_err();
        assert!(refused.message.contains("args/show"), "{}", refused.message);
    }

    #[test]
    fn numbers_lists_and_objects_written_as_text_are_read() {
        let schema = json!({
            "type": "object",
            "properties": {
                "limit": { "type": "integer" },
                "chars": { "type": ["number", "null"] },
                "ids": { "type": "array", "items": { "type": "integer" } },
                "where": { "type": "object", "properties": { "near": { "type": "boolean" } } }
            }
        });
        let args = coerced(
            schema,
            json!({
                "limit": "50",
                "chars": "1.5",
                "ids": "[\"1\", 2]",
                "where": "{\"near\": \"true\"}"
            }),
        );
        assert_eq!(
            args,
            json!({ "limit": 50, "chars": 1.5, "ids": [1, 2], "where": { "near": true } })
        );
    }

    #[test]
    fn text_the_schema_takes_and_text_that_reads_as_nothing_stay() {
        let schema = json!({
            "type": "object",
            "properties": {
                "name": { "type": "string" },
                "either": { "type": ["string", "boolean"] },
                "show": { "type": "boolean" },
                "limit": { "type": "integer" },
                "free": {}
            }
        });
        let args = json!({
            "name": "false",
            "either": "true",
            "show": "yes",
            "limit": "1.5",
            "free": "3",
            "unknown": "false"
        });
        assert_eq!(coerced(schema, args.clone()), args);
    }

    #[test]
    fn no_args_stay_none_and_a_schema_without_properties_changes_nothing() {
        assert_eq!(coerce_args(&map(json!({ "type": "object" })), None), None);
        let args = json!({ "show": "false" });
        assert_eq!(coerced(json!({ "type": "object" }), args.clone()), args);
    }
}
