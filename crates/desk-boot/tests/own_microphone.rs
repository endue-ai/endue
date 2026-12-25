//! The desk's own microphone (ADR 0827): the runtime holds the plain microphone from the start, so
//! a press of her orb meets only the system's own prompt; her name, heard while nobody pressed
//! anything, is still asked for. Nobody answers prompts here, so anything asked is refused.

use desk_boot::grants::{RUNTIME_CALLER, grant_runtime};
use desk_bridge::{BridgeRequest, BridgeResponse};
use desk_core::{Core, Roots};
use serde_json::{Value, json};

fn desk(tag: &str) -> Core {
    let root = std::env::temp_dir().join(format!("desk-boot-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let (home, data) = (root.join("home"), root.join("data"));
    std::fs::create_dir_all(&home).unwrap();
    std::fs::create_dir_all(&data).unwrap();
    let core = Core::new(Roots { home: home.clone() });
    grant_runtime(&core, &data, &home);
    core
}

fn granted(core: &Core, caller: &str, permission: Value) -> bool {
    let params = json!({ "permission": permission, "reason": "talk to Eris" });
    let request: BridgeRequest =
        serde_json::from_value(json!({ "id": 1, "method": "perm.request", "params": params }))
            .unwrap();
    match core.handle(caller, request) {
        BridgeResponse::BridgeSuccess(ok) => ok.result["granted"] == json!(true),
        BridgeResponse::BridgeFailure(err) => panic!("perm.request failed: {:?}", err.error),
    }
}

#[test]
fn the_runtime_holds_its_own_microphone_without_a_prompt() {
    let core = desk("mic");
    let plain = json!({ "permission": "audio:capture" });
    assert!(granted(&core, RUNTIME_CALLER, plain.clone()));
    // Her name is still the person's to allow.
    let wake = json!({ "permission": "audio:capture", "wakeWord": true });
    assert!(!granted(&core, RUNTIME_CALLER, wake));
    // An app gets nothing from the runtime's grant.
    assert!(!granted(&core, "endue.notes", plain));
}
