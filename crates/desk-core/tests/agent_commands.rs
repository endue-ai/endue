//! Commands as agents' tools (ADR 0088): a registration takes what it leaves out from the manifest,
//! an agent command needs a description and an irreversible one never reads only, and cmd.tools
//! lists the agent commands an agent's allowlist could let it run (an installed app's as granted,
//! ADR 0268), or another caller's grants cover.

mod support;

use std::fs;
use std::path::Path;

use desk_bridge::ErrorCode;
use desk_core::Core;
use serde_json::{Value, json};
use support::*;

const GIT: &str = "example.git";
const MIRA: &str = "agent:mira";

fn core_with(home: &Path, init: &str) -> Core {
    let file = home.join("init.yaml");
    fs::write(&file, init).unwrap();
    Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_init_file(file)
}

/// `example.git`: a read-only agent command with schemas, an irreversible one, and one for people.
fn git_app(core: &Core, home: &Path) {
    let dir = home.join("apps/git");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>git</p>").unwrap();
    let manifest = json!({ "id": GIT, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "contributes": { "commands": [
            { "id": "example.git.state", "title": "Git: state", "keywords": ["branch"],
              "description": "The branch and the changed files.",
              "args": { "type": "object", "properties": { "path": { "type": "string" } },
                        "additionalProperties": false },
              "result": { "type": "object" }, "agent": true, "readOnly": true },
            { "id": "example.git.push", "title": "Git: push", "description": "Push the branch.",
              "agent": true, "irreversible": true },
            { "id": "example.git.open", "title": "Git: open" } ] } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, false);
    for id in ["example.git.state", "example.git.push", "example.git.open"] {
        call(core, GIT, "cmd.register", json!({ "id": id, "title": id })).unwrap();
    }
}

fn every_command() -> Value {
    json!({ "permission": "cmd:invoke", "ids": ["*"] })
}

fn tools(core: &Core, caller: &str, params: Value) -> Vec<Value> {
    let listed = call(core, caller, "cmd.tools", params).unwrap();
    listed["tools"].as_array().unwrap().clone()
}

fn commands_of(tools: &[Value]) -> Vec<&str> {
    tools
        .iter()
        .map(|t| t["command"].as_str().unwrap())
        .collect()
}

#[test]
fn a_registration_takes_what_it_leaves_out_from_the_manifest() {
    let home = home("agent-cmd-manifest");
    let core = core_with(&home, "");
    git_app(&core, &home);
    grant(&core, "desk", every_command());
    let listed = call(
        &core,
        "desk",
        "cmd.list",
        json!({ "scope": every_command() }),
    )
    .unwrap();
    let commands = listed["commands"].as_array().unwrap();
    let state = &commands[0];
    assert_eq!(state["description"], "The branch and the changed files.");
    assert_eq!(state["argsSchema"]["properties"]["path"]["type"], "string");
    assert_eq!(state["resultSchema"], json!({ "type": "object" }));
    assert_eq!(
        (state["agent"].clone(), state["readOnly"].clone()),
        (json!(true), json!(true))
    );
    assert_eq!(commands[1]["irreversible"], true);
    assert!(commands[2].get("agent").is_none(), "{}", commands[2]);

    // The manifest's args are checked like any argsSchema.
    let params = json!({ "id": "example.git.state", "args": { "branch": 1 },
        "scope": every_command() });
    let refused = call(&core, "desk", "cmd.invoke", params).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams);

    // What the call says wins over the manifest: agent false takes the command off the tools.
    let updated = json!({ "id": "example.git.state", "title": "State", "agent": false });
    call(&core, GIT, "cmd.register", updated).unwrap();
    let left = tools(&core, "desk", json!({}));
    assert_eq!(commands_of(&left), ["example.git.push"]);
}

