//! The sets that try the desk's two fixed limits (ADR 0800, ADR 0801): both kinds of example in each
//! language, none twice, each one question the relay takes, and what a limit made of the answers.

use std::collections::BTreeSet;
use std::path::Path;

use desk_intent::{
    Catalogue, DecisionRequest, FINISHED, MET, Tried, TurnExample, ends, tried, turns,
};
use serde_json::Value;

fn fits(request: &DecisionRequest) {
    assert!((1..=500).contains(&request.text.chars().count()));
    let around = request.context.as_deref().unwrap_or_default();
    assert!(around.chars().count() <= 2000);
    assert!((1..=8).contains(&request.questions.len()));
}

#[test]
fn every_line_is_asked_whether_it_is_finished() {
    let (catalogue, lines) = (Catalogue::builtin(), ends());
    let mut seen = BTreeSet::new();
    for its in &lines {
        assert!(seen.insert(&its.line), "{} is there twice", its.line);
        let request = its.request(&catalogue);
        fits(&request);
        assert_eq!(request.text, its.line);
        assert!(request.questions.contains_key(FINISHED));
    }
    for (lang, finished) in [("ko", true), ("ko", false), ("en", true), ("en", false)] {
        let of = lines.iter().filter(|its| its.lang == lang);
        assert!(of.filter(|its| its.finished == finished).count() >= 20);
    }
}

#[test]
fn every_turn_is_asked_about_with_what_it_ran() {
    let turns = turns();
    let mut seen = BTreeSet::new();
    for its in &turns {
        assert!(seen.insert((&its.line, &its.answer)), "{} twice", its.line);
        let request = its.request();
        fits(&request);
        assert!(request.questions.contains_key(MET));
        let work = request.context.unwrap();
        for (command, ok) in &its.steps {
            let ran = if *ok { "done" } else { "failed" };
            assert!(work.contains(&format!("- {command}: {ran}\n")), "{work}");
        }
        assert!(work.ends_with(&its.answer), "{work}");
    }
    for (lang, met) in [("ko", true), ("ko", false), ("en", true), ("en", false)] {
        let of = turns.iter().filter(|its| its.lang == lang);
        assert!(of.filter(|its| its.met == met).count() >= 10);
    }
}

/// The commands `manifest` declares, wherever it does.
fn declared(manifest: &Value, ids: &mut BTreeSet<String>) {
    match manifest {
        Value::Object(fields) => {
            ids.extend(fields.get("id").and_then(Value::as_str).map(str::to_owned));
            fields.values().for_each(|its| declared(its, ids));
        }
        Value::Array(items) => items.iter().for_each(|its| declared(its, ids)),
        _ => {}
    }
}

#[test]
fn the_turns_ran_commands_that_apps_offer() {
    let apps = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps");
    let of = |its: &TurnExample| its.steps.clone().into_iter().map(|(command, _)| command);
    let ran: BTreeSet<String> = turns().iter().flat_map(of).collect();
    for command in ran.iter().filter(|command| command.starts_with("endue.")) {
        let app = command.split('.').nth(1).unwrap();
        let text = std::fs::read_to_string(apps.join(app).join("app.json")).unwrap();
        let mut ids = BTreeSet::new();
        declared(&serde_json::from_str(&text).unwrap(), &mut ids);
        assert!(ids.contains(command), "{command}");
    }
}

#[test]
fn a_limit_takes_what_is_as_sure_and_no_answer_is_never_taken() {
    let judged = [
        (true, Some(0.9)),
        (true, Some(0.89)),
        (true, None),
        (false, Some(0.9)),
        (false, Some(0.1)),
        (false, None),
    ];
    let its = tried(0.9, &judged);
    let expected = Tried {
        so: 3,
        taken: 1,
        not: 3,
        wrongly: 1,
    };
    assert_eq!(its, expected);
    assert_eq!(tried(0.95, &judged).wrongly, 0);
    assert_eq!(tried(0.9, &[]), Tried::default());
}
