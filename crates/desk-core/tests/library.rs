//! Library apps: files other apps import. The desk installs one like any app and serves its
//! files at `/<id>/<path>`; it has no entry and no surfaces, so nothing ever mounts it, and nothing
//! turns it off: not `app.setEnabled`, not a stored flag, not init.yaml's `apps.disabled`.

mod support;

use std::fs;
use std::path::{Path, PathBuf};

use desk_bridge::{AppChange, AppHold, AppKind, AppStatus, BridgeEvent, ErrorCode};
use desk_core::{AppRegistry, Core};
use serde_json::json;
use support::{app_manage, call, grant, home, roots};

const LIBRARY: &str = "example.formats";
const MODULE: &str = "export const answer = 42;\n";

/// A library folder under `parent`: a manifest and one module in `lib/`.
fn library(parent: &Path) -> PathBuf {
    let dir = parent.join("apps/formats");
    fs::create_dir_all(dir.join("lib/codecs")).unwrap();
    fs::write(
        dir.join("app.json"),
        json!({ "id": LIBRARY, "name": "Formats", "version": "0.1.0", "kind": "library",
                "description": "Readers other apps import." })
        .to_string(),
    )
    .unwrap();
    fs::write(dir.join("lib/codecs/index.js"), MODULE).unwrap();
    dir
}

fn repo() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

#[test]
fn a_library_installs_and_serves_its_files() {
    let home = home("library-serve");
    let core = Core::new(roots(&home));
    let events = core.events().subscribe();
    let dir = library(&home);
    fs::write(home.join("apps/beside.txt"), "not the library's").unwrap();

    let info = core.install_app(&dir, true);
    assert_eq!(info.status, AppStatus::Ready, "{:?}", info.error);
    let manifest = info.manifest.expect("a ready library has its manifest");
    assert_eq!(manifest.kind, AppKind::Library);
    assert_eq!(manifest.entry, None, "a library has no entry");
    assert!(info.enabled && info.built_in);
    match events.try_recv().expect("app.changed for the install") {
        BridgeEvent::AppChanged(changed) => {
            assert_eq!(changed.data.app, LIBRARY);
            assert_eq!(changed.data.change, AppChange::Installed);
        }
        other => panic!("expected app.changed, got {other:?}"),
    }

    // The app scheme serves `/<id>/<path>` from here, as for any app.
    let served = core.app_file(LIBRARY, "lib/codecs/index.js").unwrap();
    assert_eq!(served, MODULE.as_bytes());
    assert!(core.app_file(LIBRARY, "lib/missing.js").is_err());
    assert!(core.app_file(LIBRARY, "../beside.txt").is_err());
    assert!(core.app_file(LIBRARY, "lib/../../beside.txt").is_err());

    // The built-in endue.formats is one: its codecs and 7z reader are served the same way.
    let formats = core.install_app(&repo().join("apps/formats"), true);
    assert_eq!(formats.id, "endue.formats");
    assert_eq!(formats.status, AppStatus::Ready, "{:?}", formats.error);
    let kind = formats.manifest.map(|m| m.kind);
    assert_eq!(kind, Some(AppKind::Library));
    for module in ["lib/codecs/index.js", "lib/sevenzip/index.js"] {
        let bytes = core.app_file("endue.formats", module).unwrap();
        assert!(bytes.starts_with(b"// "), "{module} is served");
    }
}

#[cfg(unix)]
#[test]
fn a_file_that_is_slow_to_read_holds_up_no_other_call() {
    use std::io::Write;
    use std::process::Command;
    use std::sync::{Arc, mpsc};
    use std::thread;
    use std::time::Duration;

    let home = home("library-slow");
    let core = Arc::new(Core::new(roots(&home)));
    let dir = library(&home);
    core.install_app(&dir, true);
    let pipe = dir.join("lib/slow.js");
    let made = Command::new("mkfifo").arg(&pipe).status().unwrap();
    assert!(made.success());

    let reader = Arc::clone(&core);
    let read = thread::spawn(move || reader.app_file(LIBRARY, "lib/slow.js"));
    // Opens once the read has begun, and the read waits for it.
    let mut pipe = fs::OpenOptions::new().write(true).open(&pipe).unwrap();
    let (answer, answered) = mpsc::channel();
    let other = Arc::clone(&core);
    thread::spawn(move || answer.send(other.apps().len()));
    let apps = answered.recv_timeout(Duration::from_secs(10));
    assert_eq!(apps, Ok(1), "another call is answered during the read");

    pipe.write_all(MODULE.as_bytes()).unwrap();
    drop(pipe);
    assert_eq!(read.join().unwrap().unwrap(), MODULE.as_bytes());
}

