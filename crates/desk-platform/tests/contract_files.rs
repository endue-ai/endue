//! Every contract of the platform (`specs/platform/v0/*.yaml`) reads as one: what it refers to is
//! there, each operation has a name no other has, and says what each part of its path is.

#[path = "support/space_contracts.rs"]
mod space_contracts;

use std::collections::BTreeMap;

use serde_json::Value;
use space_contracts::{files, operations, read};

/// Each `$ref` under `value`.
fn references(value: &Value, into: &mut Vec<String>) {
    match value {
        Value::Object(fields) => {
            for (key, value) in fields {
                match value.as_str() {
                    Some(told) if key == "$ref" => into.push(told.to_owned()),
                    _ => references(value, into),
                }
            }
        }
        Value::Array(items) => items.iter().for_each(|item| references(item, into)),
        _ => {}
    }
}

#[test]
fn what_a_contract_refers_to_is_there() {
    let documents: BTreeMap<String, Value> = files(|name| name.ends_with(".yaml"))
        .into_iter()
        .map(|file| (file.clone(), read(&file)))
        .collect();
    assert!(documents.len() >= 9, "{:?}", documents.keys());
    let mut missing = Vec::new();
    for (file, document) in &documents {
        let mut told = Vec::new();
        references(document, &mut told);
        for reference in told {
            let (other, place) = reference.split_once('#').unwrap_or((&reference, ""));
            let other = if other.is_empty() { file } else { other };
            if documents
                .get(other)
                .and_then(|d| d.pointer(place))
                .is_none()
            {
                missing.push(format!("{file}: {reference}"));
            }
        }
    }
    assert_eq!(missing, Vec::<String>::new());
}

#[test]
fn each_operation_has_a_name_of_its_own_and_says_what_is_in_its_path() {
    let mut names: BTreeMap<String, String> = BTreeMap::new();
    for file in files(|name| name.ends_with(".openapi.yaml")) {
        let document = read(&file);
        for (method, path, operation) in operations(&document) {
            let place = format!("{file}: {method} {path}");
            let name = operation["operationId"]
                .as_str()
                .unwrap_or_else(|| panic!("{place}: no name"));
            if let Some(first) = names.insert(name.to_owned(), place.clone()) {
                panic!("{name} is {first} and {place}");
            }
            let mut given: Vec<&str> = [&document["paths"][&path], operation]
                .iter()
                .filter_map(|holder| holder["parameters"].as_array())
                .flatten()
                .map(|parameter| match parameter["$ref"].as_str() {
                    Some(told) => document.pointer(told.trim_start_matches('#')).unwrap(),
                    None => parameter,
                })
                .filter(|parameter| parameter["in"] == "path")
                .filter_map(|parameter| parameter["name"].as_str())
                .collect();
            let mut wanted: Vec<&str> = path
                .split('/')
                .filter_map(|part| part.strip_prefix('{')?.strip_suffix('}'))
                .collect();
            given.sort_unstable();
            wanted.sort_unstable();
            assert_eq!(given, wanted, "{place}");
        }
    }
    assert!(names.len() >= 60, "only {} operations", names.len());
}
