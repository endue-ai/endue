//! Programs the core starts for someone run confined to what that one was granted (ADR 0590): a
//! Terminal `run` an agent asked for to the agent's grants, a local agent's work run to its folder
//! and what its program needs, a native app to what its manifest declared and was granted. What the
//! person runs in a terminal themselves is not confined. The decisions and the policies are the same
//! on every system; macOS applies them (`confine_runs_macos.rs`).

mod support;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use desk_bridge::{LocalAgentAccess, LocalAgentId, ProcSpawnParams};
use desk_confine::{Decision, Policy, Refusal};
use desk_core::{Core, LocalAgents, LocalAgentsOptions, native};
use serde_json::{Value, json};
use support::*;

const ERIS: &str = "agent:eris";
const TERMINAL: &str = "endue.terminal";
const RUN: &str = "endue.terminal.run";
const NATIVE: &str = "example.native-confined";
const CLAUDE: &str = "desk.agents.claude";
const CODEX: &str = "desk.agents.codex";

/// A desk with the built-in Terminal's `endue.terminal.run`, irreversible, registered.
fn terminal_desk(home: &Path) -> Arc<Core> {
    let dir = home.join("terminal");
    std::fs::create_dir_all(dir.join("ui")).unwrap();
    std::fs::write(dir.join("ui/index.html"), "<p>Terminal</p>").unwrap();
    let manifest = json!({
        "id": TERMINAL, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "permissions": [{ "permission": "proc:spawn", "commands": ["*"], "pty": true }],
        "contributes": { "commands": [{ "id": RUN, "title": "Run",
            "description": "Run a program.", "agent": true, "irreversible": true }] }
    });
    std::fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let core = Arc::new(Core::new(roots(home)).with_prompter(NeverAsk));
    core.route_tools();
    core.install_app(&dir, true);
    let register = json!({ "id": RUN, "title": "Run" });
    call(&core, TERMINAL, "cmd.register", register).unwrap();
    grant(&core, "desk", manage());
    core
}

/// The Terminal's spawn of `command` in a PTY, for `invocation` when given.
fn spawn_params(command: &str, invocation: Option<&Value>) -> ProcSpawnParams {
    let mut params = json!({ "command": command, "args": [], "cwd": "~/Documents",
        "pty": { "cols": 80, "rows": 24 },
        "scope": { "permission": "proc:spawn", "commands": [command], "pty": true } });
    if let Some(id) = invocation {
        params["invocationId"] = id.clone();
    }
    serde_json::from_value(params).unwrap()
}

/// Eris's `endue.terminal.run` of `command`, approved once: its invocation id.
fn agent_run(core: &Core, command: &str) -> Value {
    let deliveries = core.events().subscribe_addressed();
    let invoke = json!({ "id": RUN, "args": { "command": command, "args": [], "cwd": "~/Documents" },
        "scope": { "permission": "cmd:invoke", "ids": [RUN] } });
    let pending = approved_once(core, &deliveries, || call(core, ERIS, "cmd.invoke", invoke));
    pending.unwrap()["invocationId"].clone()
}

#[test]
fn a_terminal_run_an_agent_asked_for_is_confined_to_the_agents_grants() {
    let home = home("confine-terminal-agent");
    let core = terminal_desk(&home);
    grant(&core, ERIS, notes_read());
    grant(
        &core,
        ERIS,
        json!({ "permission": "net:fetch", "hosts": ["example.com"] }),
    );
    let invocation = agent_run(&core, "/bin/cat");
    let params = spawn_params("/bin/cat", Some(&invocation));
    assert_eq!(
        core.spawn_confined(TERMINAL, &params),
        Decision::Confined(ERIS.to_owned())
    );
    // Only the invocation's provider spawns for the agent.
    assert_eq!(core.spawn_confined("example.other", &params), Decision::Own);
    let policy = core.confinement(ERIS);
    assert_eq!(policy.read, [format!("{}/Documents/**", home.display())]);
    let hosts = policy.hosts.unwrap();
    assert!(hosts("example.com", 443));
    assert!(!hosts("example.org", 443));
    // An agent's or an MCP server's own spawn is theirs to be confined to, too.
    let own = spawn_params("/bin/cat", None);
    assert_eq!(
        core.spawn_confined(ERIS, &own),
        Decision::Confined(ERIS.to_owned())
    );
    assert_eq!(
        core.spawn_confined("mcp:files", &own),
        Decision::Confined("mcp:files".to_owned())
    );
}