#[test]
fn an_agent_command_needs_a_description_and_an_irreversible_one_never_reads_only() {
    let home = home("agent-cmd-rules");
    let core = core_with(&home, "");
    git_app(&core, &home);
    let bare = json!({ "id": "example.git.blame", "title": "Blame", "agent": true });
    let refused = call(&core, GIT, "cmd.register", bare).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams);
    assert!(
        refused.message.contains("description"),
        "{}",
        refused.message
    );
    let empty = json!({ "id": "example.git.blame", "title": "Blame", "agent": true,
        "description": "" });
    assert!(call(&core, GIT, "cmd.register", empty).is_err());

    let reading = json!({ "id": "example.git.push", "title": "Push", "readOnly": true });
    let refused = call(&core, GIT, "cmd.register", reading).unwrap_err();
    assert_eq!(refused.code, ErrorCode::InvalidParams);
    // The refused update left the command as it was.
    grant(&core, "desk", every_command());
    let push = &tools(&core, "desk", json!({ "query": "push" }))[0];
    assert_eq!(push["irreversible"], true);
    assert!(push.get("readOnly").is_none());

    let described = json!({ "id": "example.git.blame", "title": "Blame", "agent": true,
        "description": "Who changed each line.", "readOnly": true,
        "resultSchema": { "type": "array" } });
    call(&core, GIT, "cmd.register", described).unwrap();
    let blame = &tools(&core, "desk", json!({ "query": "blame" }))[0];
    assert_eq!(blame["name"], "example_git_blame");
    assert_eq!(blame["resultSchema"], json!({ "type": "array" }));
}

#[test]
fn a_caller_that_is_no_agent_sees_the_tools_its_grants_cover() {
    let home = home("agent-cmd-callers");
    let core = core_with(&home, "");
    git_app(&core, &home);
    assert!(tools(&core, NOTES, json!({})).is_empty());
    grant(
        &core,
        NOTES,
        json!({ "permission": "cmd:invoke", "ids": ["example.git.state"] }),
    );
    let shown = tools(&core, NOTES, json!({}));
    assert_eq!(commands_of(&shown), ["example.git.state"]);
    assert_eq!(shown[0]["granted"], true);
    assert_eq!(shown[0]["provider"], GIT);
    assert_eq!(shown[0]["title"], "example.git.state");

    grant(&core, "desk", every_command());
    let all = tools(&core, "desk", json!({}));
    assert_eq!(commands_of(&all), ["example.git.state", "example.git.push"]);
    let first = tools(&core, "desk", json!({ "limit": 1 }));
    assert_eq!(commands_of(&first), ["example.git.state"]);
    // Ranked (ADR 0495): both say git, only the state says what changed.
    let found = tools(&core, "desk", json!({ "query": "GIT Changed" }));
    assert_eq!(
        commands_of(&found),
        ["example.git.state", "example.git.push"]
    );
}

#[test]
fn an_agent_sees_what_its_allowlist_could_let_it_run_and_what_it_holds() {
    let home = home("agent-cmd-agent");
    let core = core_with(&home, "");
    git_app(&core, &home);
    let shown = tools(&core, MIRA, json!({}));
    assert_eq!(
        commands_of(&shown),
        ["example.git.state", "example.git.push"]
    );
    // The person installed the app, so an agent runs its commands without a grant (ADR 0268).
    assert!(shown.iter().all(|t| t["granted"] == true), "{shown:?}");
    assert!(query(&core, MIRA).is_empty());

    let capped = "agents:\n  mira:\n    allow:\n      - { permission: cmd:invoke, ids: [\"example.git.state\"] }\n";
    fs::write(home.join("init.yaml"), capped).unwrap();
    let shown = tools(&core, MIRA, json!({}));
    assert_eq!(commands_of(&shown), ["example.git.state"]);
    // Another agent, with no allowlist of its own, still sees both.
    assert_eq!(tools(&core, "agent:theo", json!({})).len(), 2);
}

#[test]
fn a_tool_goes_when_its_provider_unregisters_it() {
    let home = home("agent-cmd-gone");
    let core = core_with(&home, "");
    git_app(&core, &home);
    call(
        &core,
        GIT,
        "cmd.unregister",
        json!({ "id": "example.git.push" }),
    )
    .unwrap();
    let shown = tools(&core, MIRA, json!({}));
    assert_eq!(commands_of(&shown), ["example.git.state"]);
}

/// What `caller`'s cmd.invoke of `id` answers.
fn invoke(core: &Core, caller: &str, id: &str) -> Result<Value, desk_bridge::BridgeError> {
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    call(
        core,
        caller,
        "cmd.invoke",
        json!({ "id": id, "scope": scope }),
    )
}

