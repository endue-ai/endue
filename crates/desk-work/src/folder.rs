//! The folder work happens in, and where a path a caller names lies in it. A path is taken from the
//! folder unless it is absolute or starts at `~`; `..` is folded away first, then the links on the way
//! are followed, and both the path as written and the place it really leads to must be in the folder.

use std::path::{Component, Path, PathBuf};

/// A folder, as it is on the disk: its links followed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Folder {
    root: PathBuf,
    /// The folder as it was named, for a path given under that name.
    named: PathBuf,
    home: PathBuf,
}

/// A path in the folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Place {
    /// Where it is on the disk, the folder's links followed and its own not.
    pub path: PathBuf,
    /// The same from the folder, with `/`; `.` for the folder itself.
    pub shown: String,
}

/// A path that is not in the folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outside {
    /// It names a place elsewhere.
    Elsewhere(String),
    /// It is in the folder by name, but a link on the way leads elsewhere.
    Through(String),
}

impl std::fmt::Display for Outside {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Elsewhere(path) => write!(f, "{path} is outside the folder"),
            Self::Through(path) => write!(f, "{path} leads out of the folder through a link"),
        }
    }
}

impl Folder {
    /// The folder at `path` (absolute), and the home folder `~` stands for. None when it is no folder.
    pub fn open(path: &Path, home: &Path) -> Option<Self> {
        let root = path.canonicalize().ok().filter(|root| root.is_dir())?;
        Some(Self {
            root,
            named: lexical(path),
            home: home.to_path_buf(),
        })
    }

    /// The folder on the disk, its links followed.
    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Where `path` is in the folder, whether or not there is anything there yet.
    pub fn place(&self, path: &str) -> Result<Place, Outside> {
        let elsewhere = || Outside::Elsewhere(path.to_owned());
        let given = path.trim();
        let asked = match given.strip_prefix('~') {
            Some("") => self.home.clone(),
            Some(rest) if rest.starts_with(['/', '\\']) => self.home.join(&rest[1..]),
            _ => PathBuf::from(given),
        };
        let asked = if asked.is_absolute() {
            lexical(&asked)
        } else {
            lexical(&self.root.join(asked))
        };
        let inside = [&self.root, &self.named]
            .into_iter()
            .find_map(|base| asked.strip_prefix(base).ok())
            .map(Path::to_path_buf)
            // The same folder by another name (a link above it, `/tmp` and `/private/tmp`).
            .or_else(|| {
                real(&asked)
                    .strip_prefix(&self.root)
                    .ok()
                    .map(Path::to_path_buf)
            })
            .ok_or_else(elsewhere)?;
        let path_there = self.root.join(&inside);
        if !real(&path_there).starts_with(&self.root) {
            return Err(Outside::Through(path.to_owned()));
        }
        Ok(Place {
            shown: self.shown(&path_there),
            path: path_there,
        })
    }

    /// `path` from the folder, with `/`; `.` for the folder itself, the whole path for one elsewhere.
    pub fn shown(&self, path: &Path) -> String {
        let Ok(rest) = path.strip_prefix(&self.root) else {
            return path.to_string_lossy().into_owned();
        };
        let parts: Vec<_> = rest
            .components()
            .map(|part| part.as_os_str().to_string_lossy())
            .collect();
        if parts.is_empty() {
            ".".to_owned()
        } else {
            parts.join("/")
        }
    }
}

/// Where `path` is on the disk: its deepest part that exists, with its links followed, and the rest
/// of the path after it as written. A link to nothing is where it points: a file written through it
/// would come to be there.
pub fn real(path: &Path) -> PathBuf {
    follow(path, HOPS)
}

/// How many links to nothing are followed before a path is taken as going in circles.
const HOPS: usize = 40;

fn follow(path: &Path, hops: usize) -> PathBuf {
    let mut existing = path.to_path_buf();
    let mut rest = Vec::new();
    loop {
        let after = |found: PathBuf, rest: Vec<std::ffi::OsString>| {
            rest.into_iter().rev().fold(found, |mut at, part| {
                at.push(part);
                at
            })
        };
        if let Ok(found) = existing.canonicalize() {
            return after(found, rest);
        }
        if hops > 0
            && let Ok(to) = existing.read_link()
        {
            let from = existing.parent().unwrap_or(Path::new("/"));
            let to = lexical(&follow(from, hops - 1).join(to));
            return after(follow(&to, hops - 1), rest);
        }
        match (
            existing.file_name().map(ToOwned::to_owned),
            existing.parent(),
        ) {
            (Some(name), Some(parent)) => {
                rest.push(name);
                existing = parent.to_path_buf();
            }
            _ => return lexical(path),
        }
    }
}

