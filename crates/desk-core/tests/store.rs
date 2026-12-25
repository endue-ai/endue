//! store.get and store.set: a JSON value per caller and key, kept in desk-core storage.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use desk_bridge::{BridgeRequest, BridgeResponse, ErrorCode};
use desk_core::{Core, Roots};
use serde_json::{Value, json};

static COUNTER: AtomicU64 = AtomicU64::new(0);

/// A `store.json` in a folder of its own. The counter keeps tests running in parallel apart; the
/// clock alone can hand two of them the same folder.
fn temp_file() -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let n = COUNTER.fetch_add(1, Ordering::SeqCst);
    std::env::temp_dir()
        .join(format!("desk-store-{}-{nanos}-{n}", std::process::id()))
        .join("store.json")
}

fn core(store: &Path) -> Core {
    Core::new(Roots {
        home: std::env::temp_dir(),
    })
    .with_store_file(store.to_path_buf())
}

fn call(core: &Core, caller: &str, request: Value) -> Result<Value, ErrorCode> {
    let request: BridgeRequest = serde_json::from_value(request).unwrap();
    match core.handle(caller, request) {
        BridgeResponse::BridgeSuccess(ok) => Ok(ok.result),
        BridgeResponse::BridgeFailure(err) => Err(err.error.code),
    }
}

fn get(core: &Core, caller: &str, key: &str) -> Value {
    call(
        core,
        caller,
        json!({ "id": 1, "method": "store.get", "params": { "key": key } }),
    )
    .unwrap()
}

#[test]
fn a_set_value_is_returned_to_the_same_caller_only() {
    let file = temp_file();
    let core = core(&file);
    let set = call(
        &core,
        "endue.onboarding",
        json!({ "id": 2, "method": "store.set",
                "params": { "key": "first-run", "value": { "done": true, "name": "Ada" } } }),
    );
    assert_eq!(set, Ok(json!({})));
    assert_eq!(
        get(&core, "endue.onboarding", "first-run"),
        json!({ "value": { "done": true, "name": "Ada" } })
    );
    assert_eq!(get(&core, "example.other", "first-run"), json!({}));
}

#[test]
fn values_survive_a_new_core_over_the_same_file() {
    let file = temp_file();
    call(
        &core(&file),
        "endue.onboarding",
        json!({ "id": 3, "method": "store.set", "params": { "key": "name", "value": "Ada" } }),
    )
    .unwrap();
    assert_eq!(
        get(&core(&file), "endue.onboarding", "name"),
        json!({ "value": "Ada" })
    );
}

#[test]
fn a_missing_key_has_no_value() {
    let file = temp_file();
    assert_eq!(
        get(&core(&file), "endue.onboarding", "never-set"),
        json!({})
    );
}

#[test]
fn values_over_64_kib_are_refused() {
    let file = temp_file();
    let big = "x".repeat(70 * 1024);
    let result = call(
        &core(&file),
        "endue.onboarding",
        json!({ "id": 4, "method": "store.set", "params": { "key": "big", "value": big } }),
    );
    assert_eq!(result, Err(ErrorCode::InvalidParams));
}

/// A full disk, a folder that went read-only: the file could not be written. That is not the
/// caller's to mend as a value too large is, so the answer says which, and a page tells the person
/// that the disk is full and not that the request was wrong. Nothing is half set meanwhile.
#[test]
fn a_file_that_cannot_be_written_is_not_the_callers_fault_and_the_value_before_stays() {
    let file = temp_file();
    let core = core(&file);
    let set = |value: Value| {
        let params = json!({ "key": "promises", "value": value });
        let request = json!({ "id": 7, "method": "store.set", "params": params });
        call(&core, "desk", request)
    };
    set(json!(["약속 하나"])).unwrap();
    // A folder where the file was, with something in it: no save can take its place.
    std::fs::remove_file(&file).unwrap();
    std::fs::create_dir_all(file.join("in the way")).unwrap();

    assert_eq!(set(json!(["약속 하나", "둘"])), Err(ErrorCode::IoError));
    assert_eq!(
        set(json!(["약속 하나", "둘"])),
        Err(ErrorCode::IoError),
        "again"
    );
    assert_eq!(
        get(&core, "desk", "promises"),
        json!({ "value": ["약속 하나"] })
    );
    // A key that was never set stays unset, for an app as for the desk.
    let fresh =
        json!({ "id": 8, "method": "store.set", "params": { "key": "list", "value": [1] } });
    assert_eq!(call(&core, "example.notes", fresh), Err(ErrorCode::IoError));
    assert_eq!(get(&core, "example.notes", "list"), json!({}));
    // One too large is the caller's all the same, and never reaches the file.
    let big = json!("x".repeat(70 * 1024));
    assert_eq!(set(big), Err(ErrorCode::InvalidParams));
    let left: Vec<_> = std::fs::read_dir(file.parent().unwrap())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(left, ["store.json"], "a temporary file was left beside it");

    // The same write passes once the file can be written.
    std::fs::remove_dir_all(&file).unwrap();
    set(json!(["약속 하나", "둘"])).unwrap();
    assert_eq!(
        get(&core, "desk", "promises"),
        json!({ "value": ["약속 하나", "둘"] })
    );
}

/// A window saves its state on every move, most often the state it saved last: that writes nothing.
#[test]
fn a_value_set_again_is_not_written_again() {
    let file = temp_file();
    let core = core(&file);
    let set = |value: &Value| {
        let params = json!({ "key": "window", "value": value });
        let request = json!({ "id": 6, "method": "store.set", "params": params });
        call(&core, "endue.notes", request).unwrap();
    };
    let value = json!({ "rows": (0..200).collect::<Vec<u32>>() });
    set(&value);
    let bytes = std::fs::read(&file).unwrap();
    let stored = json!({ "endue.notes": { "window": &value } });
    assert_eq!(bytes, serde_json::to_vec(&stored).unwrap(), "compact");

    std::fs::remove_file(&file).unwrap();
    set(&value);
    assert!(!file.exists(), "an equal value was written again");
    set(&json!({ "rows": [] }));
    assert!(file.exists(), "a new value was not written");
}

/// The store holds apps' secrets (API Studio's secret variables, tokens, cookies), so its file
/// is this user's only, as secrets.json and account.json are; one that was readable by others
/// becomes private at the next write.
#[cfg(unix)]
#[test]
fn the_store_file_is_readable_by_this_user_only() {
    use std::os::unix::fs::PermissionsExt;

    let file = temp_file();
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(&file, "{}").unwrap();
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o644)).unwrap();
    call(
        &core(&file),
        "endue.api-studio",
        json!({ "id": 5, "method": "store.set", "params": { "key": "secrets.x", "value": { "token": "t" } } }),
    )
    .unwrap();
    let mode = std::fs::metadata(&file).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode, 0o600, "store.json is {mode:o}");
    assert_eq!(
        get(&core(&file), "endue.api-studio", "secrets.x"),
        json!({ "value": { "token": "t" } })
    );
}