#[test]
fn what_the_person_runs_in_a_terminal_is_not_confined() {
    let home = home("confine-terminal-person");
    let core = terminal_desk(&home);
    // The shell the person opens in the Terminal.
    assert_eq!(
        core.spawn_confined(TERMINAL, &spawn_params("/bin/zsh", None)),
        Decision::Own
    );
    // An app's own program, as before.
    assert_eq!(
        core.spawn_confined("example.git", &spawn_params("git", None)),
        Decision::Own
    );
    // An invocation id that names no pending invocation is no agent's.
    let unknown = json!("i-999");
    assert_eq!(
        core.spawn_confined(TERMINAL, &spawn_params("/bin/cat", Some(&unknown))),
        Decision::Own
    );
}

#[test]
fn an_agent_let_run_a_program_unconfined_runs_it_unconfined() {
    let home = home("confine-terminal-unconfined");
    let core = terminal_desk(&home);
    grant(
        &core,
        ERIS,
        json!({ "permission": "proc:spawn", "commands": ["/bin/cat"], "unconfined": true }),
    );
    let cat = agent_run(&core, "/bin/cat");
    assert_eq!(
        core.spawn_confined(TERMINAL, &spawn_params("/bin/cat", Some(&cat))),
        Decision::Unconfined(ERIS.to_owned())
    );
    let ls = agent_run(&core, "/bin/ls");
    assert_eq!(
        core.spawn_confined(TERMINAL, &spawn_params("/bin/ls", Some(&ls))),
        Decision::Confined(ERIS.to_owned())
    );
}

fn local_desk(home: &Path) -> Arc<Core> {
    let options = LocalAgentsOptions {
        home: home.to_path_buf(),
        claude_home: home.join(".claude"),
        codex_home: home.join(".codex"),
        app_data: None,
        data: Some(home.join("data").join("agents")),
        path: Some("/usr/bin:/bin:/usr/sbin:/sbin".to_owned()),
        extra_path: vec![home.join("bin")],
        app_path: Vec::new(),
    };
    let core = Core::new(roots(home)).with_local_agents(LocalAgents::new(options));
    let core = Arc::new(core);
    core.route_tools();
    core
}

fn shown(path: PathBuf) -> String {
    path.display().to_string()
}

#[test]
fn a_local_agents_run_gets_its_folder_and_what_its_program_needs() {
    let home = home("confine-local-policy");
    let core = local_desk(&home);
    let work = home.join("Documents");
    let folder = shown(work.clone());
    let claude = home.join("bin/claude");
    let read_only = LocalAgentAccess::ReadOnly;
    let policy = core.local_run_policy(LocalAgentId::Claude, &claude, &work, read_only);
    assert!(policy.read.contains(&folder), "{policy:?}");
    assert!(!policy.write.iter().any(|p| p.starts_with(&folder)));
    assert!(policy.write.contains(&shown(home.join(".claude"))));
    // Its state names the servers it starts: read, never written, nor made beside it.
    let state = shown(home.join(".claude.json"));
    assert!(policy.read.contains(&state));
    assert!(!policy.write.iter().any(|p| p.contains(".claude.json")));
    // `/bin` on its PATH opens itself, not the disk it is on.
    assert!(policy.read.contains(&"/bin".to_owned()));
    let wide = |pattern: &&String| home.starts_with(pattern.trim_end_matches("/**"));
    assert_eq!(policy.read.iter().find(wide), None);
    assert!(
        policy.keychain,
        "Claude Code keeps its sign-in in the Keychain"
    );
    let hosts = policy.hosts.clone().unwrap();
    assert!(hosts("api.anthropic.com", 443));
    assert!(!hosts("api.openai.com", 443));
    assert!(!hosts("example.com", 443));
    let agent = LocalAgentAccess::Agent;
    let writes = core.local_run_policy(LocalAgentId::Claude, &claude, &work, agent);
    assert!(writes.write.contains(&folder));

    let codex = home.join("bin/codex");
    let policy = core.local_run_policy(LocalAgentId::Codex, &codex, &work, read_only);
    assert!(policy.read.contains(&folder));
    assert!(policy.write.contains(&shown(home.join(".codex"))));
    assert!(!policy.write.contains(&shown(home.join(".claude"))));
    assert!(!policy.keychain);
    let hosts = policy.hosts.unwrap();
    assert!(hosts("chatgpt.com", 443) && hosts("api.openai.com", 443));
    assert!(!hosts("api.anthropic.com", 443));
    // A host the program's holder was granted counts too, at once.
    let npm = json!({ "permission": "net:fetch", "hosts": ["registry.npmjs.org"] });
    grant(&core, CODEX, npm);
    assert!(hosts("registry.npmjs.org", 443));
}

