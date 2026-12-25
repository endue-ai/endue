//! What a folder tells agents about working in it: its `AGENTS.md`, else its `CLAUDE.md`, from the
//! repository's top down to the folder. The text is the repository's, never the person's word.

use std::path::{Path, PathBuf};

use crate::folder::{Folder, Place};
use crate::secret::holds_secrets;
use crate::text::Text;

/// The most bytes of instructions a turn carries, the files nearest the folder first.
pub const MOST_GUIDES: usize = 32 * 1024;
/// The most files they come from.
const FILES: usize = 16;
/// The names such a file has, the first one there read.
const NAMES: [&str; 2] = ["AGENTS.md", "CLAUDE.md"];

/// One file of instructions.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Guide {
    /// From the folder; whole for one above it.
    pub path: String,
    pub text: String,
    /// Whether the end was left out.
    pub cut: bool,
}

/// The top of the repository `path` is in: the nearest folder with a `.git`.
pub fn repository(path: &Path) -> Option<PathBuf> {
    path.ancestors()
        .find(|dir| dir.join(".git").exists())
        .map(Path::to_path_buf)
}

/// The instructions for work in `folder`, the most general first. Where they are more than a turn
/// carries, the ones furthest from the folder give way.
pub fn guides(folder: &Folder) -> Vec<Guide> {
    let root = folder.root();
    let top = repository(root).unwrap_or_else(|| root.to_path_buf());
    let mut out = Vec::new();
    let mut room = MOST_GUIDES;
    for dir in root.ancestors().take_while(|dir| dir.starts_with(&top)) {
        if room == 0 || out.len() == FILES {
            break;
        }
        let Some((path, text)) = guide(dir, &top) else {
            continue;
        };
        let kept = fitting(&text, room);
        if kept.is_empty() {
            continue;
        }
        room -= kept.len();
        out.push(Guide {
            path: folder.shown(&path),
            cut: kept.len() < text.len(),
            text: kept.to_owned(),
        });
    }
    out.reverse();
    out
}

/// The files of instructions between `folder` and the file or folder at `place`, the nearest to it
/// last: they are not among the folder's own, so whoever reads there is told of them.
pub fn nearer(folder: &Folder, place: &Place) -> Vec<String> {
    let mut out: Vec<String> = place
        .path
        .ancestors()
        .take_while(|dir| *dir != folder.root())
        .filter(|dir| dir.is_dir())
        .filter_map(|dir| guide(dir, folder.root()))
        .map(|(path, _)| folder.shown(&path))
        .collect();
    out.reverse();
    out
}

/// The instructions `dir` holds itself. A link that leads out of `top` or to a secret is none.
fn guide(dir: &Path, top: &Path) -> Option<(PathBuf, String)> {
    let path = NAMES
        .iter()
        .map(|name| dir.join(name))
        .find(|path| path.is_file())?;
    let real = path.canonicalize().ok()?;
    if !real.starts_with(top) || holds_secrets(&real) {
        return None;
    }
    let text = Text::read(&path).ok()?.text.trim().to_owned();
    (!text.is_empty()).then_some((path, text))
}

