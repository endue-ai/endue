//! The catalogue names only what the built-in apps offer agents, with arguments their schemas take,
//! and its examples agree with what the reader finds in them.

use std::collections::BTreeMap;
use std::path::Path;

use desk_intent::{Catalogue, Need, number_in};
use serde_json::Value;

/// Every agent command of the built-in apps, by id, with its args schema.
fn agent_commands() -> BTreeMap<String, Value> {
    let apps = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
    let mut out = BTreeMap::new();
    for entry in std::fs::read_dir(apps).unwrap() {
        let manifest = entry.unwrap().path().join("app.json");
        let Ok(text) = std::fs::read_to_string(&manifest) else {
            continue;
        };
        let app: Value = serde_json::from_str(&text).unwrap();
        let commands = app["contributes"]["commands"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        for command in commands {
            if command["agent"] == Value::Bool(true) {
                let id = command["id"].as_str().unwrap().to_owned();
                let args = command.get("args").cloned().unwrap_or(Value::Bool(true));
                out.insert(id, args);
            }
        }
    }
    out
}

#[test]
fn rows_name_agent_commands_with_arguments_their_schema_takes() {
    let catalogue = Catalogue::builtin();
    assert!(catalogue.rows.len() >= 10, "the catalogue file reads");
    let commands = agent_commands();
    for row in &catalogue.rows {
        let schema = commands.get(&row.command).unwrap_or_else(|| {
            panic!(
                "{} names {}, which no app offers agents",
                row.key, row.command
            )
        });
        let validator = jsonschema::validator_for(schema).unwrap();
        let needs = row.needs();
        let app = needs
            .iter()
            .any(|n| matches!(n, Need::App { .. }))
            .then_some("Safari");
        for on in [true, false] {
            let args = Value::Object(row.fill(app, Some(on), Some(50)));
            assert!(
                validator.is_valid(&args),
                "{}: {args} against {schema}",
                row.key
            );
        }
        if needs.contains(&Need::App { optional: true }) {
            let args = Value::Object(row.fill(None, None, None));
            assert!(
                validator.is_valid(&args),
                "{}: without an app, {args}",
                row.key
            );
        }
    }
}

#[test]
fn keys_and_sentences_fit_the_relay() {
    let catalogue = Catalogue::builtin();
    let mut keys: Vec<&str> = catalogue.rows.iter().map(|r| r.key.as_str()).collect();
    keys.sort_unstable();
    keys.dedup();
    assert_eq!(keys.len(), catalogue.rows.len(), "keys are unique");
    for row in &catalogue.rows {
        let key = &row.key;
        assert!(
            key.len() <= 64 && key.starts_with(|c: char| c.is_ascii_lowercase()),
            "{key}"
        );
        let allowed = |c: char| c.is_ascii_lowercase() || c.is_ascii_digit() || "_.-".contains(c);
        assert!(key.chars().all(allowed), "{key}");
        assert_ne!(key, "chat");
        assert!(
            !row.when.is_empty() && row.when.chars().count() <= 200,
            "{key}"
        );
        assert_eq!(
            row.needs.len(),
            row.needs().len(),
            "{key}: every need is known"
        );
        assert!(
            row.said.contains_key("en") && row.said.contains_key("ko"),
            "{key}"
        );
    }
}

#[test]
fn examples_cover_both_languages_and_agree_with_the_reader() {
    let catalogue = Catalogue::builtin();
    for row in &catalogue.rows {
        for lang in ["en", "ko"] {
            assert!(
                row.examples.iter().any(|e| e.lang == lang),
                "{} has no {lang} example",
                row.key
            );
        }
        let needs = row.needs();
        for example in &row.examples {
            if needs.contains(&Need::Number) {
                assert_eq!(
                    number_in(&example.line, &example.lang),
                    example.number,
                    "{}",
                    example.line
                );
            }
            if needs.contains(&Need::On) {
                assert!(
                    matches!(example.on.as_deref(), Some("on" | "off")),
                    "{}",
                    example.line
                );
            }
            if needs.contains(&Need::App { optional: false }) {
                assert!(example.app.is_some(), "{}", example.line);
            }
        }
    }
    for lang in ["en", "ko"] {
        assert!(
            catalogue.chat.iter().any(|e| e.lang == lang),
            "chat has no {lang} line"
        );
    }
}
