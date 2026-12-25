//! An official app's folder held against its signed bundle (ADR 0861): every file the landing of
//! the bundle writes (`landed_files`), `app.json` included, is in the folder with those bytes, and
//! the folder holds nothing else but Finder's `.DS_Store`. A link of any kind, a folder no landed
//! file needs (an empty one too) and a name that is not the landed one byte for byte (another case
//! included) fail. What passes is each file's sha256 by its path, which the served-file check holds
//! the disk to.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::{Component, Path};

use desk_update::verify::sha256_hex;

/// The one added file the comparison lets be: macOS Finder's own, in a folder a person looked at.
const FINDER: &str = ".DS_Store";

/// The sha256 of every file of an official app's folder, by its path in the folder.
pub(crate) type Digests = BTreeMap<String, String>;

/// Whether `folder` holds exactly `landed` (path → bytes); the digests of its files when it does,
/// else the first difference found, said for people.
pub(crate) fn compare(
    folder: &Path,
    landed: &BTreeMap<String, Vec<u8>>,
) -> Result<Digests, String> {
    let kind =
        fs::symlink_metadata(folder).map_err(|why| format!("its folder cannot be read: {why}"))?;
    if !kind.is_dir() {
        return Err("its folder is not a folder".to_owned());
    }
    let digests: Digests = landed
        .iter()
        .map(|(path, bytes)| (path.clone(), sha256_hex(bytes)))
        .collect();
    let mut seen = 0usize;
    let mut folders = vec![folder.to_path_buf()];
    while let Some(dir) = folders.pop() {
        let read = fs::read_dir(&dir).map_err(|why| unread(folder, &dir, &why))?;
        for entry in read {
            let entry = entry.map_err(|why| unread(folder, &dir, &why))?;
            let path = entry.path();
            let name = relative(folder, &path)
                .ok_or_else(|| format!("{} has a name that is not text", path.display()))?;
            let kind = entry
                .file_type()
                .map_err(|why| unread(folder, &path, &why))?;
            if kind.is_symlink() {
                return Err(format!(
                    "{name} is a link, which its signed bundle does not have"
                ));
            }
            if kind.is_dir() {
                let prefix = format!("{name}/");
                if !digests.keys().any(|file| file.starts_with(&prefix)) {
                    return Err(format!(
                        "{name}/ is a folder its signed bundle does not have"
                    ));
                }
                folders.push(path);
                continue;
            }
            if !kind.is_file() {
                return Err(format!("{name} is not a file"));
            }
            // What Finder leaves in a folder a person opened: no bundle has it (a dot file), so it
            // is never served, and nothing reads it.
            if entry.file_name() == FINDER {
                continue;
            }
            let Some(expected) = digests.get(&name) else {
                return Err(format!(
                    "{name} was added: its signed bundle does not have it"
                ));
            };
            let bytes = fs::read(&path).map_err(|why| unread(folder, &path, &why))?;
            if sha256_hex(&bytes) != *expected {
                return Err(format!("{name} changed: it is not its signed bundle's"));
            }
            seen += 1;
        }
    }
    if seen != digests.len() {
        let present = |file: &&String| fs::symlink_metadata(folder.join(file.as_str())).is_ok();
        let gone = digests.keys().find(|file| !present(file));
        let gone = gone.map_or("a file", String::as_str);
        return Err(format!("{gone} is missing: its signed bundle has it"));
    }
    Ok(digests)
}

/// `path` under `folder` as a landed path: its steps joined with `/`; none when a step is not
/// text or not a plain name.
pub(crate) fn relative(folder: &Path, path: &Path) -> Option<String> {
    let rest = path.strip_prefix(folder).ok()?;
    let mut parts = Vec::new();
    for part in rest.components() {
        match part {
            Component::Normal(name) => parts.push(name.to_str()?),
            Component::CurDir => {}
            _ => return None,
        }
    }
    Some(parts.join("/"))
}

fn unread(folder: &Path, path: &Path, why: &io::Error) -> String {
    let name = relative(folder, path).unwrap_or_default();
    format!("{name} cannot be read: {why}")
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeMap;
    use std::fs;

    use super::{compare, relative};

    fn landed() -> BTreeMap<String, Vec<u8>> {
        BTreeMap::from([
            ("app.json".to_owned(), b"{}".to_vec()),
            ("ui/index.html".to_owned(), b"<p>a</p>".to_vec()),
        ])
    }

    fn folder(tag: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("desk-official-folder-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("ui")).unwrap();
        fs::write(dir.join("app.json"), "{}").unwrap();
        fs::write(dir.join("ui/index.html"), "<p>a</p>").unwrap();
        dir
    }

    #[test]
    fn a_folder_passes_only_as_landed() {
        let dir = folder("same");
        assert_eq!(compare(&dir, &landed()).unwrap().len(), 2);
        fs::rename(dir.join("ui/index.html"), dir.join("ui/Index.html")).unwrap();
        assert!(
            compare(&dir, &landed())
                .unwrap_err()
                .contains("ui/Index.html")
        );
        fs::rename(dir.join("ui/Index.html"), dir.join("ui/index.html")).unwrap();
        fs::create_dir(dir.join("ui/empty")).unwrap();
        assert!(compare(&dir, &landed()).unwrap_err().contains("ui/empty/"));
        fs::remove_dir(dir.join("ui/empty")).unwrap();
        fs::remove_file(dir.join("app.json")).unwrap();
        assert!(
            compare(&dir, &landed())
                .unwrap_err()
                .contains("app.json is missing")
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn finders_own_file_is_let_be_and_nothing_else_added_is() {
        let dir = folder("finder");
        fs::write(dir.join(".DS_Store"), "x").unwrap();
        fs::write(dir.join("ui/.DS_Store"), "x").unwrap();
        let digests = compare(&dir, &landed()).unwrap();
        assert!(!digests.contains_key(".DS_Store") && digests.len() == 2);
        fs::write(dir.join(".hidden"), "x").unwrap();
        assert!(compare(&dir, &landed()).unwrap_err().contains(".hidden"));
        fs::remove_file(dir.join(".hidden")).unwrap();
        fs::remove_file(dir.join("ui/.DS_Store")).unwrap();
        fs::create_dir(dir.join("ui/.DS_Store")).unwrap();
        assert!(compare(&dir, &landed()).is_err(), "a folder of that name");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_path_is_its_steps_with_slashes() {
        let dir = std::path::Path::new("/a");
        assert_eq!(
            relative(dir, &dir.join("ui/./x.js")).as_deref(),
            Some("ui/x.js")
        );
        assert_eq!(relative(dir, std::path::Path::new("/b/x")), None);
    }
}
