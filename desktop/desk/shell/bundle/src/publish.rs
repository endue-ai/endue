//! Putting the finished app in place of the one before it, and of nothing else.

use std::path::Path;
use std::{fs, io};

use rustix::fs::{CWD, RenameFlags, renameat_with};
use serde::Deserialize;

use crate::layout::PROGRAM;

/// Put `staged` at `destination` in one step, unless another app than a development build of
/// `identifier` is there.
pub fn publish(out: &Path, staged: &Path, destination: &Path, identifier: &str) -> io::Result<()> {
    let directory = fs::File::open(out)?;
    directory.lock()?;
    let flags = match fs::symlink_metadata(destination) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => RenameFlags::NOREPLACE,
        Err(e) => return Err(e),
        Ok(metadata) if metadata.is_dir() && development_bundle(destination, identifier)? => {
            RenameFlags::EXCHANGE
        }
        Ok(_) => {
            return Err(io::Error::new(
                io::ErrorKind::AlreadyExists,
                "another app occupies the build destination",
            ));
        }
    };
    // A running app keeps its executable. The previous bundle goes away with the staging directory.
    renameat_with(CWD, staged, CWD, destination, flags)?;
    Ok(())
}

fn development_bundle(path: &Path, identifier: &str) -> io::Result<bool> {
    let resources = path.join("Contents/Resources");
    let previous = previous_app_directory()?;
    if !resources.join("apps").is_symlink()
        && !fs::read_link(resources.join(&previous)).is_ok_and(|target| target.ends_with(&previous))
    {
        return Ok(false);
    }
    let info = plist::Value::from_file(path.join("Contents/Info.plist")).ok();
    let dict = info.as_ref().and_then(plist::Value::as_dictionary);
    let field = |key: &str| dict?.get(key)?.as_string();
    Ok(field("CFBundleIdentifier") == Some(identifier)
        && field("CFBundleExecutable") == Some(PROGRAM))
}

/// The folder of the built-in apps in a bundle made before they were called apps.
fn previous_app_directory() -> io::Result<String> {
    #[derive(Deserialize)]
    struct Earlier {
        many: String,
    }
    let earlier: Earlier = serde_json::from_str(include_str!(
        "../../../../../specs/init/migrations/app-names-v0.json"
    ))?;
    Ok(earlier.many)
}

#[cfg(test)]
mod tests {
    use std::os::unix::fs::symlink;

    use super::*;

    #[test]
    fn the_previous_development_bundle_is_recognized_after_its_source_folder_moves() {
        let out = tempfile::tempdir().unwrap();
        let contents = out.path().join("Contents");
        let resources = contents.join("Resources");
        fs::create_dir_all(&resources).unwrap();
        let id = "ai.endue.desktop";
        let mut info = plist::Dictionary::new();
        info.insert("CFBundleIdentifier".into(), id.into());
        info.insert("CFBundleExecutable".into(), "endue-desk".into());
        plist::to_file_xml(contents.join("Info.plist"), &info).unwrap();
        let previous = previous_app_directory().unwrap();
        let link = resources.join(&previous);
        symlink(Path::new("../../..").join(&previous), &link).unwrap();
        assert!(development_bundle(out.path(), id).unwrap());
        assert!(!development_bundle(out.path(), "other.app").unwrap());
        fs::remove_file(&link).unwrap();
        symlink("../../../personal-files", &link).unwrap();
        assert!(!development_bundle(out.path(), id).unwrap());
    }

    #[test]
    fn publishing_replaces_the_development_app_and_preserves_other_apps() {
        let out = tempfile::tempdir().unwrap();
        let destination = out.path().join("endue.app");
        let staged = out.path().join("staged.app");
        let identifier = "ai.endue.desktop";
        fs::create_dir_all(staged.join("Contents/Resources")).unwrap();
        fs::create_dir(out.path().join("apps")).unwrap();
        symlink("../../../apps", staged.join("Contents/Resources/apps")).unwrap();
        let mut info = plist::Dictionary::new();
        info.insert("CFBundleIdentifier".into(), identifier.into());
        info.insert("CFBundleExecutable".into(), "endue-desk".into());
        plist::to_file_xml(staged.join("Contents/Info.plist"), &info).unwrap();
        publish(out.path(), &staged, &destination, identifier).unwrap();

        fs::create_dir(&staged).unwrap();
        fs::write(staged.join("fixture"), b"endue").unwrap();
        publish(out.path(), &staged, &destination, identifier).unwrap();
        assert_eq!(fs::read(destination.join("fixture")).unwrap(), b"endue");
        assert!(staged.join("Contents/Info.plist").is_file());

        let error = publish(out.path(), &staged, &destination, identifier).unwrap_err();
        assert_eq!(error.kind(), io::ErrorKind::AlreadyExists);
        assert_eq!(fs::read(destination.join("fixture")).unwrap(), b"endue");
    }
}
