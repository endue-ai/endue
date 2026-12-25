//! How often an agent's irreversible call waits (ADR 0464): Eris's approval level decides by each
//! command's `risk` (a `local` one runs at `important`, the default; `never` lets everything run;
//! other agents wait as at `every`), and an `always` answer keeps a grant marked `approves` that
//! lets the calls it names run without a card until the person revokes it. A Terminal run's always
//! answer names its one program. At `important` a yes covers the same command for the rest of the
//! person's request (ADR 0974). Social's posts, replies and deletions wait wherever a send waits
//! (#2003).

mod common;
mod support;

use std::fs;
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;

use desk_brain_endue::HttpBrain;
use desk_bridge::{BridgeError, ErrorCode};
use desk_core::{BrainOptions, Core, Delivery};
use serde_json::{Value, json};
use support::*;

const ERIS: &str = "agent:eris";
const MIRA: &str = "agent:mira";
const GIT: &str = "example.git";
const TERMINAL: &str = "endue.terminal";

/// A core with an empty init.yaml (no allowlist), `desk` holding perm:manage and a router listening.
fn core_with(home: &Path) -> (Core, Receiver<Delivery>) {
    let file = home.join("init.yaml");
    fs::write(&file, "").unwrap();
    let core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_init_file(file);
    grant(&core, "desk", manage());
    let deliveries = core.events().subscribe_addressed();
    (core, deliveries)
}

/// `example.git` offers agents a local commit, a push that sends and a reset that names no risk.
fn git_app(core: &Core, home: &Path) {
    let dir = home.join("apps/git");
    fs::create_dir_all(dir.join("ui")).unwrap();
    fs::write(dir.join("ui/index.html"), "<p>git</p>").unwrap();
    let command = |id: &str, risk: Option<&str>| {
        let mut command = json!({ "id": format!("{GIT}.{id}"), "title": id, "agent": true,
            "description": format!("{id} the repository."), "irreversible": true });
        if let Some(risk) = risk {
            command["risk"] = json!(risk);
        }
        command
    };
    let manifest = json!({ "id": GIT, "version": "0.1.0", "kind": "ui", "entry": "ui/index.html",
        "contributes": { "commands": [
            command("commit", Some("local")), command("push", Some("send")), command("reset", None)
        ] } });
    fs::write(dir.join("app.json"), manifest.to_string()).unwrap();
    core.install_app(&dir, true);
    for id in ["commit", "push", "reset"] {
        let id = format!("{GIT}.{id}");
        call(core, GIT, "cmd.register", json!({ "id": id, "title": id })).unwrap();
    }
}

fn invoke(core: &Core, caller: &str, id: &str, args: Value) -> Result<Value, BridgeError> {
    let params =
        json!({ "id": id, "args": args, "scope": { "permission": "cmd:invoke", "ids": [id] } });
    call(core, caller, "cmd.invoke", params)
}

fn git(core: &Core, caller: &str, what: &str) -> Result<Value, BridgeError> {
    invoke(core, caller, &format!("{GIT}.{what}"), json!({}))
}

fn level(core: &Core, level: &str) {
    let params = json!({ "key": "eris.approvals", "value": level });
    call(core, "desk", "settings.set", params).unwrap();
}

/// `act` ran without a card.
fn unasked(deliveries: &Receiver<Delivery>, act: Result<Value, BridgeError>) {
    assert!(act.unwrap()["invocationId"].is_string());
    assert!(named(deliveries, "perm.approval").is_empty());
}

#[test]
fn erises_level_decides_which_irreversible_commands_wait() {
    let home = home("approval-levels");
    let (core, deliveries) = core_with(&home);
    git_app(&core, &home);
    let scope = json!({ "permission": "cmd:invoke", "ids": ["example.git.*"] });
    grant(&core, "desk", scope.clone());
    let list = call(&core, "desk", "cmd.list", json!({ "scope": scope })).unwrap();
    let risks: Vec<&Value> = list["commands"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| &c["risk"])
        .collect();
    assert_eq!(risks, [&json!("local"), &json!("send"), &Value::Null]);

    // important, the default: a local commit runs; what sends or names no risk waits.
    unasked(&deliveries, git(&core, ERIS, "commit"));
    for what in ["push", "reset"] {
        let (approval, refused) = held(&core, &deliveries, "deny", || git(&core, ERIS, what));
        assert_eq!(refused.unwrap_err().code, ErrorCode::PermissionDenied);
        assert_eq!(approval.data()["target"], format!("{GIT}.{what}"));
    }

    // every: the commit waits too.
    level(&core, "every");
    let (approval, _) = held(&core, &deliveries, "once", || git(&core, ERIS, "commit"));
    assert_eq!(approval.data()["target"], "example.git.commit");

    // never: nothing of Eris's waits, but the level is Eris's alone.
    level(&core, "never");
    unasked(&deliveries, git(&core, ERIS, "push"));
    let (approval, _) = held(&core, &deliveries, "once", || git(&core, MIRA, "commit"));
    assert_eq!(approval.data()["caller"], MIRA);
}

