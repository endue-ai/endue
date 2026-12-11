//! Acceptance tests of #1100: clipboard.* on desk-sys's `FakeClipboard` (ADR 0480). Reading needs
//! clipboard:read and never reads out a concealed or transient entry; copied files are paths and a
//! picture is a PNG; writing needs clipboard:write and keeps the earlier text for one restore;
//! agents reach none of it directly. Eris's card for `desk.clipboard.read` is tested with the
//! errands (tests/errands.rs). Nothing here touches this computer's clipboard.

mod support;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use desk_bridge::ErrorCode;
use desk_core::Core;
use desk_sys::clipboard::fake::FakeClipboard;
use desk_sys::clipboard::{Clipboard, Marks};
use serde_json::{Value, json};
use support::*;

const APP: &str = "example.clipboard";
const MIRA: &str = "agent:mira";

fn core(home: &Path, clipboard: &Arc<FakeClipboard>) -> Core {
    let init = home.join("init.yaml");
    fs::write(&init, "").unwrap();
    let core = Core::new(roots(home))
        .with_prompter(NeverAsk)
        .with_init_file(init)
        .with_clipboard(Arc::clone(clipboard) as _);
    grant(&core, "desk", manage());
    core
}

fn read_scope() -> Value {
    json!({ "permission": "clipboard:read" })
}

fn write_scope() -> Value {
    json!({ "permission": "clipboard:write" })
}

fn read(core: &Core, caller: &str) -> Result<Value, ErrorCode> {
    let params = json!({ "scope": read_scope() });
    call(core, caller, "clipboard.read", params).map_err(|e| e.code)
}

fn write(core: &Core, caller: &str, text: &str) -> Result<Value, ErrorCode> {
    let params = json!({ "text": text, "scope": write_scope() });
    call(core, caller, "clipboard.write", params).map_err(|e| e.code)
}

fn restore(core: &Core, caller: &str, undo: &Value) -> Result<Value, ErrorCode> {
    let params = json!({ "undo": undo, "scope": write_scope() });
    call(core, caller, "clipboard.restore", params).map_err(|e| e.code)
}

#[test]
fn read_needs_clipboard_read() {
    let home = home("clipboard-read");
    let fake = Arc::new(FakeClipboard::new());
    let core = core(&home, &fake);
    fake.copy("the minutes of Monday", Marks::default());

    assert_eq!(read(&core, APP), Err(ErrorCode::PermissionDenied));
    assert_eq!(fake.reads(), 0);
    grant(&core, APP, read_scope());
    let answer = read(&core, APP).unwrap();
    assert_eq!(
        answer,
        json!({ "kind": "text", "text": "the minutes of Monday" })
    );
    // clipboard:read writes nothing.
    assert_eq!(write(&core, APP, "x"), Err(ErrorCode::PermissionDenied));
}

#[test]
fn a_concealed_or_transient_entry_is_never_read() {
    let home = home("clipboard-private");
    let fake = Arc::new(FakeClipboard::new());
    let core = core(&home, &fake);
    grant(&core, APP, read_scope());
    grant(&core, "desk", read_scope());
    let marks = [
        Marks {
            concealed: true,
            transient: false,
        },
        Marks {
            concealed: false,
            transient: true,
        },
    ];
    for marks in marks {
        fake.copy("hunter2", marks);
        assert_eq!(read(&core, APP).unwrap(), json!({ "kind": "private" }));
        // Not even the desk reads it out.
        assert_eq!(read(&core, "desk").unwrap(), json!({ "kind": "private" }));
    }
    assert_eq!(fake.reads(), 0, "no read reached the contents");
    fake.copy_without_text();
    assert_eq!(read(&core, APP).unwrap(), json!({ "kind": "empty" }));
}

