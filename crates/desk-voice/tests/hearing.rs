//! Acceptance tests of #1126 and #1181 for Eris's hearing model (ADR 0492, ADR 0546): whisper.cpp's
//! multilingual small model at a fixed Hugging Face revision, asked for only where the system has
//! no recogniser of its own, approved only after a yes and a whole, verified download, laid out
//! where the desk's recogniser (`desk_sys::speech::local`) reads it, and removed with its yes. No
//! test reaches the network.

use std::fs;
use std::path::Path;

use desk_sys::speech::local::approved;
use desk_voice::Voice;

const REVISION: &str = "f281eb45af861ab5e5297d23694b7d46e090c02c";
const FILE: &str = "ggml-small-q5_1.bin";
const SIZE: u64 = 190_085_487;

fn status(voice: &Voice) -> serde_json::Value {
    serde_json::to_value(voice.status()).unwrap()
}

/// The download as it ends: the model whole (sparse here) and the verified manifest beside it.
fn downloaded(root: &Path) {
    let dir = root.join(REVISION);
    fs::create_dir_all(&dir).unwrap();
    fs::File::create(dir.join(FILE))
        .unwrap()
        .set_len(SIZE)
        .unwrap();
    let manifest = serde_json::json!({
        "revision": REVISION,
        "files": [{
            "name": FILE,
            "size": SIZE,
            "hash": "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",
        }],
    });
    fs::write(dir.join("verified.json"), manifest.to_string()).unwrap();
}

#[test]
fn the_hearing_model_is_a_fixed_release_asked_for_where_the_system_has_no_recogniser() {
    let dir = tempfile::tempdir().unwrap();
    let hearing = Voice::hearing(dir.path().into());
    let now = status(&hearing);
    assert_eq!(now["version"], REVISION);
    assert_eq!(now["size"], SIZE);
    assert_eq!(now["received"], 0);
    assert_eq!(now["phase"], "idle");
    // macOS hears with its own on-device recogniser and is never asked.
    assert_eq!(now["ask"], cfg!(not(target_os = "macos")));
    assert!(hearing.approved_model().is_none());
    // Asking for it downloads nothing before a yes.
    hearing.prepare(true);
    assert_eq!(status(&hearing)["phase"], "idle");
    assert!(!dir.path().join(format!("{REVISION}.partial")).exists());
}

#[test]
fn only_a_yes_and_a_whole_download_let_the_recogniser_hear() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    let hearing = Voice::hearing(root.clone());
    // A yes, before the model is here.
    hearing.choose(REVISION, Some(true), None).unwrap();
    hearing.close();
    assert!(hearing.approved_model().is_none());
    assert_eq!(approved(&root), None);
    // The model came whole: the next start finds it ready, and both sides agree.
    downloaded(&root);
    let hearing = Voice::hearing(root.clone());
    assert_eq!(status(&hearing)["phase"], "ready");
    assert_eq!(hearing.approved_model(), Some(root.join(REVISION)));
    assert_eq!(approved(&root), Some(root.join(REVISION).join(FILE)));
    // Taken back, nothing hears, though the file stays.
    hearing.choose(REVISION, Some(false), None).unwrap();
    assert!(hearing.approved_model().is_none());
    assert_eq!(approved(&root), None);
    assert!(root.join(REVISION).join(FILE).is_file());
}

#[test]
fn removing_the_model_takes_its_files_and_its_yes() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().to_path_buf();
    let hearing = Voice::hearing(root.clone());
    hearing.choose(REVISION, Some(true), None).unwrap();
    hearing.close();
    downloaded(&root);
    // A download of another start, cut short.
    let partial = root.join(format!("{REVISION}.partial"));
    fs::create_dir_all(&partial).unwrap();
    fs::write(partial.join(FILE), b"part").unwrap();
    let hearing = Voice::hearing(root.clone());
    assert_eq!(status(&hearing)["phase"], "ready");
    hearing.remove().unwrap();
    let now = status(&hearing);
    assert_eq!(now["phase"], "idle");
    assert_eq!(now["received"], 0);
    assert_eq!(now["local"], false);
    // The question was answered: only Settings downloads it again.
    assert_eq!(now["ask"], false);
    assert!(hearing.approved_model().is_none());
    assert_eq!(approved(&root), None);
    assert!(!root.join(REVISION).exists());
    assert!(!partial.exists());
    // The next start finds nothing to hear with, and nothing to ask.
    let again = status(&Voice::hearing(root.clone()));
    assert_eq!((again["phase"].clone(), again["ask"].clone()), ("idle".into(), false.into()));
}
