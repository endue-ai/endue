//! What a caller's confined processes may reach comes from its grants (ADR 0505), an unconfined
//! spawn is a grant of its own, and what the sandbox refused is on the `perm` log.

use std::path::PathBuf;
use std::sync::Arc;

use desk_bridge::{BridgeError, BridgeRequest, BridgeResponse, Permission};
use desk_confine::Refusal;
use desk_core::{Core, Roots};
use serde_json::{Value, json};

const CALLER: &str = "mcp:files";

fn core(tag: &str) -> (Arc<Core>, PathBuf) {
    let home = std::env::temp_dir().join(format!("desk-core-confine-{tag}-{}", std::process::id()));
    std::fs::create_dir_all(&home).unwrap();
    let core = Arc::new(Core::new(Roots { home: home.clone() }));
    core.grant("desk", permission(json!({ "permission": "log:read" })));
    core.grant("desk", permission(json!({ "permission": "perm:manage" })));
    (core, home)
}

fn permission(value: Value) -> Permission {
    serde_json::from_value(value).unwrap()
}

fn call(core: &Core, caller: &str, method: &str, params: Value) -> Result<Value, BridgeError> {
    let request = json!({ "id": 1, "method": method, "params": params });
    let request: BridgeRequest = serde_json::from_value(request).unwrap();
    match core.handle(caller, request) {
        BridgeResponse::BridgeSuccess(ok) => Ok(ok.result),
        BridgeResponse::BridgeFailure(failed) => Err(failed.error),
    }
}

#[test]
fn policy_follows_the_callers_grants() {
    let (core, home) = core("policy");
    core.grant(
        CALLER,
        permission(json!({ "permission": "fs:read", "paths": ["~/Notes/**", "/srv/data"] })),
    );
    core.grant(
        CALLER,
        permission(json!({ "permission": "fs:write", "paths": ["${home}/Out/**"] })),
    );
    let fetch = core.grant(
        CALLER,
        permission(json!({ "permission": "net:fetch", "hosts": ["*.npmjs.org"] })),
    );
    core.grant(
        CALLER,
        permission(json!({ "permission": "net:connect", "hosts": ["db.local:5432"] })),
    );
    // Another caller's grants are not its.
    core.grant(
        "mcp:other",
        permission(json!({ "permission": "fs:read", "paths": ["~/Secret/**"] })),
    );

    let policy = core.confinement(CALLER);
    let home = home.display();
    assert_eq!(
        policy.read,
        [format!("{home}/Notes/**"), "/srv/data".to_owned()]
    );
    assert_eq!(policy.write, [format!("{home}/Out/**")]);
    let check = policy.hosts.clone().unwrap();
    assert!(check("registry.npmjs.org", 443));
    assert!(check("db.local", 5432));
    assert!(!check("db.local", 5433));
    assert!(!check("example.com", 443));

    // A revoke narrows the check of the same confinement at once.
    let manage = json!({ "permission": "perm:manage" });
    call(
        &core,
        "desk",
        "perm.revoke",
        json!({ "grantId": fetch.grant_id, "scope": manage }),
    )
    .unwrap();
    assert!(!check("registry.npmjs.org", 443));

    // What git runs later stays as it is in any folder it writes, whenever a repository appears.
    assert!(!policy.keep_ending.is_empty());

    // Without host grants it still has a check, which refuses every host.
    let bare = core.confinement("mcp:bare");
    assert!(bare.read.is_empty() && bare.write.is_empty());
    assert!(!bare.hosts.unwrap()("example.com", 443));
}

#[test]
fn unconfined_spawn_covers_a_plain_one_and_not_the_reverse() {
    let plain = permission(json!({ "permission": "proc:spawn", "commands": ["npx"] }));
    let unconfined =
        permission(json!({ "permission": "proc:spawn", "commands": ["npx"], "unconfined": true }));
    assert!(desk_core::covers(&unconfined, &plain));
    assert!(!desk_core::covers(&plain, &unconfined));
}

#[test]
fn a_confined_refusal_is_on_the_perm_log_with_its_target() {
    let (core, home) = core("log");
    core.log_confined_refusal(CALLER, &Refusal::Read(home.join("Notes/a.md")));
    core.log_confined_refusal(CALLER, &Refusal::Write(PathBuf::from("/etc/hosts")));
    core.log_confined_refusal(
        CALLER,
        &Refusal::Connect {
            host: "registry.npmjs.org".into(),
            port: 443,
        },
    );
    core.log_confined_refusal(
        CALLER,
        &Refusal::Connect {
            host: "db.local".into(),
            port: 5432,
        },
    );
    core.log_confined_refusal(CALLER, &Refusal::Other("mach-lookup com.apple.x".into()));

    let tail = call(
        &core,
        "desk",
        "log.tail",
        json!({ "channel": "perm", "count": 100, "scope": { "permission": "log:read" } }),
    )
    .unwrap();
    let entries: Vec<Value> = tail["entries"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|e| e["fields"]["confined"] == true)
        .map(|e| e["fields"].clone())
        .collect();
    let seen: Vec<(Value, Value, Value)> = entries
        .iter()
        .map(|f| {
            (
                f["permission"].clone(),
                f["target"].clone(),
                f["decision"].clone(),
            )
        })
        .collect();
    assert_eq!(
        seen,
        [
            (json!("fs:read"), json!("~/Notes/a.md"), json!("denied")),
            (json!("fs:write"), json!("/etc/hosts"), json!("denied")),
            (
                json!("net:fetch"),
                json!("registry.npmjs.org"),
                json!("denied")
            ),
            (
                json!("net:connect"),
                json!("db.local:5432"),
                json!("denied")
            ),
        ]
    );
    assert!(entries.iter().all(|f| f["caller"] == CALLER));
    assert_eq!(
        entries[0]["scope"],
        json!({ "permission": "fs:read", "paths": ["~/Notes/a.md"] })
    );
}

#[test]
fn net_fetch_reaches_only_the_web_ports_of_its_host() {
    let (core, _) = core("fetch-ports");
    core.grant(
        CALLER,
        permission(json!({ "permission": "net:fetch", "hosts": ["api.example.com"] })),
    );
    let check = core.confinement(CALLER).hosts.unwrap();
    assert!(check("api.example.com", 443));
    assert!(check("api.example.com", 80));
    assert!(!check("api.example.com", 22));
    assert!(!check("api.example.com", 8443));
    assert!(!core.reaches_host(CALLER, "api.example.com", 5432));
    // Another port of the same host takes `net:connect` of that port.
    core.grant(
        CALLER,
        permission(json!({ "permission": "net:connect", "hosts": ["api.example.com:8443"] })),
    );
    assert!(check("api.example.com", 8443));
    assert!(!check("api.example.com", 22));
}