#[test]
fn an_agent_is_asked_for_a_command_its_app_did_not_offer_to_agents() {
    let home = home("agent-cmd-not-offered");
    // The prompter refuses: had the call passed without a question, it would not have been asked.
    let file = home.join("init.yaml");
    fs::write(&file, "").unwrap();
    let core = Core::new(roots(&home))
        .with_prompter(desk_core::RefuseAll)
        .with_init_file(file);
    git_app(&core, &home);
    assert!(invoke(&core, MIRA, "example.git.state").is_ok());
    let refused = invoke(&core, MIRA, "example.git.open").unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);

    // Asked and allowed, it runs.
    let yes = support::home("agent-cmd-not-offered-yes");
    let file = yes.join("init.yaml");
    fs::write(&file, "").unwrap();
    let core = Core::new(roots(&yes))
        .with_prompter(SayYes)
        .with_init_file(file);
    git_app(&core, &yes);
    assert!(invoke(&core, MIRA, "example.git.open").is_ok());
}

#[test]
fn an_agent_never_runs_a_command_of_the_app_that_asks_the_person() {
    let home = home("agent-cmd-asker");
    let file = home.join("init.yaml");
    fs::write(&file, "").unwrap();
    let core = Core::new(roots(&home))
        .with_prompter(SayYes)
        .with_init_file(file);
    let dir = home.join("apps/asker");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>asker</p>").unwrap();
    let manifest = json!({ "id": "example.asker", "version": "0.1.0", "kind": "ui",
        "entry": "ui/index.html", "permissions": [{ "permission": "perm:manage" }],
        "contributes": { "commands": [
            { "id": "example.asker.approve", "title": "Approve", "description": "Approve a run.",
              "agent": true } ] } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, false);
    let registered = json!({ "id": "example.asker.approve", "title": "Approve" });
    call(&core, "example.asker", "cmd.register", registered).unwrap();
    // Not even a grant of its own lets an agent run it, and the person is not asked.
    grant(&core, MIRA, every_command());
    let refused = invoke(&core, MIRA, "example.asker.approve").unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied);
    assert!(
        refused.message.contains("answers the person"),
        "{}",
        refused.message
    );
    // Another caller with the grant still runs it.
    grant(&core, "example.board", every_command());
    assert!(invoke(&core, "example.board", "example.asker.approve").is_ok());
}

/// What `caller`'s cmd.invoke of `id`, made for `made_for`, answers.
fn invoke_for(
    core: &Core,
    caller: &str,
    made_for: &str,
    id: &str,
) -> Result<Value, desk_bridge::BridgeError> {
    let scope = json!({ "permission": "cmd:invoke", "ids": [id] });
    let params = json!({ "id": id, "scope": scope, "onBehalfOf": made_for });
    call(core, caller, "cmd.invoke", params)
}

#[test]
fn a_call_made_for_another_caller_is_checked_as_that_caller_too() {
    let home = home("agent-cmd-for");
    let capped = "agents:\n  mira:\n    allow:\n      - { permission: cmd:invoke, ids: [\"example.git.state\"] }\n";
    let core = core_with(&home, capped);
    git_app(&core, &home);
    let board = "example.board";
    grant(&core, board, every_command());
    // The board may run both itself; made for mira, only what mira may run.
    assert!(invoke(&core, board, "example.git.open").is_ok());
    assert!(invoke_for(&core, board, MIRA, "example.git.state").is_ok());
    let capped = invoke_for(&core, board, MIRA, "example.git.open").unwrap_err();
    assert_eq!(capped.code, ErrorCode::PermissionDenied);
    // Made for a caller with no grant, it runs for nobody.
    let nobody = invoke_for(&core, board, "example.nobody", "example.git.open").unwrap_err();
    assert_eq!(nobody.code, ErrorCode::PermissionDenied);
    // Naming itself changes nothing.
    assert!(invoke_for(&core, board, board, "example.git.open").is_ok());
}

#[test]
fn an_irreversible_call_made_for_an_agent_waits_for_the_person() {
    let home = home("agent-cmd-for-held");
    let core = core_with(&home, "");
    grant(&core, "desk", manage());
    let deliveries = core.events().subscribe_addressed();
    git_app(&core, &home);
    let board = "example.board";
    grant(&core, board, every_command());
    // The board's own call is never held; made for mira, it waits for the person's approval.
    assert!(invoke(&core, board, "example.git.push").is_ok());
    let (approval, ran) = held(&core, &deliveries, "deny", || {
        invoke_for(&core, board, MIRA, "example.git.push")
    });
    assert_eq!(approval.data()["caller"], MIRA);
    assert_eq!(ran.unwrap_err().code, ErrorCode::PermissionDenied);
    let ran = approved_once(&core, &deliveries, || {
        invoke_for(&core, board, MIRA, "example.git.push")
    });
    assert!(ran.is_ok(), "{ran:?}");
}