/// `path` with `.` and `..` folded away; `..` at the top stays there.
fn lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    fn folder() -> (tempfile::TempDir, Folder) {
        let home = tempfile::tempdir().unwrap();
        fs::create_dir_all(home.path().join("Project/desk/src")).unwrap();
        fs::write(home.path().join("Project/desk/src/lib.rs"), "x").unwrap();
        fs::write(home.path().join("Project/other.txt"), "x").unwrap();
        let folder = Folder::open(&home.path().join("Project/desk"), home.path()).unwrap();
        (home, folder)
    }

    #[test]
    fn a_path_is_taken_from_the_folder_the_home_or_the_disk() {
        let (home, folder) = folder();
        let absolute = home.path().join("Project/desk/src/lib.rs");
        for path in [
            "src/lib.rs",
            "./src/../src/lib.rs",
            "~/Project/desk/src/lib.rs",
            absolute.to_str().unwrap(),
        ] {
            assert_eq!(folder.place(path).unwrap().shown, "src/lib.rs", "{path}");
        }
        assert_eq!(folder.place(".").unwrap().shown, ".");
        assert_eq!(folder.place("").unwrap().shown, ".");
        // A file that is not there yet has a place too.
        assert_eq!(
            folder.place("docs/새 문서.md").unwrap().shown,
            "docs/새 문서.md"
        );
    }

    #[test]
    fn a_path_elsewhere_is_refused_however_it_is_written() {
        let (_home, folder) = folder();
        for path in [
            "..",
            "../other.txt",
            "src/../../other.txt",
            "~",
            "~/Project",
            "/etc/hosts",
        ] {
            assert!(
                matches!(folder.place(path), Err(Outside::Elsewhere(_))),
                "{path}"
            );
        }
        // A folder whose name only begins like this one's is another folder.
        assert!(folder.place("../desk-old/x").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn a_link_that_leads_out_is_refused_and_one_that_stays_is_not() {
        use std::os::unix::fs::symlink;
        let (home, folder) = folder();
        let desk = home.path().join("Project/desk");
        symlink("/etc", desk.join("etc")).unwrap();
        symlink("src", desk.join("code")).unwrap();
        symlink("../nowhere/new.txt", desk.join("dangling")).unwrap();
        symlink("dangling", desk.join("twice")).unwrap();
        symlink("later.txt", desk.join("soon")).unwrap();
        symlink("circle", desk.join("circle")).unwrap();
        assert_eq!(
            folder.place("etc/hosts"),
            Err(Outside::Through("etc/hosts".to_owned()))
        );
        assert!(folder.place("code/lib.rs").is_ok());
        assert!(matches!(folder.place("dangling"), Err(Outside::Through(_))));
        assert!(matches!(folder.place("twice"), Err(Outside::Through(_))));
        assert!(folder.place("soon").is_ok(), "a link to a file to come");
        let _ = folder.place("circle/x");
    }

    #[cfg(unix)]
    #[test]
    fn the_folder_by_a_linked_name_is_the_same_folder() {
        let (home, _) = folder();
        std::os::unix::fs::symlink(home.path().join("Project"), home.path().join("p")).unwrap();
        let folder = Folder::open(&home.path().join("p/desk"), home.path()).unwrap();
        for path in [
            "src/lib.rs",
            "~/p/desk/src/lib.rs",
            "~/Project/desk/src/lib.rs",
        ] {
            assert_eq!(folder.place(path).unwrap().shown, "src/lib.rs", "{path}");
        }
    }

    #[test]
    fn a_file_or_nothing_is_no_folder() {
        let (home, _) = folder();
        assert!(Folder::open(&home.path().join("Project/other.txt"), home.path()).is_none());
        assert!(Folder::open(&home.path().join("Project/none"), home.path()).is_none());
    }
}
