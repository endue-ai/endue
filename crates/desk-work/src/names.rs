//! Files by their names: a pattern as a shell or `.gitignore` writes it. Without a `/` it is a name at
//! any depth (`*.rs`), with one a path from the folder looked in (`src/**/mod.rs`). Letters written in
//! parts, as macOS names files in Korean or with accents, match the same letters written whole.

use std::path::Path;

use globset::{GlobBuilder, GlobMatcher};
use unicode_normalization::{IsNormalized, UnicodeNormalization, is_nfc_quick};

use crate::folder::{Folder, Place};
use crate::walk::{Halted, walk};

/// A pattern for names.
#[derive(Debug, Clone)]
pub struct Names(GlobMatcher);

impl Names {
    /// The pattern `glob` says, or why it is none.
    pub fn new(glob: &str) -> Result<Self, String> {
        let glob = whole(glob.trim().trim_start_matches("./").trim_start_matches('/'));
        let glob = if glob.is_empty() {
            "**".to_owned()
        } else if glob.ends_with('/') {
            format!("{glob}**")
        } else {
            glob
        };
        let glob = if glob.contains('/') {
            glob
        } else {
            format!("**/{glob}")
        };
        GlobBuilder::new(&glob)
            .literal_separator(true)
            .build()
            .map(|glob| Self(glob.compile_matcher()))
            .map_err(|why| why.to_string())
    }

    /// Whether `path`, taken from the folder looked in, is one of them.
    pub fn is(&self, path: &Path) -> bool {
        self.0
            .is_match(whole(&path.to_string_lossy().replace('\\', "/")))
    }
}

/// Files found by name.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Named {
    /// From the folder; one that is a folder itself ends with `/`.
    pub paths: Vec<String>,
    /// Whether there are more than were asked for.
    pub more: bool,
}

/// What is under `place` by the names `names` says, `limit` at most, by path.
pub fn find(
    folder: &Folder,
    place: &Place,
    names: &Names,
    limit: usize,
    halted: Halted<'_>,
) -> Named {
    let walked = walk(&place.path, true, halted);
    let mut out = Named {
        paths: Vec::new(),
        more: walked.more,
    };
    for item in walked.files {
        let Ok(from) = item.path.strip_prefix(&place.path) else {
            continue;
        };
        if !names.is(from) {
            continue;
        }
        if out.paths.len() == limit {
            out.more = true;
            break;
        }
        let shown = folder.shown(&item.path);
        out.paths
            .push(if item.folder { shown + "/" } else { shown });
    }
    out
}

/// `text` with each letter as one, however it was written.
fn whole(text: &str) -> String {
    if is_nfc_quick(text.chars()) == IsNormalized::Yes {
        text.to_owned()
    } else {
        text.nfc().collect()
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    fn project() -> (tempfile::TempDir, Folder) {
        let dir = tempfile::tempdir().unwrap();
        for file in [
            "Cargo.toml",
            ".github/workflows/ci.yml",
            ".git/config",
            "src/lib.rs",
            "src/deep/mod.rs",
            "src/[id]/page.tsx",
            "target/debug/build.rs",
            "node_modules/x/index.js",
            "docs/한글 문서.md",
        ] {
            let path = dir.path().join(file);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, "x").unwrap();
        }
        fs::write(dir.path().join(".gitignore"), "/target\n").unwrap();
        let folder = Folder::open(dir.path(), dir.path()).unwrap();
        (dir, folder)
    }

    fn found(folder: &Folder, at: &str, glob: &str) -> Vec<String> {
        let place = folder.place(at).unwrap();
        find(folder, &place, &Names::new(glob).unwrap(), 100, &|| false).paths
    }

    #[test]
    fn a_name_is_found_at_any_depth_and_a_path_from_where_it_looks() {
        let (_dir, folder) = project();
        assert_eq!(
            found(&folder, ".", "*.rs"),
            ["src/deep/mod.rs", "src/lib.rs"]
        );
        assert_eq!(found(&folder, ".", "src/*.rs"), ["src/lib.rs"]);
        assert_eq!(found(&folder, "src", "*/mod.rs"), ["src/deep/mod.rs"]);
        assert_eq!(
            found(&folder, ".", "**/*.{tsx,yml}"),
            [".github/workflows/ci.yml", "src/[id]/page.tsx"]
        );
        assert_eq!(found(&folder, ".", "deep"), ["src/deep/"]);
        assert_eq!(found(&folder, ".", "src/deep/"), ["src/deep/mod.rs"]);
    }

    #[test]
    fn what_git_leaves_out_is_found_only_from_inside_it() {
        let (_dir, folder) = project();
        assert!(found(&folder, ".", "build.rs").is_empty());
        assert!(found(&folder, ".", "index.js").is_empty());
        assert!(found(&folder, ".", "config").is_empty());
        assert_eq!(
            found(&folder, "node_modules/x", "*"),
            ["node_modules/x/index.js"]
        );
        assert_eq!(found(&folder, "target", "*.rs"), ["target/debug/build.rs"]);
    }

    #[test]
    fn a_name_in_parts_is_the_same_name() {
        let (dir, folder) = project();
        let parts: String = "한글".nfd().collect();
        assert_eq!(found(&folder, ".", &format!("{parts}*")).len(), 1);
        fs::write(dir.path().join(format!("{parts}.txt")), "x").unwrap();
        assert_eq!(found(&folder, ".", "한글.txt").len(), 1);
    }

    #[test]
    fn more_than_asked_for_says_so() {
        let (_dir, folder) = project();
        let place = folder.place(".").unwrap();
        let names = Names::new("*").unwrap();
        let some = find(&folder, &place, &names, 2, &|| false);
        assert_eq!(some.paths.len(), 2);
        assert!(some.more);
        assert!(!find(&folder, &place, &names, 1_000, &|| false).more);
        assert!(
            find(&folder, &place, &names, 1_000, &|| true).more,
            "halted"
        );
        assert!(Names::new("src/{a").is_err());
    }
}
