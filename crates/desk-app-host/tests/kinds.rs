//! What kind each failure of the harness is (#916, ADR 0430), with the sentence `desk app test`
//! prints: those its other tests provoke, and one at least of every kind. Also the sentence of each
//! of the host's own kinds, and what an index that refuses comes to.

mod common;

use std::fs;
use std::path::Path;
use std::sync::Arc;

use common::{AppDir, Folder, HELLO, MockHost, fine, hello_connector, hello_wasm};
use desk_app_host::harness::{self, Case, HarnessError};
use desk_app_host::{AppError, ConnectorHost, Error, ErrorCode, IndexSink, Limits, SystemClock};
use desk_bridge::{ConnectorState, Item, ItemSource};
use serde_json::{Value, json};

fn error(code: ErrorCode, message: &str) -> Error {
    let message = message.to_owned();
    Error { code, message }
}

fn run(dir: &Path, case: Value) -> HarnessError {
    harness::run(dir, &serde_json::from_value::<Case>(case).unwrap()).unwrap_err()
}

/// `$error` is of `$kind`, and its sentence, which is all it displays, starts with `$says`.
macro_rules! is {
    ($error:expr, $kind:ident, $says:expr) => {{
        let error: &HarnessError = &$error;
        let HarnessError::$kind(sentence) = error else {
            panic!("not {}: {error:?}", stringify!($kind));
        };
        assert!(sentence.starts_with($says), "{sentence}");
        assert_eq!(&error.to_string(), sentence);
    }};
}

/// The app's error, once the sentence is `step` (the step it came from, if any) before it.
fn app(failed: HarnessError, step: Option<&str>) -> AppError {
    let said = failed.to_string();
    let HarnessError::App { step: from, error } = failed else {
        panic!("not the app's: {failed:?}");
    };
    assert_eq!(from.as_deref(), step);
    let before = step.map(|step| format!("{step}: ")).unwrap_or_default();
    assert_eq!(said, format!("{before}{error}"));
    error
}

#[test]
fn what_is_expected_and_does_not_come_is_missing() {
    let read = json!({ "method": "fs.read", "result": "Hi" });
    let call = run(
        &hello_wasm(),
        json!({
            "steps": ["start"],
            "answers": [read],
            "expect": { "calls": [{ "method": "net.fetch" }] }
        }),
    );
    is!(call, Missing, "expect.calls[0]: no call net.fetch ");

    let item = run(
        &hello_connector(),
        json!({
            "steps": [
                { "connect": { "instance": "default", "settings": { "folder": "/notes" } } },
                { "sync": { "instance": "default" } }
            ],
            "answers": [{ "method": "fs.list", "result": [] }],
            "expect": { "items": [{ "id": "missing.md" }] }
        }),
    );
    let says = "expect.items[0]: no item {\"id\":\"missing.md\"}; there were no items";
    is!(item, Missing, says);
}

#[test]
fn a_step_that_fails_has_the_apps_own_error() {
    let refused = json!({ "code": "not_found", "message": "hello.txt is gone" });
    let failed = run(
        &hello_wasm(),
        json!({ "steps": ["start"], "answers": [{ "method": "fs.read", "error": refused }] }),
    );
    let AppError::Guest(guest) = app(failed, Some("steps[0] (start)")) else {
        panic!("not the guest's own error");
    };
    assert_eq!(guest.code, ErrorCode::NotFound);
    assert!(guest.message.contains("hello.txt is gone"), "{guest:?}");

    let sync = json!({ "steps": [{ "sync": { "instance": "none" } }] });
    let failed = app(run(&hello_connector(), sync), Some("steps[0] (sync)"));
    assert_eq!(failed, AppError::NoInstance(format!("{HELLO}/none")));

    // No step: the app does not install.
    let text = AppDir::logic("test.text", json!([]), b"not wasm");
    let failed = app(run(&text.path, json!({ "steps": ["start"] })), None);
    assert!(matches!(failed, AppError::Compile(_)), "{failed:?}");
}

#[test]
fn a_step_that_leaves_an_instance_in_error_is_the_instance() {
    let refused = json!({ "code": "not_found", "message": "the folder is gone" });
    let failed = run(
        &hello_connector(),
        json!({
            "steps": [
                { "connect": { "instance": "default", "settings": { "folder": "/notes" } } }
            ],
            "answers": [{ "method": "fs.list", "error": refused }]
        }),
    );
    let says = "is in error: not-found: the folder is gone";
    is!(
        failed,
        Instance,
        &format!("steps[0] (connect): {HELLO}/default {says}")
    );
}

#[test]
fn an_answer_that_does_not_fit_is_the_answer() {
    let answers = json!([{ "method": "fs.read", "result": 7 }]);
    let failed = run(
        &hello_wasm(),
        json!({ "steps": ["start"], "answers": answers }),
    );
    let says = "the test's answer to fs.read does not fit: it takes the file's text (";
    is!(failed, Answer, says);
}

