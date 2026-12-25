//! What the desk does with its own windows (`ours.json`, ADR 0999): each act has one command, is asked
//! for in every language, and is told of in each. That the desk has the commands and takes these
//! arguments, the runtime's own test looks at (packages/runtime/src/arrange/ours.test.ts).

mod words;

use std::collections::BTreeSet;
use std::path::Path;

use desk_intent::{Catalogue, Meant, OURS, Own, OwnNeed};
use desk_spoken::Lang;
use serde_json::{Value, json};

use words::words;

/// The desk's own act that `act` asks for, there being one alone.
fn own(act: &str) -> Own {
    let ours = Own::builtin().into_iter();
    let mut its = ours.filter(|own| own.is_for(act));
    let own = its.next().unwrap_or_else(|| panic!("{act} is none"));
    assert_eq!(its.next(), None, "{act} is one act alone");
    own
}

#[test]
fn an_act_goes_by_one_key_and_every_word_for_it_leads_there() {
    let ours = Own::builtin();
    assert!(ours.len() > 25, "the file reads");
    let mut acts = BTreeSet::new();
    for one in &ours {
        assert!(one.key.starts_with(OURS), "{}", one.key);
        for act in one.like.iter().chain([&one.key]) {
            assert!(acts.insert(act), "{act} is two acts");
            assert_eq!(own(act), *one);
        }
    }
    let catalogue = Catalogue::builtin();
    for lang in Lang::ALL {
        let words = words(lang);
        let asked: BTreeSet<&str> = words.iter().map(|words| words.act.as_str()).collect();
        for one in &ours {
            // Where a window is of an app's, the words for the app ask for it.
            let some = one.like.iter().chain([&one.key]).any(|act| {
                let theirs = catalogue.row(act).is_some() && act.starts_with("computer.");
                theirs || asked.contains(act.as_str())
            });
            assert!(some, "{lang:?} has no words for {}", one.key);
        }
        for words in words {
            if catalogue.row(&words.act).is_some() {
                continue;
            }
            let (own, line) = (own(&words.act), format!("{lang:?}: {}", words.ways));
            let takes = |number: &str| own.args.values().any(|value| value == number);
            // So many or all of them, or this one alone.
            let either = takes("$number?");
            assert!(either || takes("$number") == words.number(), "{line}");
            assert!(own.in_a_window() || !words.names(), "{line}");
            assert!(words.number() || words.with.is_empty(), "{line}");
        }
    }
}

#[test]
fn what_she_says_of_it_is_in_every_language_and_short() {
    let catalogue = Catalogue::builtin();
    for own in Own::builtin() {
        for lang in Lang::ALL.map(Lang::code) {
            let row = own.like.first().and_then(|act| catalogue.row(act));
            let theirs = row.map(|row| row.said(lang));
            let said = own.said(lang).or(theirs).unwrap_or_default();
            assert!(!said.is_empty(), "{} says nothing in {lang}", own.key);
            assert!(said.chars().count() <= 60, "{}: {said}", own.key);
            if lang != "en" {
                let english = own.said("en").or(row.map(|row| row.said("en")));
                assert_ne!(Some(said), english, "{} in {lang}", own.key);
            }
        }
        let languages: Vec<&str> = own.said.keys().map(String::as_str).collect();
        assert!(
            languages.is_empty() || languages.len() == Lang::ALL.len(),
            "{}",
            own.key
        );
    }
}

#[test]
fn how_many_it_was_is_said_as_the_command_answers() {
    let own = own("desk.windows.open-agents");
    let said = |lang: Lang, answer: Value| {
        let told = own.counted(lang.code(), &answer);
        told.map(|told| (told.said, told.noted))
    };
    for lang in Lang::ALL {
        let all = said(lang, json!({ "opened": ["a", "b"], "left": 0 })).unwrap();
        let none = said(lang, json!({ "opened": [], "left": 0 })).unwrap();
        let more = said(lang, json!({ "opened": ["a", "b"], "left": 7 })).unwrap();
        assert_eq!([all.1, none.1, more.1], [false, true, true], "{lang:?}");
        assert!(all.0.contains('2') && !none.0.contains('2'), "{all:?}");
        assert!(more.0.contains('2') && more.0.contains('7'), "{more:?}");
        for (said, _) in [&all, &none, &more] {
            assert!(!said.contains('{') && said.chars().count() <= 60, "{said}");
        }
        let counts = own.counts.as_ref().unwrap();
        for words in [&counts.none, &counts.more] {
            assert!(words.contains_key(lang.code()), "{lang:?}");
        }
    }
    let ko = said(Lang::Ko, json!({ "opened": ["a", "b", "c"] })).unwrap();
    assert_eq!(ko, ("에이전트 3개를 열었어요.".to_owned(), false));
    // None opened of those there are, or an answer that does not say.
    for answer in [json!({ "opened": [], "left": 2 }), json!({}), Value::Null] {
        assert_eq!(said(Lang::Ko, answer), None);
    }
    let plain = self::own("desk.windows.close-all");
    assert_eq!(plain.counted("ko", &json!({ "opened": ["a"] })), None);
}