#[test]
fn a_local_agents_program_never_changes_what_its_next_run_acts_on() {
    // Its settings folder is written, but not the settings, hooks and extensions its next run, maybe
    // outside the confinement, would run: whether the person or an agent started this one.
    let home = home("confine-local-kept");
    let core = local_desk(&home);
    let work = home.join("Documents");
    let agent = LocalAgentAccess::Agent;
    let claude =
        core.local_run_policy(LocalAgentId::Claude, &home.join("bin/claude"), &work, agent);
    assert!(claude.write.contains(&shown(home.join(".claude"))));
    let kept = "settings.json settings.local.json .claude.json .config.json hooks session-env \
                CLAUDE.md local";
    for kept in kept.split(' ') {
        let path = home.join(".claude").join(kept);
        assert!(claude.keep.contains(&path), "{kept}");
    }
    assert!(claude.keep.contains(&home.join(".claude.json")));
    std::fs::create_dir_all(home.join(".codex")).unwrap();
    std::fs::write(home.join(".codex/work.config.toml"), "").unwrap();
    let codex = core.local_ask_policy(ERIS, LocalAgentId::Codex, &home.join("bin/codex"), agent);
    assert!(codex.write.contains(&shown(home.join(".codex"))));
    for kept in [
        "config.toml",
        "work.config.toml",
        "AGENTS.md",
        "hooks.json",
        "rules",
        "plugins",
        "packages",
    ] {
        let path = home.join(".codex").join(kept);
        assert!(codex.keep.contains(&path), "{kept}");
    }
    assert!(
        !codex
            .keep
            .iter()
            .any(|path| path.starts_with(home.join(".claude")))
    );
}

#[test]
fn local_agents_runs_are_confined_only_when_the_setting_says_so() {
    let home = home("confine-local-setting");
    let core = local_desk(&home);
    assert_eq!(core.local_run_confined(LocalAgentId::Claude), Decision::Own);
    let on = json!({ "key": "confined", "value": true });
    call(&core, "endue.local-agents", "settings.set", on).unwrap();
    assert_eq!(
        core.local_run_confined(LocalAgentId::Claude),
        Decision::Confined(CLAUDE.to_owned())
    );
    let free = json!({ "permission": "proc:spawn", "commands": ["codex"], "unconfined": true });
    grant(&core, CODEX, free);
    assert_eq!(
        core.local_run_confined(LocalAgentId::Codex),
        Decision::Unconfined(CODEX.to_owned())
    );
}

/// The program's path in a native app's folder.
#[cfg(not(windows))]
const PROGRAM: &str = "bin/app";
#[cfg(windows)]
const PROGRAM: &str = "bin/app.cmd";

/// A native app folder in `parent` whose program for this platform exits at once, declaring
/// `permissions`.
fn native_app(parent: &Path, tag: &str, permissions: Value) -> PathBuf {
    let dir = parent.join(tag);
    std::fs::create_dir_all(dir.join("bin")).unwrap();
    let manifest = json!({ "id": NATIVE, "version": "0.1.0", "kind": "native",
        "native": { "binaries": { native::platform(): PROGRAM } },
        "surfaces": [{ "id": "main", "title": "Native", "placement": "center" }],
        "permissions": permissions });
    std::fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    let program = dir.join(PROGRAM);
    std::fs::write(&program, "#!/bin/sh\nexit 0\n").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = std::fs::Permissions::from_mode(0o755);
        std::fs::set_permissions(&program, mode).unwrap();
    }
    dir
}

