//! A local agent program an agent asks to work runs confined to that agent's grants (ADR 0665):
//! through `agents.ask` and through the Local agents app's `ask` and `work`, whatever the setting
//! `endue.local-agents.confined` says, to what the agent and the program's holder
//! (`desk.agents.<id>`) were both granted, plus what the program needs. The person's own runs
//! follow the setting, as before (ADR 0590). macOS applies it (the `macos` module below).

mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::{LocalAgentAccess, LocalAgentId, ProcSpawnParams};
use desk_confine::Decision;
use desk_core::{Core, LocalAgents, LocalAgentsOptions};
use serde_json::{Value, json};
use support::*;

const ERIS: &str = "agent:eris";
const CLAUDE: &str = "desk.agents.claude";
const APP: &str = "endue.local-agents";
const ASK: &str = "endue.local-agents.ask";
const WORK: &str = "endue.local-agents.work";
const DESK_ASK: &str = "desk.agents.ask";
const DESK_WORK: &str = "desk.agents.work";

fn executable(path: &Path, script: &str) {
    fs::write(path, script).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
    }
}

/// A desk whose Claude Code is a script in `~/bin`: it reads (`read:<path>`) what its prompt
/// names, exiting with 3 when refused, then answers. The confinement setting is off. The built-in
/// Local agents app is installed with its `ask` and `work`.
fn local_desk(home: &Path) -> Arc<Core> {
    let bin = home.join("bin");
    fs::create_dir_all(&bin).unwrap();
    let result = json!({ "type": "result", "subtype": "success", "result": "Done." });
    let script = format!(
        "#!/bin/sh\nfor last; do :; done\ncase \"$last\" in\n  read:*) /bin/cat \"${{last#read:}}\" > /dev/null || exit 3 ;;\nesac\necho '{result}'\n"
    );
    executable(&bin.join("claude"), &script);
    let options = LocalAgentsOptions {
        home: home.to_path_buf(),
        claude_home: home.join(".claude"),
        codex_home: home.join(".codex"),
        app_data: None,
        data: Some(home.join("data").join("agents")),
        path: None,
        extra_path: vec![bin],
        app_path: Vec::new(),
    };
    let core = Core::new(roots(home))
        .with_local_agents(LocalAgents::new(options))
        .with_prompter(NeverAsk);
    let core = Arc::new(core);
    core.route_tools();
    install_app(&core, home);
    grant(&core, "desk", json!({ "permission": "agents:manage" }));
    grant(&core, "desk", manage());
    core
}

/// The Local agents app as the desk carries it: built in, running Claude Code, answering `ask`
/// (read-only, unasked) and `work` (irreversible, approved by the person).
fn install_app(core: &Core, home: &Path) {
    let dir = home.join("local-agents");
    let commands = json!([
        home.join("bin/claude").display().to_string(),
        "claude",
        "codex"
    ]);
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>Local agents</p>").unwrap();
    let manifest = json!({
        "id": APP, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "permissions": [{ "permission": "proc:spawn", "commands": commands },
            { "permission": "agents:manage" }],
        "contributes": { "commands": [
            { "id": ASK, "title": "Ask", "description": "Ask an agent.", "agent": true,
                "readOnly": true },
            { "id": WORK, "title": "Work", "description": "Hand an agent a task.",
                "agent": true, "irreversible": true }] }
    });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, true);
    for id in [ASK, WORK] {
        call(core, APP, "cmd.register", json!({ "id": id, "title": id })).unwrap();
    }
    let spawn = json!({ "permission": "proc:spawn", "commands": commands });
    grant(core, APP, spawn);
}

fn shown(path: PathBuf) -> String {
    path.display().to_string()
}