/// As much of `text` as `room` holds, to the end of a line where one is near.
fn fitting(text: &str, room: usize) -> &str {
    if text.len() <= room {
        return text;
    }
    let end = (0..=room).rev().find(|end| text.is_char_boundary(*end));
    let part = &text[..end.unwrap_or(0)];
    match part.rfind('\n') {
        Some(line) if line > part.len() / 2 => &part[..line],
        _ => part,
    }
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    fn put(dir: &Path, name: &str, text: &str) {
        let path = dir.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    fn open(dir: &Path) -> Folder {
        Folder::open(dir, dir).unwrap()
    }

    #[test]
    fn instructions_come_from_the_repository_down_to_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("repo");
        put(&dir.path().join("."), "AGENTS.md", "not the repository's");
        put(&root, ".git/HEAD", "ref: refs/heads/main");
        put(&root, "AGENTS.md", "Use pnpm.\n");
        put(&root, "CLAUDE.md", "@AGENTS.md");
        put(&root, "apps/web/CLAUDE.md", "Tests: vitest");
        put(&root, "apps/web/src/AGENTS.md", "deeper");
        let said = guides(&open(&root.join("apps/web")));
        assert_eq!(said.len(), 2);
        assert!(said[0].path.ends_with("repo/AGENTS.md") && said[0].path.starts_with('/'));
        assert_eq!(said[0].text, "Use pnpm.");
        assert_eq!(
            (said[1].path.as_str(), said[1].text.as_str()),
            ("CLAUDE.md", "Tests: vitest")
        );
    }

    #[test]
    fn a_folder_of_no_repository_has_only_its_own() {
        let dir = tempfile::tempdir().unwrap();
        put(dir.path(), "AGENTS.md", "above");
        put(dir.path(), "notes/x.txt", "x");
        assert!(guides(&open(&dir.path().join("notes"))).is_empty());
        assert_eq!(guides(&open(dir.path())).len(), 1);
    }

    #[test]
    fn long_instructions_are_cut_and_the_nearest_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        put(dir.path(), ".git/HEAD", "x");
        put(dir.path(), "AGENTS.md", &"일반 규칙 한 줄\n".repeat(3_000));
        put(dir.path(), "app/AGENTS.md", &"near\n".repeat(1_000));
        let said = guides(&open(&dir.path().join("app")));
        assert_eq!(said.len(), 2);
        assert!(said[0].cut && !said[1].cut);
        assert!(said[0].text.ends_with("줄"), "cut at a line's end");
        let all: usize = said.iter().map(|guide| guide.text.len()).sum();
        assert!(all <= MOST_GUIDES);
    }

    #[test]
    fn an_empty_file_says_nothing() {
        let dir = tempfile::tempdir().unwrap();
        put(dir.path(), "AGENTS.md", " \n\n");
        assert!(guides(&open(dir.path())).is_empty());
    }

    #[cfg(unix)]
    #[test]
    fn a_link_to_a_file_elsewhere_or_a_secret_is_not_read() {
        use std::os::unix::fs::symlink;
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("repo");
        put(&root, ".git/HEAD", "x");
        put(&root, ".env", "TOKEN=1");
        put(dir.path(), "private.txt", "private");
        symlink("../private.txt", root.join("AGENTS.md")).unwrap();
        assert!(guides(&open(&root)).is_empty());
        fs::remove_file(root.join("AGENTS.md")).unwrap();
        symlink(".env", root.join("AGENTS.md")).unwrap();
        assert!(guides(&open(&root)).is_empty());
        fs::remove_file(root.join("AGENTS.md")).unwrap();
        put(&root, "docs/agents.txt", "fine");
        symlink("docs/agents.txt", root.join("AGENTS.md")).unwrap();
        assert_eq!(guides(&open(&root))[0].text, "fine");
    }

    #[test]
    fn ones_deeper_in_are_named_for_who_reads_there() {
        let dir = tempfile::tempdir().unwrap();
        put(dir.path(), "AGENTS.md", "own");
        put(dir.path(), "apps/AGENTS.md", "apps");
        put(dir.path(), "apps/web/CLAUDE.md", "web");
        put(dir.path(), "apps/web/src/main.ts", "x");
        let folder = open(dir.path());
        let at = |path: &str| nearer(&folder, &folder.place(path).unwrap());
        assert_eq!(
            at("apps/web/src/main.ts"),
            ["apps/AGENTS.md", "apps/web/CLAUDE.md"]
        );
        assert_eq!(at("apps/web"), ["apps/AGENTS.md", "apps/web/CLAUDE.md"]);
        assert!(at("AGENTS.md").is_empty());
        assert!(at(".").is_empty());
    }
}