#[test]
fn files_are_paths_and_an_image_is_a_picture() {
    let home = home("clipboard-kinds");
    let fake = Arc::new(FakeClipboard::new());
    let core = core(&home, &fake);
    grant(&core, APP, read_scope());

    let paths = [PathBuf::from("/Users/me/minutes.pdf")];
    fake.copy_files(&paths, Some("minutes.pdf"));
    let answer = read(&core, APP).unwrap();
    assert_eq!(
        answer,
        json!({ "kind": "files", "paths": ["/Users/me/minutes.pdf"] })
    );

    let png = b"\x89PNG\r\n\x1a\nfake".as_slice();
    fake.copy_image(Some(png));
    let answer = read(&core, APP).unwrap();
    assert_eq!(answer["kind"], "image");
    assert_eq!(answer["mediaType"], "image/png");
    let bytes = STANDARD.decode(answer["image"].as_str().unwrap()).unwrap();
    assert_eq!(bytes, png);

    // A bitmap with no PNG, or one past 5 MiB, is an image without the picture.
    fake.copy_image(None);
    assert_eq!(read(&core, APP).unwrap(), json!({ "kind": "image" }));
    fake.copy_image(Some(&vec![0; 5 * 1024 * 1024 + 1]));
    assert_eq!(read(&core, APP).unwrap(), json!({ "kind": "image" }));
}

#[test]
fn write_then_restore_puts_the_earlier_text_back() {
    let home = home("clipboard-write");
    let fake = Arc::new(FakeClipboard::new());
    let core = core(&home, &fake);
    let secret = Marks {
        concealed: true,
        transient: false,
    };
    fake.copy("earlier", secret);

    assert_eq!(write(&core, APP, "x"), Err(ErrorCode::PermissionDenied));
    grant(&core, APP, write_scope());
    let written = write(&core, APP, "git switch -c fix/login").unwrap();
    assert_eq!(
        fake.read_text().unwrap().as_deref(),
        Some("git switch -c fix/login")
    );
    let undo = written["undo"].clone();
    assert!(undo.is_string(), "{written}");

    assert_eq!(
        restore(&core, APP, &undo).unwrap(),
        json!({ "restored": true })
    );
    assert_eq!(fake.read_text().unwrap().as_deref(), Some("earlier"));
    assert_eq!(
        fake.state().unwrap().marks,
        secret,
        "put back with its marks"
    );
    // Once only.
    assert_eq!(restore(&core, APP, &undo), Err(ErrorCode::NotFound));

    // After another copy, a restore changes nothing.
    let undo = write(&core, APP, "second").unwrap()["undo"].clone();
    fake.copy("the person copied this since", Marks::default());
    assert_eq!(restore(&core, APP, &undo), Err(ErrorCode::InvalidValue));
    let text = fake.read_text().unwrap();
    assert_eq!(text.as_deref(), Some("the person copied this since"));

    // Over files or a picture there is no earlier text to put back.
    fake.copy_image(None);
    assert_eq!(write(&core, APP, "third").unwrap(), json!({}));
}

#[test]
fn agents_reach_the_clipboard_only_through_the_desk_commands() {
    let home = home("clipboard-agents");
    let fake = Arc::new(FakeClipboard::new());
    let core = core(&home, &fake);
    fake.copy("anything", Marks::default());
    grant(&core, MIRA, read_scope());
    grant(&core, MIRA, write_scope());
    assert_eq!(read(&core, MIRA), Err(ErrorCode::PermissionDenied));
    assert_eq!(write(&core, MIRA, "x"), Err(ErrorCode::PermissionDenied));
    assert_eq!(fake.reads(), 0);
}

#[test]
fn a_desk_given_no_clipboard_answers_unsupported() {
    let home = home("clipboard-none");
    let init = home.join("init.yaml");
    fs::write(&init, "").unwrap();
    let core = Core::new(roots(&home))
        .with_prompter(NeverAsk)
        .with_init_file(init);
    grant(&core, "desk", read_scope());
    assert_eq!(read(&core, "desk"), Err(ErrorCode::Unsupported));
}
