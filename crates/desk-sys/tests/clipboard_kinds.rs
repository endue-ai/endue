//! What is on the clipboard besides text (ED-06): copied files and pictures, through
//! `FakeClipboard`. `state` says which kinds are there without reading them; each read answers its
//! own kind only.

use std::path::PathBuf;

use desk_sys::ErrorCode;
use desk_sys::clipboard::fake::FakeClipboard;
use desk_sys::clipboard::{Clipboard, Marks, Picture};

const PNG: &[u8] = b"\x89PNG\r\n\x1a\nfake";

#[test]
fn the_fake_holds_text_files_or_an_image() {
    let fake = FakeClipboard::new();
    let paths = vec![
        PathBuf::from("/Users/me/Documents/minutes.pdf"),
        PathBuf::from("/Users/me/Pictures/plan.png"),
    ];

    fake.copy_files(&paths, Some("minutes.pdf\nplan.png"));
    let state = fake.state().unwrap();
    assert!(state.has_files && state.has_text && !state.has_image);
    assert_eq!(fake.reads(), 0, "state reads no contents");
    assert_eq!(fake.read_files().unwrap(), Some(paths));
    assert_eq!(fake.read_image().unwrap(), None);

    fake.copy_image(Some(PNG));
    let state = fake.state().unwrap();
    assert!(state.has_image && !state.has_files && !state.has_text);
    let picture = fake.read_image().unwrap();
    assert_eq!(
        picture,
        Some(Picture {
            png: Some(PNG.to_vec())
        })
    );
    assert_eq!(fake.read_files().unwrap(), None);
    assert_eq!(fake.read_text().unwrap(), None);

    // A bitmap the desk cannot turn into a PNG is still a picture.
    fake.copy_image(None);
    assert_eq!(fake.read_image().unwrap(), Some(Picture { png: None }));

    fake.copy("echo hi", Marks::default());
    let state = fake.state().unwrap();
    assert!(state.has_text && !state.has_files && !state.has_image);
    assert_eq!(fake.read_files().unwrap(), None);
    assert_eq!(fake.read_image().unwrap(), None);
}

#[test]
fn a_desk_write_replaces_files_and_pictures() {
    let fake = FakeClipboard::new();
    fake.copy_image(Some(PNG));
    fake.write_text("copied by the desk", Marks::default())
        .unwrap();
    let state = fake.state().unwrap();
    assert!(state.has_text && !state.has_image && !state.has_files);
}

#[test]
fn a_saved_clipboard_comes_back_whole_after_the_desks_own_write() {
    let fake = FakeClipboard::new();
    let private = Marks {
        concealed: true,
        transient: false,
    };
    let paths = vec![PathBuf::from("/tmp/회의록 최종.pdf")];

    fake.copy_files(&paths, Some("회의록 최종.pdf"));
    let files = fake.save().unwrap();
    fake.write_text("passing", private).unwrap();
    let wrote = fake.state().unwrap().count;
    fake.restore(files).unwrap();
    let state = fake.state().unwrap();
    assert!(state.has_files && state.has_text && !state.marks.concealed);
    assert_ne!(state.count, wrote, "putting back is a change like any copy");
    assert_eq!(fake.read_files().unwrap(), Some(paths));

    // A password stays a password, and an empty clipboard ends empty.
    fake.copy("pa55", private);
    let password = fake.save().unwrap();
    assert!(!format!("{password:?}").contains("pa55"));
    fake.write_text("passing", Marks::default()).unwrap();
    fake.restore(password).unwrap();
    assert_eq!(fake.state().unwrap().marks, private);
    assert_eq!(fake.read_text().unwrap().as_deref(), Some("pa55"));

    let empty = FakeClipboard::new();
    let nothing = empty.save().unwrap();
    empty.write_text("passing", Marks::default()).unwrap();
    empty.restore(nothing).unwrap();
    assert!(!empty.state().unwrap().has_text);
}

#[test]
fn what_cannot_be_put_back_whole_is_not_saved() {
    let fake = FakeClipboard::new();
    fake.copy("still here", Marks::default());
    fake.refuse_save();
    assert_eq!(fake.save().unwrap_err().code, ErrorCode::Unsupported);
    assert_eq!(fake.read_text().unwrap().as_deref(), Some("still here"));
}