#[test]
fn an_agents_ask_is_confined_with_the_setting_off_and_the_persons_follows_it() {
    let home = home("local-confined-decision");
    let core = local_desk(&home);
    let claude = LocalAgentId::Claude;
    assert_eq!(
        core.local_ask_confined(ERIS, claude),
        Decision::Confined(ERIS.to_owned())
    );
    assert_eq!(
        core.local_ask_confined("mcp:files", claude),
        Decision::Confined("mcp:files".to_owned())
    );
    assert_eq!(core.local_ask_confined("desk", claude), Decision::Own);
    let on = json!({ "key": "confined", "value": true });
    call(&core, APP, "settings.set", on).unwrap();
    assert_eq!(
        core.local_ask_confined("desk", claude),
        Decision::Confined(CLAUDE.to_owned())
    );
    // Letting the program's holder run it unconfined lets the person's runs go, not an agent's.
    let free = json!({ "permission": "proc:spawn", "commands": ["claude"], "unconfined": true });
    grant(&core, CLAUDE, free.clone());
    assert_eq!(
        core.local_ask_confined("desk", claude),
        Decision::Unconfined(CLAUDE.to_owned())
    );
    assert_eq!(
        core.local_ask_confined(ERIS, claude),
        Decision::Confined(ERIS.to_owned())
    );
}

#[test]
fn an_agents_run_reaches_what_it_and_the_programs_holder_were_both_granted() {
    let home = home("local-confined-policy");
    let core = local_desk(&home);
    let program = home.join("bin/claude");
    let read_only = LocalAgentAccess::ReadOnly;
    let policy = core.local_ask_policy(ERIS, LocalAgentId::Claude, &program, read_only);
    let (documents, calendar) = (
        format!("{}/Documents/**", home.display()),
        format!("{}/Calendar/**", home.display()),
    );
    assert!(!policy.read.contains(&documents), "nothing granted yet");
    assert!(
        policy.write.contains(&shown(home.join(".claude"))),
        "its own folder"
    );
    assert!(policy.keychain);

    grant(&core, ERIS, notes_read());
    grant(&core, ERIS, calendar_read());
    grant(
        &core,
        CLAUDE,
        json!({ "permission": "fs:read", "paths": ["~/Documents/notes/**"] }),
    );
    grant(
        &core,
        CLAUDE,
        json!({ "permission": "fs:write", "paths": ["~/Documents/**"] }),
    );
    grant(
        &core,
        ERIS,
        json!({ "permission": "fs:write", "paths": ["~/Documents/out/**"] }),
    );
    let policy = core.local_ask_policy(ERIS, LocalAgentId::Claude, &program, read_only);
    let notes = format!("{}/Documents/notes/**", home.display());
    let out = format!("{}/Documents/out/**", home.display());
    assert!(policy.read.contains(&notes), "{:?}", policy.read);
    assert!(policy.read.contains(&out), "{:?}", policy.read);
    assert!(!policy.read.contains(&documents) && !policy.read.contains(&calendar));
    assert!(
        !policy.write.contains(&out),
        "a read-only ask writes nothing granted"
    );
    let agent = LocalAgentAccess::Agent;
    let writes = core.local_ask_policy(ERIS, LocalAgentId::Claude, &program, agent);
    assert!(writes.write.contains(&out) && !writes.write.contains(&documents));

    let hosts = policy.hosts.unwrap();
    assert!(hosts("api.anthropic.com", 443), "the program's own host");
    grant(
        &core,
        ERIS,
        json!({ "permission": "net:fetch", "hosts": ["example.com"] }),
    );
    assert!(!hosts("example.com", 443), "only the agent holds it");
    grant(
        &core,
        CLAUDE,
        json!({ "permission": "net:fetch", "hosts": ["example.com"] }),
    );
    assert!(hosts("example.com", 443), "both hold it, at once");
}

/// A pending invocation of `command` by Eris, approved once when it is `work`: its id.
fn invoke(core: &Core, command: &str) -> Value {
    let deliveries = core.events().subscribe_addressed();
    let invoke = json!({ "id": command, "args": {},
        "scope": { "permission": "cmd:invoke", "ids": [command] } });
    let pending = if command == WORK || command == DESK_WORK {
        approved_once(core, &deliveries, || call(core, ERIS, "cmd.invoke", invoke))
    } else {
        call(core, ERIS, "cmd.invoke", invoke)
    };
    pending.unwrap()["invocationId"].clone()
}

