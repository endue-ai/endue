//! computer.apps.launch (ADR 0694): an agent that may write where the app would come from, the
//! system's application folders or the person's `~/Applications`, is refused before any card, and
//! nothing launches.

use desk_bridge::ErrorCode;
use desk_computer::fake::Call;
use serde_json::json;

use super::fake::*;
use super::support::*;

#[test]
fn an_agent_that_may_write_the_app_folder_launches_nothing() {
    let (home, fake) = (home("launch-writable"), fake());
    let core = core(&home, &fake);
    grant(&core, MIRA, control(None));
    grant(
        &core,
        MIRA,
        json!({ "permission": "fs:write", "paths": ["/Applications/**"] }),
    );
    let by_path = json!({ "path": "/Applications/TextEdit.app", "scope": control(None) });
    let refused = call(&core, MIRA, "computer.apps.launch", by_path).unwrap_err();
    assert_eq!(refused.code, ErrorCode::PermissionDenied, "{refused:?}");
    assert!(refused.message.contains("may write"), "{}", refused.message);
    #[cfg(target_os = "macos")]
    {
        let by_id = json!({ "bundleId": TEXTEDIT, "scope": control(None) });
        let refused = call(&core, MIRA, "computer.apps.launch", by_id).unwrap_err();
        assert_eq!(refused.code, ErrorCode::PermissionDenied, "{refused:?}");
    }
    let launched = fake.calls().iter().any(|c| matches!(c, Call::Launch(_)));
    assert!(!launched, "nothing launched");
}

/// `~/Applications` is an application folder (ADR 0694), so an agent that may write it, or the
/// whole home folder, starts nothing from it, by path or (on macOS) by bundle id.
#[test]
fn an_agent_that_may_write_the_persons_applications_launches_nothing() {
    for (tag, writable) in [
        ("launch-own-apps", "~/Applications/**"),
        ("launch-own-home", "~/**"),
    ] {
        let (home, fake) = (home(tag), fake());
        let core = core(&home, &fake);
        grant(&core, MIRA, control(None));
        grant(
            &core,
            MIRA,
            json!({ "permission": "fs:write", "paths": [writable] }),
        );
        let bundle = home.join("Applications/Toolbox.app");
        let by_path = json!({ "path": bundle.to_string_lossy(), "scope": control(None) });
        let refused = call(&core, MIRA, "computer.apps.launch", by_path).unwrap_err();
        assert_eq!(
            refused.code,
            ErrorCode::PermissionDenied,
            "{writable}: {refused:?}"
        );
        assert!(
            refused.message.contains("may write"),
            "{writable}: {}",
            refused.message
        );
        #[cfg(target_os = "macos")]
        {
            let by_id = json!({ "bundleId": TEXTEDIT, "scope": control(None) });
            let refused = call(&core, MIRA, "computer.apps.launch", by_id).unwrap_err();
            assert_eq!(
                refused.code,
                ErrorCode::PermissionDenied,
                "{writable}: {refused:?}"
            );
        }
        let launched = fake.calls().iter().any(|c| matches!(c, Call::Launch(_)));
        assert!(!launched, "{writable}: nothing launched");
    }
}
