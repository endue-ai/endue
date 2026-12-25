//! One instance trapping never affects another, and a reload builds a new instance from new bytes.

mod common;

use common::{AppDir, MockHost, component, failing, fine};
use desk_app_host::{AppError, Error, ErrorCode, Limits, LogicHost};
use serde_json::json;

#[test]
fn one_instance_trapping_never_affects_another() {
    let broken = AppDir::logic("test.broken", json!([]), &component("(unreachable)", ""));
    let steady = AppDir::logic("test.steady", json!([]), &fine());
    let mut logic = LogicHost::new(MockHost::new(), Limits::default()).unwrap();
    let broken = logic.install(&broken.path).unwrap();
    let steady = logic.install(&steady.path).unwrap();

    let result = logic.start(&broken);
    assert!(matches!(result, Err(AppError::Trap(_))), "{result:?}");
    logic.start(&steady).unwrap();

    // The trapped instance stays down until it is reloaded; its neighbour keeps running.
    let again = logic.start(&broken);
    assert!(matches!(again, Err(AppError::Crashed(_))), "{again:?}");
    logic.start(&steady).unwrap();
    assert_eq!(logic.installed(), ["test.broken", "test.steady"]);
}

#[test]
fn a_reload_builds_a_new_instance_from_new_bytes() {
    let dir = AppDir::logic("test.reload", json!([]), &failing("v1"));
    let mut logic = LogicHost::new(MockHost::new(), Limits::default()).unwrap();
    let id = logic.install(&dir.path).unwrap();
    let first = logic.start(&id);
    let expected = Error {
        code: ErrorCode::Internal,
        message: "v1".into(),
    };
    assert!(
        matches!(&first, Err(AppError::Guest(e)) if *e == expected),
        "{first:?}"
    );

    dir.write("app.wasm", &fine());
    logic.reload(&id).unwrap();
    logic.start(&id).unwrap();
}