/// The app's spawn of its Claude Code (the script, by its path: the desk's own PATH comes first)
/// reading `path`, for `invocation` when given.
fn app_spawn(home: &Path, path: &Path, invocation: Option<&Value>) -> ProcSpawnParams {
    let claude = home.join("bin/claude").display().to_string();
    let mut params = json!({ "command": claude, "cwd": "~/Documents",
        "args": ["-p", format!("read:{}", path.display())],
        "scope": { "permission": "proc:spawn", "commands": [claude] } });
    if let Some(id) = invocation {
        params["invocationId"] = id.clone();
    }
    serde_json::from_value(params).unwrap()
}

#[test]
fn the_apps_ask_and_work_for_an_agent_run_confined_to_the_agent() {
    let home = home("local-confined-app");
    let core = local_desk(&home);
    let note = home.join("Documents/hello.md");
    for command in [ASK, WORK] {
        let invocation = invoke(&core, command);
        let params = app_spawn(&home, &note, Some(&invocation));
        assert_eq!(
            core.spawn_confined(APP, &params),
            Decision::Confined(ERIS.to_owned()),
            "{command}"
        );
        // Where nothing confines, the spawn waits for the person's "run it unconfined" instead
        // (ADR 0691, `confine_unavailable.rs`).
        if desk_confine::availability() == desk_confine::Availability::None {
            continue;
        }
        // The app spawns on its own grant: naming the invocation only narrows what runs.
        let spawned = call(
            &core,
            APP,
            "proc.spawn",
            serde_json::to_value(&params).unwrap(),
        );
        assert!(spawned.is_ok(), "{command}: {spawned:?}");
    }
    // What the app runs for the person is its own, as before.
    let own = app_spawn(&home, &note, None);
    assert_eq!(core.spawn_confined(APP, &own), Decision::Own);
    // An invocation that is not pending names nobody.
    let stale = app_spawn(&home, &note, Some(&json!("i-999")));
    let refused = call(
        &core,
        APP,
        "proc.spawn",
        serde_json::to_value(&stale).unwrap(),
    );
    assert!(refused.is_err());
}

/// The desk's own commands that hand a program work, as the runtime registers them for agents.
fn desk_commands(core: &Core) {
    for id in [DESK_ASK, DESK_WORK] {
        let mut registered = json!({ "id": id, "title": id, "agent": true,
            "description": "Hand Claude Code or Codex a piece of work." });
        if id == DESK_WORK {
            registered["irreversible"] = json!(true);
            registered["risk"] = json!("runs");
        } else {
            registered["readOnly"] = json!(true);
        }
        call(core, "desk", "cmd.register", registered).unwrap();
    }
}

/// The desk's `agents.ask` of the script in `~/Documents` with `access`, for `invocation`.
fn desk_ask(core: &Core, access: &str, invocation: Option<&Value>) -> Result<Value, String> {
    let mut ask = json!({ "agent": "claude", "prompt": "Finish grouping the notices",
        "cwd": "~/Documents", "access": access,
        "scope": { "permission": "agents:manage" } });
    if let Some(id) = invocation {
        ask["invocationId"] = id.clone();
    }
    call(core, "desk", "agents.ask", ask).map_err(|e| format!("{:?}: {}", e.code, e.message))
}

#[test]
fn the_desks_ask_for_an_agents_invocation_is_that_agents_run() {
    let home = home("local-confined-desk");
    let core = local_desk(&home);
    desk_commands(&core);
    let commands = json!({ "permission": "cmd:invoke", "ids": [DESK_ASK, DESK_WORK] });
    grant(&core, ERIS, commands);
    // Where nothing confines, her run waits for the person to let her run the program unconfined
    // (ADR 0691): they did, so it runs on every system, under her name.
    let free = json!({ "permission": "proc:spawn", "commands": ["claude"], "unconfined": true });
    grant(&core, ERIS, free);
    // The person's own run through the desk is as before: theirs, with the access asked.
    let own = desk_ask(&core, "agent", None).unwrap();
    assert_eq!(own["run"]["caller"], "desk");
    assert_eq!(own["run"]["access"], "agent");
    // Eris's approved desk.agents.work, and her desk.agents.ask: her runs, as her own asks are.
    let work = invoke(&core, DESK_WORK);
    let asked = invoke(&core, DESK_ASK);
    for (invocation, access) in [(&work, "agent"), (&asked, "read-only")] {
        let run = desk_ask(&core, access, Some(invocation)).unwrap();
        assert_eq!(run["run"]["caller"], ERIS, "{access}");
        assert_eq!(run["run"]["access"], access);
    }
    // Only desk.agents.work hands a program work that may change files.
    let refused = desk_ask(&core, "agent", Some(&asked)).unwrap_err();
    assert!(refused.starts_with("PermissionDenied"), "{refused}");
    // An invocation that is not pending, or another provider's, names nobody.
    let stale = desk_ask(&core, "read-only", Some(&json!("i-999"))).unwrap_err();
    assert!(stale.starts_with("InvalidParams"), "{stale}");
    let apps = invoke(&core, ASK);
    let other = desk_ask(&core, "read-only", Some(&apps)).unwrap_err();
    assert!(other.starts_with("InvalidParams"), "{other}");
}

