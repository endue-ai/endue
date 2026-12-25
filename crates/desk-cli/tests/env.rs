//! `desk env`: the environment variables endue reads and what each is set to (#922). It needs no
//! desk.

use std::process::{Command, Output};

use desk_env::{Who, table};
use serde_json::Value;

const TOKEN: &str = "fixture-only-token";

fn desk(args: &[&str], env: &[(&str, &str)]) -> Output {
    let mut command = Command::new(env!("CARGO_BIN_EXE_desk"));
    command
        .args(args)
        .env_remove("DESK_SAFE")
        .env_remove("DESK_FULL_PIPELINE")
        .env("ENDUE_BRAIN_TOKEN", TOKEN);
    for (name, value) in env {
        command.env(name, value);
    }
    let out = command.output().expect("desk runs");
    assert_eq!(out.status.code(), Some(0), "{args:?}: {out:?}");
    out
}

/// What it printed, a line a variable, a tab between the columns.
fn lines(out: &Output) -> Vec<Vec<String>> {
    let text = String::from_utf8(out.stdout.clone()).unwrap();
    text.lines()
        .map(|line| line.split('\t').map(str::to_owned).collect())
        .collect()
}

/// The line of `name`: its kind, its default and its value.
fn line<'a>(lines: &'a [Vec<String>], name: &str) -> Option<[&'a str; 3]> {
    let line = lines.iter().find(|line| line[0] == name)?;
    Some([&line[1], &line[2], &line[3]])
}

fn json(out: &Output) -> Vec<Value> {
    let answer: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(answer["ok"], true);
    answer["variables"].as_array().unwrap().clone()
}

#[test]
fn a_line_for_each_variable_a_person_may_set() {
    let out = desk(&["env"], &[("DESK_OLLAMA_URL", "http://127.0.0.1:9")]);
    let lines = lines(&out);
    assert_eq!(
        line(&lines, "DESK_OLLAMA_URL"),
        Some(["text", "http://127.0.0.1:11434", "http://127.0.0.1:9"])
    );
    assert_eq!(line(&lines, "DESK_SAFE"), Some(["flag", "off", "(unset)"]));
    assert_eq!(line(&lines, "DESK_REMOTE_DEBUGGING_PORT"), None);
    assert_eq!(line(&lines, "PATH"), None);
    let names: Vec<&str> = lines.iter().map(|line| line[0].as_str()).collect();
    let person = table().filter(|var| var.who == Who::Person);
    assert_eq!(names, person.map(|var| var.name).collect::<Vec<_>>());
    assert!(lines.iter().all(|line| line.len() == 5), "{lines:#?}");
    assert!(out.stderr.is_empty(), "{out:?}");
}

#[test]
fn all_adds_those_for_development_the_tests_and_the_system() {
    let lines = lines(&desk(
        &["env", "--all"],
        &[
            ("DESK_FULL_PIPELINE", "renderers"),
            ("DESK_COMPOSITOR_HEADLESS", "1"),
            ("PGPASSFILE", "one\ntwo\tthree"),
        ],
    ));
    assert_eq!(
        line(&lines, "DESK_FULL_PIPELINE"),
        Some(["all or renderers or none", "none", "renderers"])
    );
    assert_eq!(
        line(&lines, "DESK_COMPOSITOR_HEADLESS"),
        Some(["flag", "off", "1"])
    );
    assert!(line(&lines, "DESK_SAFE").is_some());
    let [kind, _, value] = line(&lines, "PATH").unwrap();
    assert_eq!(kind, "path");
    assert_eq!(value, std::env::var("PATH").unwrap());
    // A value is one line, whatever it holds.
    let [_, _, value] = line(&lines, "PGPASSFILE").unwrap();
    assert_eq!(value, "one\\ntwo\\tthree");
    assert_eq!(lines.len(), table().count());
}

#[test]
fn json_prints_them_as_json() {
    let person = json(&desk(
        &["env", "--json"],
        &[("DESK_OLLAMA_URL", "http://127.0.0.1:9")],
    ));
    let of = |list: &[Value], name: &str| list.iter().find(|v| v["name"] == name).cloned();
    let ollama = of(&person, "DESK_OLLAMA_URL").unwrap();
    assert_eq!(ollama["kind"], "text");
    assert_eq!(ollama["default"], "http://127.0.0.1:11434");
    assert_eq!(ollama["value"], "http://127.0.0.1:9");
    assert_eq!(ollama["for"], "person");
    assert!(ollama["what"].as_str().is_some_and(|what| !what.is_empty()));
    assert_eq!(of(&person, "DESK_SAFE").unwrap()["value"], Value::Null);
    assert_eq!(of(&person, "PATH"), None);

    let all = json(&desk(&["--json", "env", "--all"], &[]));
    assert_eq!(all.len(), table().count());
    let words = of(&all, "DESK_FULL_PIPELINE").unwrap();
    assert_eq!(words["kind"], "words");
    assert_eq!(
        words["words"],
        serde_json::json!(["all", "renderers", "none"])
    );
}

#[test]
fn a_tokens_value_is_in_neither() {
    let text = desk(&["env", "--all"], &[]);
    let lines = lines(&text);
    assert_eq!(
        line(&lines, "ENDUE_BRAIN_TOKEN").map(|line| line[2]),
        Some("(set)")
    );
    let answer = desk(&["env", "--all", "--json"], &[]);
    for out in [text, answer] {
        assert!(!String::from_utf8_lossy(&out.stdout).contains(TOKEN));
        assert!(!String::from_utf8_lossy(&out.stderr).contains(TOKEN));
    }
}

#[test]
fn a_value_that_does_not_parse_is_one_line_on_stderr() {
    let out = desk(&["env", "--all"], &[("DESK_FULL_PIPELINE", "rendrers")]);
    let said = String::from_utf8(out.stderr).unwrap();
    assert_eq!(said.lines().count(), 1, "{said}");
    assert!(
        said.starts_with("desk: DESK_FULL_PIPELINE is \"rendrers\""),
        "{said}"
    );
}