#[test]
fn a_library_is_never_mounted_or_turned_off() {
    let home = home("library-on");
    let init = home.join("init.yaml");
    fs::write(&init, format!("apps:\n  disabled: [{LIBRARY}]\n")).unwrap();
    let store = home.join("apps.json");
    fs::write(&store, json!({ "enabled": { LIBRARY: false } }).to_string()).unwrap();
    let core = Core::new(roots(&home))
        .with_init_file(init)
        .with_app_store(store);

    let info = core.install_app(&library(&home), true);
    assert!(
        info.enabled,
        "neither init.yaml nor a stored flag holds a library off"
    );

    // Nothing to mount: no surface opens, even under a ui:surface grant, which a library cannot
    // declare and so cannot use (ADR 0260).
    grant(&core, LIBRARY, json!({ "permission": "ui:surface" }));
    let mounted = call(
        &core,
        LIBRARY,
        "ui.surface.open",
        json!({ "surface": "main", "scope": { "permission": "ui:surface" } }),
    )
    .unwrap_err();
    assert_eq!(mounted.code, ErrorCode::PermissionDenied);
    assert_eq!(core.surface_count(), 0);

    // app.setEnabled refuses to turn it off, and nothing changes.
    grant(&core, "desk", app_manage());
    let events = core.events().subscribe();
    let off = call(
        &core,
        "desk",
        "app.setEnabled",
        json!({ "app": LIBRARY, "enabled": false, "scope": app_manage() }),
    )
    .unwrap_err();
    assert_eq!(off.code, ErrorCode::Unsupported);
    assert!(
        off.message.contains(LIBRARY) && off.message.contains("library"),
        "{}",
        off.message
    );
    assert!(events.try_recv().is_err(), "no app.changed: it stayed on");
    let on = call(
        &core,
        "desk",
        "app.setEnabled",
        json!({ "app": LIBRARY, "enabled": true, "scope": app_manage() }),
    )
    .unwrap();
    assert_eq!(on["app"]["enabled"], true);
    assert!(
        events.try_recv().is_err(),
        "turning on what is on changes nothing"
    );
    let listed = core.apps();
    assert!(listed.iter().any(|p| p.id == LIBRARY && p.enabled));

    // The registry alone keeps it on too, and remembers no flag for it.
    let mut registry = AppRegistry::new(Some(home.join("registry.json")));
    registry.install(&library(&home), true);
    assert!(registry.hold_off(LIBRARY, AppHold::Init).unwrap().enabled);
    assert!(registry.set_enabled(LIBRARY, false).unwrap().enabled);
    assert!(!home.join("registry.json").exists());
}

#[test]
fn app_list_reports_the_library_kind() {
    let home = home("library-list");
    let core = Core::new(roots(&home));
    core.install_app(&library(&home), true);
    grant(&core, "desk", app_manage());

    let listed = call(&core, "desk", "app.list", json!({ "scope": app_manage() })).unwrap();
    let apps = listed["apps"].as_array().unwrap();
    let formats = apps.iter().find(|p| p["id"] == LIBRARY).unwrap();
    assert_eq!(formats["status"], "ready");
    assert_eq!(formats["enabled"], true);
    assert_eq!(formats["builtIn"], true);
    assert_eq!(formats["manifest"]["kind"], "library");
    assert!(formats["manifest"].get("entry").is_none());
    assert!(formats["manifest"].get("surfaces").is_none());
    assert!(formats.get("error").is_none());
}
