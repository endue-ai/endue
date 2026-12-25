//! What a build carried, read back for the start of its version (#1837, ADR 0864): only the names
//! `desk_update::carry` defines, none through a link, none past its bound, and removed without
//! touching anything else in the build's folder.

use std::fs;
use std::io::ErrorKind;
use std::path::PathBuf;

use desk_update::carry::{APPS, Carried, HELD, LIST, LIST_PLACE, LIST_SIGNATURE, MAX_HELD};

fn updates(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("desk-carried-{tag}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

/// A build's folder of 0.2.0 holding the list, its signature and place, `held.json` and one bundle.
fn laid_out(tag: &str) -> (PathBuf, PathBuf) {
    let updates = updates(tag);
    let folder = updates.join("0.2.0");
    fs::create_dir_all(folder.join(APPS)).unwrap();
    fs::write(folder.join(LIST), b"{}").unwrap();
    fs::write(folder.join(LIST_SIGNATURE), "sig").unwrap();
    fs::write(folder.join(LIST_PLACE), "https://example.test/release.json").unwrap();
    let held = r#"{ "version": "0.2.0", "apps": [{ "id": "endue.x", "permissions": [] }] }"#;
    fs::write(folder.join(HELD), held).unwrap();
    fs::write(folder.join(APPS).join("endue.x-ab.desk-app"), b"12345").unwrap();
    (updates, folder)
}

#[test]
fn the_carried_files_read_back() {
    let (updates, _) = laid_out("read");
    let carried = Carried::at(&updates, "0.2.0").unwrap().unwrap();
    let list = carried.list().unwrap();
    assert_eq!(list.bytes, b"{}");
    assert_eq!(list.signature, "sig");
    assert_eq!(list.url, "https://example.test/release.json");
    let held = carried.held().unwrap();
    assert_eq!(
        (held.version.as_str(), held.apps[0].id.as_str()),
        ("0.2.0", "endue.x")
    );
    assert_eq!(carried.bundles().unwrap(), ["endue.x-ab.desk-app"]);
    assert_eq!(carried.bundle("endue.x-ab.desk-app", 5).unwrap(), b"12345");
}

#[test]
fn another_version_or_an_empty_folder_carries_nothing() {
    let (updates, _) = laid_out("none");
    assert!(Carried::at(&updates, "0.3.0").unwrap().is_none());
    fs::create_dir_all(updates.join("0.4.0")).unwrap();
    fs::write(updates.join("0.4.0/staged.bin"), b"x").unwrap();
    assert!(Carried::at(&updates, "0.4.0").unwrap().is_none());
    for version in ["../0.2.0", "0.2.0/apps", ""] {
        let err = Carried::at(&updates, version).err().unwrap();
        assert_eq!(err.kind(), ErrorKind::InvalidData, "{version}");
    }
}

#[test]
fn a_file_past_its_bound_is_refused_unread() {
    let (updates, folder) = laid_out("bound");
    let carried = Carried::at(&updates, "0.2.0").unwrap().unwrap();
    let err = carried.bundle("endue.x-ab.desk-app", 4).unwrap_err();
    assert_eq!(err.kind(), ErrorKind::InvalidData);
    let big = vec![b' '; usize::try_from(MAX_HELD).unwrap() + 1];
    fs::write(folder.join(HELD), big).unwrap();
    assert_eq!(carried.held().unwrap_err().kind(), ErrorKind::InvalidData);
    for name in ["../release.json", "a/b", ""] {
        let err = carried.bundle(name, 100).unwrap_err();
        assert_eq!(err.kind(), ErrorKind::InvalidData, "{name}");
    }
}

#[cfg(unix)]
#[test]
fn no_carried_file_is_read_through_a_link() {
    use std::os::unix::fs::symlink;
    let (updates, folder) = laid_out("links");
    let outside = updates.join("outside.desk-app");
    fs::write(&outside, b"12345").unwrap();
    symlink(&outside, folder.join(APPS).join("endue.y-cd.desk-app")).unwrap();
    let carried = Carried::at(&updates, "0.2.0").unwrap().unwrap();
    let err = carried.bundle("endue.y-cd.desk-app", 5).unwrap_err();
    assert_eq!(err.kind(), ErrorKind::InvalidData);
    fs::remove_file(folder.join(LIST)).unwrap();
    symlink(&outside, folder.join(LIST)).unwrap();
    assert_eq!(carried.list().unwrap_err().kind(), ErrorKind::InvalidData);
    // A linked apps folder, or a linked build's folder, is refused whole.
    let elsewhere = updates.join("elsewhere");
    fs::create_dir_all(&elsewhere).unwrap();
    fs::remove_dir_all(folder.join(APPS)).unwrap();
    symlink(&elsewhere, folder.join(APPS)).unwrap();
    assert_eq!(
        carried.bundles().unwrap_err().kind(),
        ErrorKind::InvalidData
    );
    symlink(&folder, updates.join("0.5.0")).unwrap();
    let err = Carried::at(&updates, "0.5.0").err().unwrap();
    assert_eq!(err.kind(), ErrorKind::InvalidData);
    // Removing takes the links, never what they point at.
    carried.remove().unwrap();
    assert!(outside.is_file() && elsewhere.is_dir());
}

#[test]
fn removing_takes_the_carried_files_and_nothing_else() {
    let (updates, folder) = laid_out("remove");
    fs::write(folder.join("staged-note"), b"not carried").unwrap();
    let carried = Carried::at(&updates, "0.2.0").unwrap().unwrap();
    carried.remove().unwrap();
    let left: Vec<String> = fs::read_dir(&folder)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(left, ["staged-note"]);
    fs::remove_file(folder.join("staged-note")).unwrap();
    let again = Carried::at(&updates, "0.2.0").unwrap();
    assert!(again.is_none());
    // Once empty, the folder goes with the carried files.
    let (updates, folder) = laid_out("remove-all");
    Carried::at(&updates, "0.2.0")
        .unwrap()
        .unwrap()
        .remove()
        .unwrap();
    assert!(!folder.exists());
}
