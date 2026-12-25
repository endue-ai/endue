//! An agent command offered outside its app must still say what it acts on (ADR 0495): once a
//! turn can name a command whose app is not in front, "Send a saved request" has to say whose.
//! Every built-in app's agent command, as cmd.tools shows it to an agent, names its app, and an
//! agent that asks for the Computer app by its name finds its commands first.

mod support;

use std::fs;
use std::path::PathBuf;

use desk_core::Core;
use serde_json::{Value, json};
use support::*;

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// Every built-in app with agent commands: its folder and manifest.
fn built_ins() -> Vec<(PathBuf, Value)> {
    let mut apps: Vec<(PathBuf, Value)> = fs::read_dir(root().join("apps"))
        .expect("apps/")
        .flatten()
        .filter_map(|entry| {
            let dir = entry.path();
            let text = fs::read_to_string(dir.join("app.json")).ok()?;
            let manifest: Value = serde_json::from_str(&text).expect("an app.json reads");
            Some((dir, manifest))
        })
        .filter(|(_, manifest)| !agent_commands(manifest).is_empty())
        .collect();
    apps.sort_by(|a, b| a.0.cmp(&b.0));
    apps
}

fn agent_commands(manifest: &Value) -> Vec<Value> {
    let commands = manifest["contributes"]["commands"].as_array().cloned();
    let commands = commands.unwrap_or_default().into_iter();
    commands.filter(|c| c["agent"] == json!(true)).collect()
}

/// A desk with every one of `apps` on and its agent commands registered.
fn desk(name: &str, apps: &[(PathBuf, Value)]) -> Core {
    let core = Core::new(roots(&home(name))).with_prompter(SayYes);
    grant(&core, "desk", json!({ "permission": "app:manage" }));
    for (dir, manifest) in apps {
        let app = manifest["id"].as_str().unwrap();
        core.install_app(dir, true);
        let enable =
            json!({ "app": app, "enabled": true, "scope": { "permission": "app:manage" } });
        call(&core, "desk", "app.setEnabled", enable).expect("a built-in turns on");
        for command in agent_commands(manifest) {
            let params = json!({ "id": command["id"], "title": command["title"] });
            call(&core, app, "cmd.register", params).expect("a built-in registers its command");
        }
    }
    core
}

#[test]
fn every_offered_agent_command_says_what_it_acts_on() {
    let apps = built_ins();
    assert!(
        apps.len() >= 40,
        "{} apps offer agents commands",
        apps.len()
    );
    let core = desk("tool-described", &apps);
    let mut silent = Vec::new();
    for (_, manifest) in &apps {
        let app = manifest["id"].as_str().unwrap();
        let name = manifest["name"].as_str().unwrap_or(app).to_lowercase();
        let segment = app.split('.').nth(1).unwrap_or(app);
        let params = json!({ "query": segment, "limit": 200 });
        let answer = call(&core, "agent:theo", "cmd.tools", params).unwrap();
        let theirs: Vec<&Value> = answer["tools"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|t| t["provider"] == app)
            .collect();
        assert_eq!(
            theirs.len(),
            agent_commands(manifest).len(),
            "{app}'s commands are listed"
        );
        for tool in theirs {
            let description = tool["description"].as_str().unwrap_or_default();
            if !description.to_lowercase().contains(&name) {
                silent.push(format!("{}: {description}", tool["command"]));
            }
        }
    }
    assert!(
        silent.is_empty(),
        "{} do not name their app:\n{}",
        silent.len(),
        silent.join("\n")
    );
}

/// In a person's line the word mostly says where, and a turn counts it so (`tool_rank/computer.rs`).
/// In a query it is the app's name.
#[test]
fn a_query_for_the_computer_finds_the_app_of_that_name_first() {
    let core = desk("tool-computer", &built_ins());
    for (query, first) in [
        ("computer", None),
        ("컴퓨터", None),
        ("computer click", Some("endue.computer.click")),
        ("컴퓨터 클릭", Some("endue.computer.click")),
    ] {
        let params = json!({ "query": query, "limit": 5 });
        let answer = call(&core, "agent:theo", "cmd.tools", params).unwrap();
        let found = answer["tools"].as_array().unwrap();
        let theirs = found.iter().all(|t| t["provider"] == "endue.computer");
        assert!(theirs && found.len() == 5, "{query}: {answer}");
        assert!(
            first.is_none_or(|id| found[0]["command"] == id),
            "{query}: {answer}"
        );
    }
}