#[test]
fn a_step_for_another_kind_of_app_is_the_case() {
    let sync = json!({ "steps": [{ "sync": { "instance": "default" } }] });
    let says = "steps[0] (sync): sync is a connector's step, and example.hello-wasm is a logic app";
    is!(run(&hello_wasm(), sync), Case, says);
    let start = json!({ "steps": ["start"] });
    let says = format!("steps[0] (start): start is a logic app's step, and {HELLO} is a connector");
    is!(run(&hello_connector(), start), Case, &says);
}

#[test]
fn an_app_json_the_harness_cannot_run_is_the_manifest() {
    let start = || json!({ "steps": ["start"] });
    let manifest = json!({ "id": "test.ui", "version": "0.1.0", "kind": "ui", "entry": "x" });
    let dir = AppDir::manifest(manifest);
    let says = "test.ui is not a logic app or a Wasm connector, which the harness runs";
    is!(run(&dir.path, start()), Manifest, says);
    dir.write("app.json", b"{ not json");
    is!(run(&dir.path, start()), Manifest, "app.json: ");
    fs::remove_file(dir.path.join("app.json")).unwrap();
    is!(
        run(&dir.path, start()),
        Manifest,
        "app.json cannot be read: "
    );
}

#[test]
fn a_test_that_cannot_be_read_and_one_that_is_no_case() {
    let dir = AppDir::logic("test.folder", json!([]), &fine());
    let tests = dir.path.join("tests");
    fs::create_dir_all(&tests).unwrap();
    fs::write(tests.join("bytes.test.json"), [0xff, 0xfe]).unwrap();
    fs::write(tests.join("text.test.json"), "{ not json").unwrap();
    let ran = harness::run_folder(&dir.path).unwrap();
    let [(_, Err(bytes)), (_, Err(text))] = &ran[..] else {
        panic!("{ran:?}");
    };
    // Only what the OS says.
    let os = fs::read_to_string(tests.join("bytes.test.json")).unwrap_err();
    assert_eq!(bytes, &HarnessError::Read(os.to_string()));
    is!(text, Case, "text.test.json is not a test case: ");

    fs::remove_dir_all(&tests).unwrap();
    fs::write(&tests, b"a file").unwrap();
    let folder = harness::run_folder(&dir.path).unwrap_err();
    is!(folder, Read, &format!("{}: ", tests.display()));
}

#[test]
fn each_kind_of_the_host_says_what_it_did() {
    let text = || "why".to_owned();
    let not_found = || error(ErrorCode::NotFound, "why");
    let cases = [
        (AppError::Setup(text()), "the app host cannot start: why"),
        (AppError::Manifest(text()), "why"),
        (
            AppError::Compile(text()),
            "the entry is not a usable component: why",
        ),
        (
            AppError::Link(text()),
            "the component does not fit desk:host: why",
        ),
        (AppError::TimeLimit, "the app ran past its time limit"),
        (
            AppError::MemoryLimit,
            "the app asked for more memory than its limit",
        ),
        (AppError::Trap(text()), "the app trapped: why"),
        (AppError::Guest(not_found()), "not-found: why"),
        (
            AppError::Crashed(text()),
            "the app crashed earlier (why); reload it",
        ),
        (AppError::NotInstalled(text()), "no app why is installed"),
        (AppError::NoInstance(text()), "there is no instance why"),
        (AppError::Paused(text()), "why is paused"),
        (AppError::Host(not_found()), "not-found: why"),
    ];
    for (error, says) in cases {
        assert_eq!(error.to_string(), says);
    }
}

/// An index that takes nothing. Its code is none that the host answers by itself.
struct Full;

impl Full {
    fn refuses() -> Result<(), Error> {
        Err(error(ErrorCode::IoError, "the disk is full"))
    }
}

impl IndexSink for Full {
    fn upsert(&self, _: &[Item]) -> Result<(), Error> {
        Self::refuses()
    }

    fn remove(&self, _: &ItemSource, _: &[String]) -> Result<(), Error> {
        Self::refuses()
    }

    fn clear(&self, _: &ItemSource) -> Result<(), Error> {
        Self::refuses()
    }
}

#[test]
fn an_index_that_refuses_is_said_as_before() {
    let folder = Folder::new();
    folder.write("a.md", "# A", 0);
    let (host, clock) = (MockHost::new(), Arc::new(SystemClock));
    let connectors = ConnectorHost::new(host, Arc::new(Full), clock, Limits::default()).unwrap();
    connectors.install(&hello_connector()).unwrap();
    let created = connectors.create_instance(HELLO, "default", folder.settings());
    created.unwrap();

    let status = connectors.sync_now(HELLO, "default").unwrap();
    assert_eq!(status.state, ConnectorState::Error);
    let says = status.error.map(|error| error.message);
    let refused = "the index refused the changes: the disk is full";
    assert_eq!(says.as_deref(), Some(refused));

    let kept = connectors.remove_instance(HELLO, "default");
    let says = format!("the index could not drop {HELLO}/default: the disk is full");
    let internal = error(ErrorCode::Internal, &says);
    assert_eq!(kept, Err(AppError::Host(internal)));
}