/// Wait until `what` holds.
#[cfg(target_os = "macos")]
fn until(why: &str, mut what: impl FnMut() -> bool) {
    use std::time::{Duration, Instant};
    let start = Instant::now();
    while !what() {
        assert!(start.elapsed() < Duration::from_secs(20), "{why}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// Eris's read-only `agents.ask` of the script, in `~/Documents`, reading `path`: how it ended.
#[cfg(target_os = "macos")]
fn agent_ask(core: &Core, path: &Path) -> Value {
    let manage = json!({ "permission": "agents:manage" });
    let ask = json!({ "agent": "claude", "prompt": format!("read:{}", path.display()),
        "cwd": "~/Documents", "scope": manage });
    let started = call(core, ERIS, "agents.ask", ask).unwrap();
    let id = started["run"]["runId"].clone();
    let mut state = Value::Null;
    until("the run never ended", || {
        let listed = call(core, "desk", "agents.runs", json!({ "scope": manage })).unwrap();
        let runs = listed["runs"].as_array().unwrap();
        let run = runs.iter().find(|r| r["runId"] == id);
        state = run.map(|r| r["state"].clone()).unwrap_or_default();
        state != "running"
    });
    state
}

#[cfg(target_os = "macos")]
#[test]
fn on_macos_an_agents_run_cannot_read_a_folder_outside_the_grants() {
    let home = home("local-confined-macos");
    let core = local_desk(&home);
    grant(&core, ERIS, json!({ "permission": "agents:manage" }));
    grant(&core, ERIS, notes_read());
    let (note, calendar) = (
        home.join("Documents/hello.md"),
        home.join("Calendar/today.ics"),
    );
    // The setting is off; the program's holder holds nothing yet, so neither is read.
    assert_eq!(agent_ask(&core, &note), "failed");
    grant(&core, CLAUDE, notes_read());
    assert_eq!(agent_ask(&core, &note), "done");
    assert_eq!(agent_ask(&core, &calendar), "failed");
    // A folder only the program's holder was granted stays out of the agent's reach.
    grant(&core, CLAUDE, calendar_read());
    assert_eq!(agent_ask(&core, &calendar), "failed");
}

#[cfg(target_os = "macos")]
#[test]
fn on_macos_the_apps_run_for_an_agent_cannot_read_a_folder_outside_the_grants() {
    let home = home("local-confined-app-macos");
    let core = local_desk(&home);
    grant(&core, ERIS, notes_read());
    grant(&core, CLAUDE, notes_read());
    let run = |path: &Path| {
        let deliveries = core.events().subscribe_addressed();
        let invocation = invoke(&core, ASK);
        let params = serde_json::to_value(app_spawn(&home, path, Some(&invocation))).unwrap();
        let started = call(&core, APP, "proc.spawn", params).unwrap();
        loop {
            let exit = wait_for(&deliveries, "proc.exit");
            if exit.data()["procId"] == started["procId"] {
                return exit.data()["code"].clone();
            }
        }
    };
    assert_eq!(run(&home.join("Documents/hello.md")), json!(0));
    assert_eq!(run(&home.join("Calendar/today.ics")), json!(3));
}
