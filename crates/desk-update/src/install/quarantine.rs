//! An update's files can carry macOS's quarantine mark: a desk from before ADR 0844 has
//! `LSFileQuarantineEnabled` in its Info.plist, as in Chromium's, and macOS marks every file it
//! writes, an update it unpacks too. Gatekeeper would then hold the new app's first start for an
//! answer from the person (with the screen locked, for ever). The update was checked against the
//! updater key before it was unpacked, so its files lose the mark before the swap, and the swap is
//! refused while the executable keeps it.

use std::path::Path;

use crate::error::UpdateError;

/// The attribute macOS quarantines files with.
#[cfg(target_os = "macos")]
const ATTRIBUTE: &str = "com.apple.quarantine";

/// Take the quarantine mark off everything under `root`, links not followed; refused when
/// `executable` still carries it afterwards.
#[cfg(target_os = "macos")]
pub fn lift(root: &Path, executable: &Path) -> Result<(), UpdateError> {
    clear(root);
    match xattr::get(executable, ATTRIBUTE) {
        Ok(None) => Ok(()),
        Ok(Some(_)) => Err(UpdateError::Refused(format!(
            "the update stays quarantined: {} keeps {ATTRIBUTE}",
            executable.display()
        ))),
        Err(e) => Err(UpdateError::Disk(format!(
            "the update's quarantine cannot be read: {e}"
        ))),
    }
}

#[cfg(target_os = "macos")]
fn clear(path: &Path) {
    // Absent is the usual answer; a failure shows in the executable's check.
    let _ = xattr::remove(path, ATTRIBUTE);
    let folder = std::fs::symlink_metadata(path).is_ok_and(|m| m.is_dir());
    if folder && let Ok(entries) = std::fs::read_dir(path) {
        for entry in entries.flatten() {
            clear(&entry.path());
        }
    }
}

/// Elsewhere nothing is quarantined.
#[cfg(not(target_os = "macos"))]
pub fn lift(_root: &Path, _executable: &Path) -> Result<(), UpdateError> {
    Ok(())
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::{ATTRIBUTE, lift};
    use crate::error::UpdateError;
    use std::fs;
    use std::process::Command;

    #[test]
    fn a_checked_update_loses_the_quarantine_mark_on_every_file() {
        let root = std::env::temp_dir().join(format!("desk-quarantine-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let macos = root.join("endue.app/Contents/MacOS");
        fs::create_dir_all(&macos).unwrap();
        let program = macos.join("endue-desk");
        fs::write(&program, b"endue").unwrap();
        let mark = b"0081;6af2cbd5;endue;";
        for path in [&root, &macos, &program] {
            xattr::set(path, ATTRIBUTE, mark).unwrap();
        }
        lift(&root, &program).unwrap();
        for path in [&root, &macos, &program] {
            assert_eq!(
                xattr::get(path, ATTRIBUTE).unwrap(),
                None,
                "{}",
                path.display()
            );
        }
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn a_mark_that_stays_is_a_refusal_and_one_that_cannot_be_read_the_disk() {
        let name = format!("desk-quarantine-stays-{}", std::process::id());
        let program = std::env::temp_dir().join(name);
        fs::write(&program, b"endue").unwrap();
        xattr::set(&program, ATTRIBUTE, b"0081;6af2cbd5;endue;").unwrap();
        let flags = |flag: &str| {
            let mut chflags = Command::new("/usr/bin/chflags");
            let done = chflags.arg(flag).arg(&program).status().unwrap();
            assert!(done.success(), "{flag}");
        };
        // Nothing about a locked file can be changed, its attributes neither.
        flags("uchg");
        let stays = lift(&program, &program);
        flags("nouchg");
        fs::remove_file(&program).unwrap();
        let UpdateError::Refused(why) = stays.unwrap_err() else {
            panic!("not a refusal");
        };
        assert!(why.starts_with("the update stays quarantined: "), "{why}");
        let UpdateError::Disk(why) = lift(&program, &program).unwrap_err() else {
            panic!("not the disk");
        };
        assert!(
            why.starts_with("the update's quarantine cannot be read: "),
            "{why}"
        );
    }
}
