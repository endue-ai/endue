//! The catalogue names only what the built-in apps offer agents, with arguments their schemas take,
//! and its examples agree with what the reader finds in them.

mod words;

use std::collections::{BTreeMap, BTreeSet};
use std::path::Path;

use desk_intent::{ACTION, APP, Catalogue, Need, Own, SITE, Values, number_in, questions};
use desk_spoken::Lang;
use serde_json::Value;

use words::words;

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
            let args = Value::Object(row.fill(Values {
                app,
                on: Some(on),
                number: Some(50),
                site: Some("https://www.youtube.com/"),
                line: "보내기 눌러 줘",
            }));
            assert!(
                validator.is_valid(&args),
                "{}: {args} against {schema}",
                row.key
            );
        }
        if needs.contains(&Need::App { optional: true }) {
            let args = Value::Object(row.fill(Values {
                site: Some("https://www.youtube.com/"),
                line: "click Send",
                ..Values::default()
            }));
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
        // What Eris says of a line she ran is in the line's language.
        for lang in Lang::ALL {
            let said = row.said.get(lang.code());
            assert!(
                said.is_some_and(|said| !said.trim().is_empty()),
                "{key}: {lang:?}"
            );
        }
        assert_eq!(row.said.len(), Lang::ALL.len(), "{key}");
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
            // What it expects is a choice for its line, and the app it names is told of first.
            let asked = questions(&catalogue, &example.line, &example.there());
            let told = |question: &str, key: &str| asked.questions[question].criteria.get(key);
            assert!(told(ACTION, &row.key).is_some(), "{}", example.line);
            if example.app.is_some() {
                assert_eq!(told(APP, "a1"), example.app.as_ref(), "{}", example.line);
            }
        }
    }
    for lang in ["en", "ko"] {
        assert!(
            catalogue.chat.iter().any(|e| e.lang == lang),
            "chat has no {lang} line"
        );
        // Lines that name a site or an app and ask for more than to open it, or for nothing, are
        // scored as well.
        let chat = || catalogue.chat.iter().filter(|e| e.lang == lang);
        let sites = chat().filter(|e| e.there().site.is_some());
        assert!(sites.count() >= 3, "{lang}");
        assert!(chat().filter(|e| e.app.is_some()).count() >= 3, "{lang}");
    }
}

#[test]
fn every_act_of_the_everyday_words_is_a_row_that_takes_what_they_say() {
    let catalogue = Catalogue::builtin();
    let ours = Own::builtin();
    let mut acts = BTreeSet::new();
    for lang in Lang::ALL {
        for words in words(lang) {
            let (key, with) = (words.act.as_str(), words.with.as_str());
            let Some(row) = catalogue.row(key) else {
                // The desk's own, which tests/ours.rs looks at.
                let own = ours.iter().any(|own| own.is_for(key));
                assert!(own, "{lang:?}: {key} is no row");
                continue;
            };
            let (needs, said) = (row.needs(), format!("{lang:?}: {}", words.ways));
            assert_eq!(
                needs.contains(&Need::On),
                ["on", "off"].contains(&with),
                "{said}"
            );
            // How many windows an app may have for its name to mean them is the desk's to count.
            let windows = key == "computer.window.close";
            assert_eq!(
                needs.contains(&Need::Number),
                words.number() && !windows,
                "{said}"
            );
            // What is done in an app may be told which.
            let app = needs.iter().any(|need| matches!(need, Need::App { .. }));
            assert_eq!(app, key.starts_with("computer."), "{said}");
            assert!(app || !words.names(), "{said}");
            acts.insert(row.key.clone());
        }
    }
    // A page names its site and a press its control, which the words for each of them read.
    let rows = catalogue.rows.iter().map(|row| row.key.clone());
    let others: Vec<String> = rows.filter(|key| !acts.contains(key)).collect();
    assert_eq!(others, [SITE, "computer.press"]);
}

#[test]
fn what_is_done_by_hand_in_another_app_is_hers() {
    for row in &Catalogue::builtin().rows {
        // Opening an app and placing a window are the person's own, as keys of theirs would be.
        let own = row.key == "computer.open" || row.key.starts_with("computer.place.");
        let hers = row.key.starts_with("computer.") && !own;
        assert_eq!(row.hers, hers, "{}", row.key);
    }
}
