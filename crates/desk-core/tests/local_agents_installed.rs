//! The installed Claude Code and Codex work confined (ADR 0590): each that is on this Mac is asked
//! to read a file in a folder of its own, under what the desk lets it reach, and what it was
//! refused is printed. Their needs are a list (`local_agents/needs.rs`) that a new version of them
//! can outgrow. Run by hand on a Mac where they are signed in:
//! `cargo test -p desk-core --test local_agents_installed -- --ignored --nocapture`.
#![cfg(target_os = "macos")]

mod support;

use std::fs;
use std::time::{Duration, Instant};

use desk_core::{Core, LocalAgents, LocalAgentsOptions};
use serde_json::{Value, json};
use support::{call, grant, roots};

/// How long one answer may take.
const LONG: Duration = Duration::from_secs(180);

/// Ask `agent` for `prompt` in `folder`; the run once it ended, or none when it is not here.
fn ask(core: &Core, agent: &str, folder: &str, prompt: &str) -> Option<Value> {
    let manage = json!({ "permission": "agents:manage" });
    let ask = json!({ "agent": agent, "prompt": prompt, "cwd": folder,
        "access": "read-only", "scope": manage });
    let started = call(core, "desk", "agents.ask", ask).ok()?;
    let id = started["run"]["runId"].clone();
    let until = Instant::now() + LONG;
    loop {
        let listed = call(core, "desk", "agents.runs", json!({ "scope": manage })).unwrap();
        let runs = listed["runs"].as_array().unwrap();
        let run = runs.iter().find(|run| run["runId"] == id).unwrap();
        if run["state"] != "running" {
            return Some(run.clone());
        }
        assert!(Instant::now() < until, "{agent} never ended");
        std::thread::sleep(Duration::from_millis(100));
    }
}

#[test]
#[ignore = "asks the installed Claude Code and Codex, which need their sign-in and the network"]
fn the_installed_programs_read_their_folder_confined() {
    let home = std::env::home_dir().unwrap();
    let place = std::env::temp_dir().join(format!("desk-installed-{}", std::process::id()));
    let folder = place.join("work");
    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("note.txt"), "The word is kumquat.\n").unwrap();
    // The desk's own folder is shut to them, so it is beside the one they work in.
    let options = LocalAgentsOptions::new(&home, Some(place.join("desk/agents")));
    let core = Core::new(roots(&home)).with_local_agents(LocalAgents::new(options));
    let core = std::sync::Arc::new(core);
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    grant(&core, "desk", json!({ "permission": "log:read" }));
    let on = json!({ "key": "confined", "value": true });
    call(&core, "endue.local-agents", "settings.set", on).unwrap();
    let mut wrong = Vec::new();
    for agent in ["claude", "codex"] {
        let prompt = "Read note.txt in this folder with a command or your tools, and answer with \
                      the word it names.";
        let Some(run) = ask(&core, agent, &folder.display().to_string(), prompt) else {
            eprintln!("{agent} is not here: skipped");
            continue;
        };
        eprintln!(
            "{agent}: {}: {} {}",
            run["state"], run["text"], run["error"]
        );
        let said = run["text"].as_str().unwrap_or_default().to_lowercase();
        if run["state"] != "done" || !said.contains("kumquat") {
            wrong.push(agent);
        }
    }
    let tail = json!({ "channel": "perm", "count": 200, "scope": { "permission": "log:read" } });
    let log = call(&core, "desk", "log.tail", tail).unwrap();
    for entry in log["entries"].as_array().unwrap() {
        let said = &entry["fields"];
        if said["decision"] == "denied" {
            eprintln!(
                "refused {}: {} {}",
                said["caller"], said["permission"], said["target"]
            );
        }
    }
    fs::remove_dir_all(&place).unwrap();
    assert!(wrong.is_empty(), "{wrong:?} did not read its folder");
}
