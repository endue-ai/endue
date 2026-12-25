//! The runtime reads one app's interface, the system's settings, so her walk through the
//! permissions can ring the desk's row there (ADR 0815); any other app's stays closed to it.

use desk_boot::grants::{RUNTIME_CALLER, SYSTEM_SETTINGS, grant_runtime};
use desk_bridge::{BridgeRequest, BridgeResponse, ErrorCode};
use desk_core::{Core, Roots};
use serde_json::{Value, json};

fn desk() -> Core {
    let root = std::env::temp_dir().join(format!("desk-boot-ring-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let (home, data) = (root.join("home"), root.join("data"));
    std::fs::create_dir_all(&home).unwrap();
    std::fs::create_dir_all(&data).unwrap();
    let core = Core::new(Roots { home: home.clone() });
    grant_runtime(&core, &data, &home);
    core
}

fn ring(core: &Core, scope: Value) -> Option<ErrorCode> {
    let params = json!({
        "frame": { "x": 10, "y": 10, "width": 40, "height": 20 },
        "caption": "Turn this on",
        "scope": scope,
    });
    let request: BridgeRequest =
        serde_json::from_value(json!({ "id": 1, "method": "computer.point", "params": params }))
            .unwrap();
    match core.handle(RUNTIME_CALLER, request) {
        BridgeResponse::BridgeSuccess(_) => None,
        BridgeResponse::BridgeFailure(err) => Some(err.error.code),
    }
}

#[test]
fn the_runtime_may_ring_in_the_system_settings_and_see_no_other_app() {
    let core = desk();
    let settings = ring(
        &core,
        json!({ "permission": "computer:see", "apps": [SYSTEM_SETTINGS] }),
    );
    assert_eq!(settings, None);
    let every = ring(&core, json!({ "permission": "computer:see" }));
    assert_eq!(every, Some(ErrorCode::PermissionDenied));
    let other = ring(
        &core,
        json!({ "permission": "computer:see", "apps": ["com.apple.mail"] }),
    );
    assert_eq!(other, Some(ErrorCode::PermissionDenied));
}
