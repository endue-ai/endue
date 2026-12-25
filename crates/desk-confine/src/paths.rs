//! Paths as the system sees them, for the rules of a profile: links followed, and the places a denied
//! or kept path is reached through, none of which may be moved from under its rule.

use std::collections::{BTreeSet, HashSet};
use std::path::{Path, PathBuf};

/// The most links followed one after the other, as the system's own limit.
const MOST_LINKS: usize = 32;

/// The path as the system sees it, when it exists; as given otherwise.
pub(crate) fn real(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| path.to_path_buf())
}

/// `real`, and for a path not made yet its folder as the system sees it: a kept file that does not
/// exist stays kept when its folder is reached through a link (`~/.claude` kept in dotfiles).
pub(crate) fn kept_real(path: &Path) -> PathBuf {
    path.canonicalize().unwrap_or_else(|_| place(path))
}

/// Where `path` itself is, its folder as the system sees it: for a link the link, not what it names.
fn place(path: &Path) -> PathBuf {
    match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) => real(parent).join(name),
        _ => path.to_path_buf(),
    }
}

/// What must stay where it is for a rule on `paths` to hold: every folder above each, and every link
/// on the way to it, itself one or not. Not the root.
pub(crate) fn above<'a>(paths: impl IntoIterator<Item = &'a PathBuf>) -> BTreeSet<PathBuf> {
    let mut found = BTreeSet::new();
    let mut seen = HashSet::new();
    for path in paths {
        if let Some(folder) = path.parent() {
            way(folder, &mut found, &mut seen, 0);
        }
        link(path, &mut found, &mut seen, 0);
    }
    found
}

/// `folder` and the folders above it.
fn way(folder: &Path, found: &mut BTreeSet<PathBuf>, seen: &mut HashSet<PathBuf>, links: usize) {
    for folder in folder.ancestors() {
        if folder.parent().is_none() || !seen.insert(folder.to_path_buf()) {
            break;
        }
        if !link(folder, found, seen, links) {
            found.insert(place(folder));
        }
    }
}

/// Whether `path` is a link; then it stays, and so does the way to what it names.
fn link(
    path: &Path,
    found: &mut BTreeSet<PathBuf>,
    seen: &mut HashSet<PathBuf>,
    links: usize,
) -> bool {
    let at = place(path);
    let Ok(named) = at.read_link() else {
        return false;
    };
    let to = at.parent().unwrap_or(&at).join(named);
    found.insert(at);
    if links < MOST_LINKS {
        way(&to, found, seen, links + 1);
    }
    true
}

#[cfg(all(test, unix))]
mod tests {
    use std::fs;
    use std::os::unix::fs::symlink;

    use super::*;

    fn folder(tag: &str) -> PathBuf {
        let name = format!("desk-confine-paths-{tag}-{}", std::process::id());
        let dir = std::env::temp_dir().join(name);
        fs::create_dir_all(&dir).unwrap();
        real(&dir)
    }

    #[test]
    fn a_path_reached_through_links_is_held_at_each_of_them() {
        let dir = folder("links");
        fs::create_dir_all(dir.join("dots/agent")).unwrap();
        fs::write(dir.join("dots/agent/there.json"), "{}").unwrap();
        // A folder kept in dotfiles, named through a second link, and a file linked on its own.
        symlink("dots/agent", dir.join("second")).unwrap();
        symlink(dir.join("second"), dir.join("home")).unwrap();
        symlink("there.json", dir.join("dots/agent/settings.json")).unwrap();
        let settings = dir.join("home/settings.json");
        assert_eq!(kept_real(&settings), dir.join("dots/agent/there.json"));
        assert_eq!(
            kept_real(&dir.join("home/new.json")),
            dir.join("dots/agent/new.json")
        );
        let held = above([&settings]);
        for place in [
            "home",
            "second",
            "dots",
            "dots/agent",
            "dots/agent/settings.json",
        ] {
            assert!(held.contains(&dir.join(place)), "{place}: {held:?}");
        }
        assert!(held.contains(&dir));
        assert!(!held.contains(Path::new("/")));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn links_in_a_circle_end() {
        let dir = folder("circle");
        symlink("b", dir.join("a")).unwrap();
        symlink("a", dir.join("b")).unwrap();
        let held = above([&dir.join("a/settings.json")]);
        assert!(held.contains(&dir.join("a")) && held.contains(&dir.join("b")));
        fs::remove_dir_all(dir).unwrap();
    }
}