#[test]
fn a_native_app_gets_its_manifests_granted_folders_and_hosts() {
    let home = home("confine-native");
    let core = Arc::new(Core::new(roots(&home)));
    core.route_tools();
    let web = json!({ "permission": "net:fetch", "hosts": ["example.com"] });
    let dir = native_app(&home, "confined", json!([notes_read(), web]));
    core.install_app(&dir, true);
    let launch = core.native_launch(NATIVE).unwrap();
    assert_eq!(
        core.native_confined(&launch),
        Decision::Confined(NATIVE.to_owned())
    );
    let policy = core.native_policy(&launch);
    assert_eq!(policy.read, [format!("{}/Documents/**", home.display())]);
    assert!(policy.write.is_empty());
    assert!(
        policy.own.contains(&launch.dir),
        "its own folder: {policy:?}"
    );
    assert!(policy.graphics, "a native app draws");
    let hosts = policy.hosts.unwrap();
    assert!(hosts("example.com", 443));
    assert!(!hosts("example.org", 443));

    // One that declares it may run unconfined, and holds that grant, runs unconfined.
    let home = support::home("confine-native-free");
    let core = Arc::new(Core::new(roots(&home)));
    let free = json!({ "permission": "proc:spawn", "commands": [PROGRAM], "unconfined": true });
    let dir = native_app(&home, "free", json!([free]));
    core.install_app(&dir, true);
    let launch = core.native_launch(NATIVE).unwrap();
    assert_eq!(
        core.native_confined(&launch),
        Decision::Unconfined(NATIVE.to_owned())
    );
}

#[test]
fn a_confined_program_reaches_none_of_the_folders_the_bridge_keeps_as_the_desks_own() {
    // fs.* refuses every caller but the runtime and the CLI `~/.desk` (init.yaml, whose allowlists
    // cap the agents) and the data folder, whatever folder it holds; a program it starts confined
    // to the same grants is kept out of them too, wherever the desk keeps its data.
    let home = home("confine-private");
    let (data, desk) = (home.join("elsewhere/data"), home.join(".desk"));
    for dir in [&data, &desk] {
        std::fs::create_dir_all(dir).unwrap();
    }
    let core = Core::new(roots(&home)).with_private_dirs(vec![data.clone(), desk.clone()]);
    let core = Arc::new(core);
    grant(
        &core,
        ERIS,
        json!({ "permission": "fs:write", "paths": ["~/**"] }),
    );
    let confine = core.confine_as(ERIS, core.confinement(ERIS));
    assert!(confine.policy.write.iter().any(|p| p.ends_with("/**")));
    for dir in [&data, &desk] {
        let real = dir.canonicalize().unwrap();
        let deny = &confine.policy.deny;
        assert!(deny.contains(&real), "{} in {deny:?}", real.display());
    }
}

#[test]
fn a_confined_runs_refusals_are_on_the_perm_log_under_its_holder() {
    let home = home("confine-refusals");
    let core = Arc::new(Core::new(roots(&home)));
    core.route_tools();
    grant(&core, "desk", json!({ "permission": "log:read" }));
    let holders = [ERIS, CLAUDE, NATIVE];
    for holder in holders {
        let confine = core.confine_as(holder, Policy::default());
        (confine.on_refusal)(Refusal::Read(home.join("Calendar/today.ics")));
        // Whatever its policy says, the desk's own folder stays out of reach.
        let desk = home.join("Library/Application Support/ai.endue.desktop");
        assert!(confine.policy.deny.contains(&desk), "{:?}", confine.policy);
        assert_eq!(confine.home, home);
    }
    let tail = json!({ "channel": "perm", "count": 100, "scope": { "permission": "log:read" } });
    let entries = call(&core, "desk", "log.tail", tail).unwrap();
    let refused: Vec<(Value, Value, Value)> = entries["entries"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| &e["fields"])
        .filter(|f| f["confined"] == true && f["decision"] == "denied")
        .map(|f| {
            let caller = f["caller"].clone();
            (caller, f["permission"].clone(), f["target"].clone())
        })
        .collect();
    let read = |caller: &str| {
        (
            json!(caller),
            json!("fs:read"),
            json!("~/Calendar/today.ics"),
        )
    };
    assert_eq!(refused, holders.map(read));
}
