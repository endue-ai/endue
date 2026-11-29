//! Installing reads app.json and the component its entry names, inside the app folder.

mod common;

use common::{AppDir, MockHost, fine};
use desk_app_host::{AppError, Limits, LogicHost};
use serde_json::json;

fn install(dir: &AppDir) -> Result<String, AppError> {
    LogicHost::new(MockHost::new(), Limits::default())
        .unwrap()
        .install(&dir.path)
}

fn manifest(kind: &str, entry: &str) -> serde_json::Value {
    json!({ "id": "test.install", "version": "0.1.0", "kind": kind, "entry": entry })
}

#[test]
fn install_needs_a_logic_app_with_its_entry_inside_the_folder() {
    let ok = AppDir::logic("test.install", json!([]), &fine());
    assert_eq!(install(&ok).unwrap(), "test.install");

    let ui = AppDir::manifest(manifest("ui", "app.wasm"));
    ui.write("app.wasm", &fine());
    assert!(matches!(install(&ui), Err(AppError::Manifest(_))));

    let missing = AppDir::manifest(manifest("logic", "app.wasm"));
    assert!(matches!(install(&missing), Err(AppError::Manifest(_))));

    let outside = AppDir::manifest(manifest("logic", "../app.wasm"));
    assert!(matches!(install(&outside), Err(AppError::Manifest(_))));

    let nothing = AppDir::manifest(json!({ "id": "test.install" }));
    assert!(matches!(install(&nothing), Err(AppError::Manifest(_))));

    let text = AppDir::logic("test.install", json!([]), b"not wasm");
    assert!(matches!(install(&text), Err(AppError::Compile(_))));

    let core_module = wat::parse_str("(module)").unwrap();
    let module = AppDir::logic("test.install", json!([]), &core_module);
    assert!(matches!(install(&module), Err(AppError::Compile(_))));
}

#[test]
fn a_logic_app_without_an_entry_is_a_manifest_error() {
    let dir =
        AppDir::manifest(json!({ "id": "test.install", "version": "0.1.0", "kind": "logic" }));
    dir.write("app.wasm", &fine());
    let Err(AppError::Manifest(message)) = install(&dir) else {
        panic!("a logic app without an entry installed");
    };
    assert!(message.contains("names no entry"), "{message}");
}
