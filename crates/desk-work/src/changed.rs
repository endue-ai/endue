//! Which files of the folder a program changed: how they stood before it ran and after. Only what
//! `.gitignore` keeps is looked at, by size and time, so a build's own output is not the news.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::SystemTime;

use crate::folder::Folder;
use crate::walk::walk;

/// The most files looked at; a larger folder is not compared.
const MOST: usize = 50_000;

/// How the folder's files stood at one moment.
#[derive(Debug, Clone, Default)]
pub struct Sight(BTreeMap<PathBuf, Mark>);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Mark {
    size: u64,
    changed: Option<SystemTime>,
    /// Told apart from a file put in its place with the same size and time.
    inode: u64,
}

/// What became of a file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Fate {
    Added,
    Changed,
    Deleted,
}

impl Sight {
    /// How `folder` stands now, or none when it holds too many files to compare or `halted` says to
    /// stop.
    pub fn of(folder: &Folder, halted: &(dyn Fn() -> bool + Sync)) -> Option<Self> {
        let walked = walk(folder.root(), false, halted);
        if walked.more || walked.files.len() > MOST {
            return None;
        }
        let marks = walked.files.into_iter().filter_map(|file| {
            let meta = std::fs::symlink_metadata(&file.path).ok()?;
            let mark = Mark {
                size: meta.len(),
                changed: meta.modified().ok(),
                inode: inode(&meta),
            };
            Some((file.path, mark))
        });
        Some(Self(marks.collect()))
    }

    /// What became of the files between this and `after`, by their paths from the folder.
    pub fn until(&self, after: &Self, folder: &Folder) -> Vec<(String, Fate)> {
        let mut fates: Vec<(String, Fate)> = Vec::new();
        for (path, mark) in &after.0 {
            match self.0.get(path) {
                None => fates.push((folder.shown(path), Fate::Added)),
                Some(before) if before != mark => {
                    fates.push((folder.shown(path), Fate::Changed));
                }
                Some(_) => {}
            }
        }
        let gone = self.0.keys().filter(|path| !after.0.contains_key(*path));
        fates.extend(gone.map(|path| (folder.shown(path), Fate::Deleted)));
        fates.sort();
        fates
    }
}

#[cfg(unix)]
fn inode(meta: &std::fs::Metadata) -> u64 {
    std::os::unix::fs::MetadataExt::ino(meta)
}

#[cfg(not(unix))]
fn inode(_: &std::fs::Metadata) -> u64 {
    0
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    #[test]
    fn files_added_changed_and_deleted_are_told_and_builds_are_not() {
        let dir = tempfile::tempdir().unwrap();
        let put = |path: &str, text: &str| {
            let path = dir.path().join(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        };
        fs::create_dir(dir.path().join(".git")).unwrap();
        put(".gitignore", "target\n");
        put("src/a.rs", "a");
        put("src/b.rs", "b");
        put("한글.txt", "가");
        let folder = Folder::open(dir.path(), dir.path()).unwrap();
        let halted = || false;
        let before = Sight::of(&folder, &halted).unwrap();
        assert!(before.until(&before, &folder).is_empty());
        put("src/a.rs", "aa");
        put("src/new.rs", "n");
        put("target/debug/out", "x");
        put(".git/index", "x");
        fs::remove_file(dir.path().join("src/b.rs")).unwrap();
        // The same size at once: a file put in its place is another one.
        fs::write(dir.path().join("next"), "나").unwrap();
        fs::rename(dir.path().join("next"), dir.path().join("한글.txt")).unwrap();
        let after = Sight::of(&folder, &halted).unwrap();
        assert_eq!(
            before.until(&after, &folder),
            [
                ("src/a.rs".to_owned(), Fate::Changed),
                ("src/b.rs".to_owned(), Fate::Deleted),
                ("src/new.rs".to_owned(), Fate::Added),
                ("한글.txt".to_owned(), Fate::Changed),
            ]
        );
        assert!(Sight::of(&folder, &|| true).is_none());
    }
}