#[test]
fn what_the_browser_does_is_what_it_offers() {
    let apps = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
    for own in Own::builtin().iter().filter(|own| own.app.is_some()) {
        let app = own.app.as_deref().unwrap();
        let folder = app.strip_prefix("endue.").unwrap();
        let manifest = std::fs::read_to_string(apps.join(folder).join("app.json")).unwrap();
        let manifest: Value = serde_json::from_str(&manifest).unwrap();
        assert_eq!(manifest["id"], app);
        let mut commands = manifest["contributes"]["commands"]
            .as_array()
            .unwrap()
            .iter();
        let command = commands.find(|command| command["id"] == own.command.as_str());
        let command = command.unwrap_or_else(|| panic!("{app} has no {}", own.command));
        assert_eq!(command["agent"], true, "{}", own.command);
        let args = Value::Object(own.fill(Meant::default()).unwrap());
        match command.get("args") {
            Some(schema) => {
                let takes = jsonschema::validator_for(schema).unwrap();
                assert!(takes.is_valid(&args), "{}: {args}", own.key);
            }
            None => assert_eq!(args, json!({}), "{}", own.key),
        }
    }
}

#[test]
fn an_act_is_given_the_window_the_tab_and_the_number_it_is_about() {
    let meant = Meant {
        window: Some("w1"),
        tab: Some("t1"),
        number: Some(3),
    };
    let none = Meant::default();
    for (act, in_one, known, unknown) in [
        (
            "computer.place.right-half",
            true,
            json!({ "window": "w1", "fill": "right" }),
            // The one in use, as the command itself takes it.
            Some(json!({ "fill": "right" })),
        ),
        (
            "computer.window.close",
            true,
            json!({ "window": "w1" }),
            None,
        ),
        (
            "desk.tab.close",
            true,
            json!({ "window": "w1", "tab": "t1" }),
            None,
        ),
        ("computer.tab.next", true, json!({}), Some(json!({}))),
        ("computer.back", true, json!({}), Some(json!({}))),
        (
            "desk.windows.only",
            true,
            json!({ "windows": ["w1"] }),
            None,
        ),
        (
            "desk.windows.close-others",
            true,
            json!({ "except": ["w1"] }),
            None,
        ),
        ("desk.windows.close-all", false, json!({}), Some(json!({}))),
        ("desk.desktop.go", false, json!({ "desktop": 3 }), None),
        ("computer.window.new", false, json!({}), Some(json!({}))),
        // So many, or every one.
        (
            "desk.windows.open-agents",
            false,
            json!({ "count": 3 }),
            Some(json!({})),
        ),
        (
            "desk.windows.close-agents",
            false,
            json!({}),
            Some(json!({})),
        ),
    ] {
        let own = own(act);
        assert_eq!(own.in_a_window(), in_one, "{act}");
        assert_eq!(own.fill(meant).map(Value::Object), Some(known), "{act}");
        assert_eq!(own.fill(none).map(Value::Object), unknown, "{act}");
    }
    let number = Some(0);
    let none = Meant { number, ..none };
    assert_eq!(own("desk.windows.open-agents").fill(none), None);
    let first = own("desk.desktop.go").fill(none);
    assert_eq!(first.map(Value::Object), Some(json!({ "desktop": 0 })));
}

#[test]
fn what_an_act_needs_there_is_said_once() {
    for (need, acts) in [
        (OwnNeed::Tabs, &["desk.tab.next", "desk.tab.previous"][..]),
        (
            OwnNeed::Desktops,
            &["desk.desktop.next", "desk.desktop.previous"],
        ),
        (OwnNeed::Closed, &["desk.windows.reopen"]),
        (
            OwnNeed::Others,
            &["desk.windows.only", "desk.windows.close-others"],
        ),
    ] {
        let ours = Own::builtin();
        let needing = ours.iter().filter(|own| own.needs == Some(need));
        let needing: Vec<&str> = needing.map(|own| own.key.as_str()).collect();
        assert_eq!(needing, acts, "{need:?}");
    }
}
