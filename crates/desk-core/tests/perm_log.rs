//! The `perm` log channel (ADR 0072): every grant, every refusal and every call of an agent, with
//! its caller, permission, scope, decision and target.

mod support;

use std::fs;

use desk_core::Core;
use serde_json::{Value, json};
use support::*;

const MIRA: &str = "agent:mira";

/// The `perm` channel's entries, oldest first, as `desk` (holding log:read) reads them.
fn perm_log(core: &Core) -> Vec<Value> {
    let tail = call(
        core,
        "desk",
        "log.tail",
        json!({ "channel": "perm", "count": 1000, "scope": { "permission": "log:read" } }),
    )
    .unwrap();
    tail["entries"].as_array().unwrap().clone()
}

fn with_decision<'a>(entries: &'a [Value], decision: &str) -> Vec<&'a Value> {
    entries
        .iter()
        .filter(|e| e["fields"]["decision"] == decision)
        .collect()
}

#[test]
fn grants_refusals_and_agent_calls_go_to_the_perm_channel() {
    let home = home("perm-log");
    let file = home.join("init.yaml");
    fs::write(
        &file,
        "agents:\n  mira:\n    allow:\n      - { permission: fs:write, paths: [\"~/Notes/**\"] }\n",
    )
    .unwrap();
    let core = Core::new(roots(&home))
        .with_prompter(NeverAsk)
        .with_init_file(file);
    grant(&core, "desk", json!({ "permission": "log:read" }));
    let notes = json!({ "permission": "fs:write", "paths": ["~/Notes/**"] });
    let granted_id = grant(&core, MIRA, notes.clone());
    let write = |path: &str, scope: &str| {
        let scope = json!({ "permission": "fs:write", "paths": [scope] });
        call(
            &core,
            MIRA,
            "fs.write",
            json!({ "path": path, "content": "hi", "createDirs": true, "scope": scope }),
        )
    };
    write("~/Notes/a.md", "~/Notes/**").unwrap();
    write("~/Desktop/x.txt", "~/Desktop/**").unwrap_err();

    let entries = perm_log(&core);
    assert!(entries.iter().all(|e| e["channel"] == "perm"));
    let granted = with_decision(&entries, "granted");
    let mira = granted
        .iter()
        .find(|e| e["fields"]["caller"] == MIRA)
        .expect("mira's grant is logged");
    assert_eq!(mira["level"], "info");
    assert_eq!(mira["fields"]["permission"], "fs:write");
    assert_eq!(mira["fields"]["scope"], notes);
    assert_eq!(mira["fields"]["duration"], "session");
    assert_eq!(mira["fields"]["grantId"], granted_id.as_str());
    assert!(
        granted.iter().all(|e| e["fields"]["caller"] != "desk"),
        "the host's own start-up grants are not"
    );

    let allowed = with_decision(&entries, "allowed");
    assert_eq!(allowed.len(), 1, "{allowed:?}");
    assert_eq!(allowed[0]["fields"]["caller"], MIRA);
    assert_eq!(allowed[0]["fields"]["scope"], notes);
    assert_eq!(allowed[0]["fields"]["target"], "~/Notes/a.md");
    assert!(with_decision(&entries, "approved").is_empty());

    let refused = with_decision(&entries, "refused");
    assert_eq!(refused.len(), 1, "{refused:?}");
    assert_eq!(refused[0]["level"], "warn");
    assert_eq!(refused[0]["fields"]["caller"], MIRA);
    assert_eq!(refused[0]["fields"]["reason"], "outside-allowlist");
    assert_eq!(refused[0]["fields"]["target"], "~/Desktop/x.txt");
    assert_eq!(
        refused[0]["fields"]["scope"],
        json!({ "permission": "fs:write", "paths": ["~/Desktop/**"] })
    );
    assert!(refused[0]["message"].as_str().unwrap().contains(MIRA));
}

#[test]
fn an_apps_refused_request_is_logged() {
    let home = home("perm-log-app");
    // No perm:manage holder and the default prompter: the request is refused.
    let core = Core::new(roots(&home));
    grant(&core, "desk", json!({ "permission": "log:read" }));
    let asked = call(
        &core,
        NOTES,
        "perm.request",
        json!({ "permission": notes_read(), "reason": "To open your notes" }),
    )
    .unwrap();
    assert_eq!(asked["granted"], false);
    let entries = perm_log(&core);
    let refused = with_decision(&entries, "refused");
    assert_eq!(refused.len(), 1, "{entries:?}");
    assert_eq!(refused[0]["fields"]["caller"], NOTES);
    assert_eq!(refused[0]["fields"]["permission"], "fs:read");
    assert_eq!(refused[0]["fields"]["scope"], notes_read());
    assert!(refused[0]["fields"].get("target").is_none());
    assert!(
        with_decision(&entries, "allowed").is_empty(),
        "apps' calls are not logged"
    );
}

#[test]
fn the_permission_log_is_the_persons_and_keeps_no_query_of_a_url() {
    let home = home("perm-log-reader");
    // Nobody holds perm:manage, so the Prompter approves the agent's fetch (ADR 0078).
    let core = Core::new(roots(&home)).with_prompter(SayYes);
    grant(&core, "desk", json!({ "permission": "log:read" }));
    grant(
        &core,
        "example.inspector",
        json!({ "permission": "log:read" }),
    );
    let hosts = json!({ "permission": "net:fetch", "hosts": ["127.0.0.1"] });
    grant(&core, MIRA, hosts.clone());
    let fetch = json!({ "url": "http://127.0.0.1:9/a?token=s3cret#x", "scope": hosts });
    let _ = call(&core, MIRA, "net.fetch", fetch);
    let logged = serde_json::to_string(&perm_log(&core)).unwrap();
    assert!(logged.contains("http://127.0.0.1:9/a"), "{logged}");
    assert!(!logged.contains("s3cret"), "{logged}");

    let scope = json!({ "permission": "log:read" });
    let own = |channel: Option<&str>| {
        let mut params = json!({ "count": 1000, "scope": scope });
        if let Some(channel) = channel {
            params["channel"] = json!(channel);
        }
        call(&core, "example.inspector", "log.tail", params)
    };
    assert!(own(Some("perm")).is_err());
    let all = own(None).unwrap();
    let channels: Vec<&str> = all["entries"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|e| e["channel"].as_str())
        .collect();
    assert!(!channels.contains(&"perm"), "{channels:?}");
}