/// Say to Eris's brain, which does what it is told, to run these of example.git in one request, and
/// say yes to each card; what the cards were for.
fn request(core: &Core, deliveries: &Receiver<Delivery>, what: &[&str]) -> Vec<Value> {
    let lines = what
        .iter()
        .map(|what| format!("tool example_git_{what} as eris: {{}}"));
    let say = json!({ "text": lines.collect::<Vec<_>>().join("\n"),
        "scope": { "permission": "brain:converse" } });
    let turn = call(core, "desk", "brain.say", say).unwrap()["turnId"].clone();
    let mut cards = Vec::new();
    loop {
        let wait = std::time::Duration::from_secs(10);
        let seen = deliveries.recv_timeout(wait).expect("the turn goes on");
        let seen = serde_json::to_value(seen.event).unwrap();
        let data = &seen["data"];
        if seen["event"] == "perm.approval" {
            let yes =
                json!({ "approvalId": data["approvalId"], "answer": "once", "scope": manage() });
            call(core, "desk", "perm.approve", yes).unwrap();
            cards.push(data["target"].clone());
        } else if seen["event"] == "cmd.invoked" {
            let done = json!({ "invocationId": data["invocationId"], "result": {} });
            call(core, GIT, "cmd.answer", done).unwrap();
        } else if data["turnId"] == turn && data["kind"] == "completed" {
            return cards;
        }
    }
}

#[test]
fn a_yes_covers_the_same_command_for_the_rest_of_the_request_at_important() {
    let home = home("approval-again");
    let echo = common::Echo::start();
    let (core, _) = core_with(&home);
    let brain = Arc::new(HttpBrain::new(echo.url()).unwrap());
    let core = Arc::new(core.with_brain(brain, BrainOptions::default()));
    core.route_tools();
    let deliveries = core.events().subscribe_addressed();
    git_app(&core, &home);
    grant(&core, "desk", json!({ "permission": "brain:converse" }));
    let all = ["push", "commit", "push", "reset", "push"];
    let asked = request(&core, &deliveries, &all);
    assert_eq!(asked, ["example.git.push", "example.git.reset"]);
    // Another request asks again, and so does each one at her stricter level.
    assert_eq!(request(&core, &deliveries, &["push"]).len(), 1);
    level(&core, "every");
    assert_eq!(request(&core, &deliveries, &["push", "push"]).len(), 2);
}

#[test]
fn an_always_answer_keeps_a_grant_that_lets_the_same_command_through() {
    let home = home("approval-always");
    let (core, deliveries) = core_with(&home);
    git_app(&core, &home);

    let (approval, pushed) = held(&core, &deliveries, "always", || git(&core, MIRA, "push"));
    assert!(pushed.unwrap()["invocationId"].is_string());
    assert_eq!(
        approval.data()["always"],
        json!({ "permission": "cmd:invoke", "ids": ["example.git.push"] })
    );
    let listed = call(&core, "desk", "perm.list", json!({ "scope": manage() })).unwrap();
    let kept = listed["grants"]
        .as_array()
        .unwrap()
        .iter()
        .find(|g| g["caller"] == MIRA)
        .unwrap();
    assert_eq!(kept["grant"]["duration"], "always");
    assert_eq!(kept["grant"]["approves"], true);

    // The same command no longer waits; another one does.
    unasked(&deliveries, git(&core, MIRA, "push"));
    let (approval, _) = held(&core, &deliveries, "deny", || git(&core, MIRA, "reset"));
    assert_eq!(approval.data()["target"], "example.git.reset");

    // Revoked, it waits again.
    let grant_id = kept["grant"]["grantId"].clone();
    let params = json!({ "grantId": grant_id, "scope": manage() });
    call(&core, "desk", "perm.revoke", params).unwrap();
    let (approval, _) = held(&core, &deliveries, "once", || git(&core, MIRA, "push"));
    assert_eq!(approval.data()["target"], "example.git.push");
}

/// The built-in Terminal, whose `endue.terminal.run` the manifest marks irreversible with risk runs.
fn terminal(core: &Core) {
    let app = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/terminal");
    assert!(core.install_app(&app, true).built_in);
    grant(core, "desk", app_manage());
    set_enabled(core, TERMINAL, true);
    let id = "endue.terminal.run";
    call(
        core,
        TERMINAL,
        "cmd.register",
        json!({ "id": id, "title": "Run" }),
    )
    .unwrap();
}

fn run(core: &Core, program: &str, args: &[&str]) -> Result<Value, BridgeError> {
    let args = json!({ "command": program, "args": args, "cwd": "~" });
    invoke(core, ERIS, "endue.terminal.run", args)
}

#[test]
fn a_terminal_runs_always_answer_names_its_one_program() {
    let home = home("approval-terminal");
    let (core, deliveries) = core_with(&home);
    terminal(&core);
    let scope = json!({ "permission": "cmd:invoke", "ids": ["endue.terminal.run"] });
    grant(&core, "desk", scope.clone());
    let list = call(&core, "desk", "cmd.list", json!({ "scope": scope })).unwrap();
    assert_eq!(list["commands"][0]["risk"], "runs");

    // It runs code, so it waits at the default level; the always answer names git alone.
    let (approval, _) = held(&core, &deliveries, "always", || {
        run(&core, "git", &["status"])
    });
    assert_eq!(approval.data()["task"], Value::Null);
    assert_eq!(
        approval.data()["always"],
        json!({ "permission": "proc:spawn", "commands": ["git"] })
    );
    unasked(&deliveries, run(&core, "git", &["log", "--oneline"]));
    let (approval, refused) = held(&core, &deliveries, "deny", || {
        run(&core, "rm", &["-rf", "x"])
    });
    assert_eq!(refused.unwrap_err().code, ErrorCode::PermissionDenied);
    assert_eq!(
        approval.data()["always"],
        json!({ "permission": "proc:spawn", "commands": ["rm"] })
    );
}

#[test]
fn no_always_answer_is_offered_for_a_scope_the_allowlist_caps() {
    let home = home("approval-always-capped");
    let (core, deliveries) = core_with(&home);
    terminal(&core);
    // Eris may run the Terminal's command, but no proc:spawn scope: an always answer has nothing
    // to keep, so the card does not offer one and perm.approve refuses it.
    let allow = "agents:\n  eris:\n    allow:\n      - { permission: cmd:invoke, ids: [endue.terminal.run] }\n";
    fs::write(home.join("init.yaml"), allow).unwrap();
    std::thread::scope(|s| {
        let acting = s.spawn(|| run(&core, "git", &["status"]));
        let approval = wait_for(&deliveries, "perm.approval");
        assert_eq!(approval.data()["always"], Value::Null);
        let params = json!({ "approvalId": approval.data()["approvalId"], "answer": "always",
            "scope": manage() });
        let refused = call(&core, "desk", "perm.approve", params).unwrap_err();
        assert_eq!(refused.code, ErrorCode::InvalidParams);
        approve_as_desk(&core, &approval, "once");
        assert!(acting.join().unwrap().unwrap()["invocationId"].is_string());
    });
}

/// An app as the desk ships it, from `apps/<folder>`, turned on with its agent commands registered
/// as the app registers them; its id.
fn shipped(core: &Core, folder: &str) -> String {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps")
        .join(folder);
    assert!(core.install_app(&dir, true).built_in, "{folder}");
    let text = fs::read_to_string(dir.join("app.json")).unwrap();
    let manifest: Value = serde_json::from_str(&text).unwrap();
    let app = manifest["id"].as_str().unwrap().to_owned();
    grant(core, "desk", app_manage());
    set_enabled(core, &app, true);
    let commands = manifest["contributes"]["commands"].as_array().unwrap();
    for command in commands.iter().filter(|c| c["agent"] == true) {
        let params = json!({ "id": command["id"], "title": command["title"] });
        call(core, &app, "cmd.register", params).unwrap();
    }
    app
}

#[test]
fn socials_posts_wait_at_every_level_a_send_waits_at() {
    // Social publishes, replies and deletes in public, and Eris may offer it (#2003). At important
    // and every, each such call of hers waits for the person as Social Studio's publish and delete
    // do. Installing an official app at once (ADR 0901) passes desk.market.install alone, so a post
    // right after it waits too.
    let home = home("approval-social");
    let (core, deliveries) = core_with(&home);
    let social = shipped(&core, "social");
    shipped(&core, "social-studio");
    let scope = json!({ "permission": "cmd:invoke", "ids": [format!("{social}.*")] });
    grant(&core, "desk", scope.clone());
    let list = call(&core, "desk", "cmd.list", json!({ "scope": scope })).unwrap();
    let risks: Vec<&Value> = (list["commands"].as_array().unwrap().iter())
        .map(|c| &c["risk"])
        .collect();
    assert_eq!(risks, ["send", "send", "destructive"]);

    let instance = "threads";
    let account = json!({ "connector": social, "instance": instance });
    let calls = [
        (
            "endue.social.post.publish",
            json!({ "instance": instance, "text": "Back on Monday" }),
        ),
        (
            "endue.social.post.reply",
            json!({ "instance": instance, "id": "p1", "text": "Thanks!" }),
        ),
        (
            "endue.social.post.delete",
            json!({ "instance": instance, "id": "p1" }),
        ),
        (
            "endue.social-studio.publish",
            json!({ "draft": "d1", "accounts": [account], "text": "Back on Monday" }),
        ),
        (
            "endue.social-studio.delete",
            json!({ "source": account, "id": "p1" }),
        ),
    ];
    for at in ["important", "every"] {
        level(&core, at);
        for (id, args) in &calls {
            let (approval, refused) = held(&core, &deliveries, "deny", || {
                invoke(&core, ERIS, id, args.clone())
            });
            assert_eq!(
                refused.unwrap_err().code,
                ErrorCode::PermissionDenied,
                "{at}: {id}"
            );
            assert_eq!(approval.data()["target"], *id, "{at}");
            assert_eq!(approval.data()["caller"], ERIS, "{at}: {id}");
        }
    }
}
