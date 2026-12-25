//! What git runs later in the repositories a confined program may write to (ADR 1004): the hooks, the
//! settings, which name programs, and the files that say where those are. They stay as they are at any
//! depth: repositories inside the folder, their linked work trees and submodules, and bare ones. A
//! line, or a run of an agent's, makes new repositories as it likes. In a folder too large to look
//! through, and for a program that stays (an MCP server, a native app), none of git's folders changes
//! in those parts, new ones neither.

use std::collections::BTreeSet;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};

use desk_confine::Policy;

use crate::agent_run_fields::GitFolders;

/// What of a git folder is read and never changed. `commondir` names another folder to take the
/// hooks and settings from.
const KEPT: [&str; 4] = ["hooks", "config", "config.worktree", "commondir"];
/// `KEPT` and the way to it wherever they are, for the end of a path (`desk_confine::Work`).
const ANYWHERE: &[&str] =
    &[r"\.git((/(modules|worktrees)/.*)?/(hooks|config|config\.worktree|commondir)(/.*)?)?"];
/// Folders of installed packages and build output, which are not looked into: what is in them is
/// itself run by the next build.
const BUILT: [&str; 6] = [
    ".build",
    ".venv",
    "DerivedData",
    "Pods",
    "node_modules",
    "target",
];
/// The most folders looked into, and the most git folders kept one by one.
const MOST_FOLDERS: usize = 20_000;
const MOST_KEPT: usize = 400;
/// How many look at once, each at `SHARE` folders or more: a line waits for this.
const LOOKERS: usize = 8;
const SHARE: usize = 32;

/// Keep what git runs later in the folders `policy` lets a program write as it starts; the person's
/// `home`, and what is above it, is not looked through.
pub(crate) fn keep_in(policy: &mut Policy, home: &Path) {
    let mut kept = Kept::default();
    let home = desk_work::real(home);
    for pattern in &policy.write {
        let fixed = match pattern.find('*') {
            Some(at) => &pattern[..pattern[..at].rfind('/').map_or(0, |slash| slash + 1)],
            None => pattern,
        };
        let folder = desk_work::real(Path::new(fixed));
        if home.starts_with(&folder) {
            kept.ending = ANYWHERE;
        } else {
            kept.within(&folder);
        }
    }
    policy.keep.extend(kept.paths);
    policy.keep_ending = kept.ending;
}

/// Keep it wherever it is, for a program that stays while repositories come and go.
pub(crate) fn keep_anywhere(policy: &mut Policy) {
    policy.keep_ending = ANYWHERE;
}

/// The parts of git's folders that stay as they are.
#[derive(Default)]
pub(super) struct Kept {
    /// Each by its path.
    pub(super) paths: BTreeSet<PathBuf>,
    /// By the ends of their paths, when there were too many to name.
    pub(super) ending: &'static [&'static str],
    /// The git folders whose parts are in `paths`.
    folders: BTreeSet<PathBuf>,
    /// Folders to look into still.
    next: Vec<PathBuf>,
}

impl Kept {
    /// Keep the repository a folder is in; the folders a commit in it changes.
    pub(super) fn around(&mut self, git: &GitFolders) -> Vec<PathBuf> {
        // A file that names the git folder, or a link to it, names no other.
        if git.dot.symlink_metadata().is_ok_and(|dot| !dot.is_dir()) {
            self.paths.insert(git.dot.clone());
        }
        let folders = std::iter::once(&git.git).chain(&git.common);
        let folders: Vec<PathBuf> = folders.map(|folder| desk_work::real(folder)).collect();
        for folder in &folders {
            self.git_folder(folder);
        }
        folders
    }

    /// Keep every repository in `root`.
    pub(super) fn within(&mut self, root: &Path) {
        self.next.push(root.to_path_buf());
        let mut looked = 0;
        while !self.next.is_empty() {
            let level = std::mem::take(&mut self.next);
            looked += level.len();
            if looked > MOST_FOLDERS || self.folders.len() > MOST_KEPT {
                self.ending = ANYWHERE;
                return;
            }
            let share = level.len().div_ceil(LOOKERS).max(SHARE);
            let seen: Vec<Seen> = std::thread::scope(|scope| {
                let mut shares = level.chunks(share);
                let first = shares.next();
                let others: Vec<_> = shares.map(|some| scope.spawn(|| look(some))).collect();
                let others = others.into_iter().filter_map(|one| one.join().ok());
                first.map(look).into_iter().chain(others).collect()
            });
            for seen in seen {
                self.next.extend(seen.inside);
                for folder in seen.trees {
                    self.repository(&folder);
                }
                for folder in seen.bare {
                    self.git_folder(&folder);
                }
            }
        }
    }

    /// Keep the repository whose work tree is `folder`, when it is one.
    fn repository(&mut self, folder: &Path) {
        let git = GitFolders::of(folder).filter(|git| git.dot.parent() == Some(folder));
        if let Some(git) = git {
            self.around(&git);
        }
    }

    /// Keep `folder`, a git folder, with its linked work trees'; its submodules' are looked for.
    fn git_folder(&mut self, folder: &Path) {
        if !self.folders.insert(folder.to_path_buf()) {
            return;
        }
        let trees = std::fs::read_dir(folder.join("worktrees"));
        let trees = trees.into_iter().flatten().flatten();
        let trees = trees.map(|entry| entry.path());
        for folder in std::iter::once(folder.to_path_buf()).chain(trees) {
            let parts = KEPT.iter().map(|name| folder.join(name));
            self.paths.extend(parts);
        }
        let modules = folder.join("modules");
        if modules.is_dir() {
            self.next.push(modules);
        }
    }
}

/// What there is in some folders.
#[derive(Default)]
struct Seen {
    /// Folders with a `.git` in them, or that may have one.
    trees: Vec<PathBuf>,
    /// Folders that are git's own, by what they hold: a bare repository, a submodule's.
    bare: Vec<PathBuf>,
    /// Folders to look into.
    inside: Vec<PathBuf>,
}

fn look(folders: &[PathBuf]) -> Seen {
    let mut seen = Seen::default();
    for folder in folders {
        let objects = folder.ends_with("objects");
        let mut parts = 0;
        for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            let name = entry.file_name();
            let is = |one: &str| name.eq_ignore_ascii_case(one);
            parts += usize::from(["HEAD", "objects", "refs"].into_iter().any(is));
            if is(".git") {
                seen.trees.push(folder.clone());
            } else if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                if BUILT.into_iter().any(is) {
                    seen.trees.push(entry.path());
                } else if !(objects && of_objects(&name)) {
                    seen.inside.push(entry.path());
                }
            }
        }
        if parts == 3 {
            seen.bare.push(folder.clone());
        }
    }
    seen
}

/// Whether git names a folder of its objects so, by the first two digits of their names.
fn of_objects(name: &OsStr) -> bool {
    name.len() == 2 && name.as_encoded_bytes().iter().all(u8::is_ascii_hexdigit)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    fn put(path: PathBuf, text: &str) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    /// A git folder as git makes one.
    fn git_folder(path: &Path) {
        put(path.join("HEAD"), "ref: refs/heads/main\n");
        fs::create_dir_all(path.join("objects")).unwrap();
        fs::create_dir_all(path.join("refs/heads")).unwrap();
    }

    fn within(root: &Path) -> Kept {
        let mut kept = Kept::default();
        kept.within(root);
        kept
    }

    #[test]
    fn hooks_and_settings_of_the_repository_around_a_linked_work_tree_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        let root = desk_work::real(dir.path());
        let main = root.join("main/.git");
        git_folder(&main);
        let own = main.join("worktrees/side");
        put(own.join("commondir"), "../..\n");
        put(main.join("worktrees/other/commondir"), "../..\n");
        put(
            root.join("side/.git"),
            &format!("gitdir: {}\n", own.display()),
        );
        let mut kept = Kept::default();
        let written = kept.around(&GitFolders::of(&root.join("side/src/deep")).unwrap());
        assert_eq!(written, [own.clone(), main.clone()]);
        for path in [
            main.join("hooks"),
            main.join("config"),
            main.join("commondir"),
            own.join("config.worktree"),
            own.join("commondir"),
            main.join("worktrees/other/commondir"),
            // The file that names the git folder names no other.
            root.join("side/.git"),
        ] {
            assert!(kept.paths.contains(&path), "{}", path.display());
        }
        // The folder itself is written by every commit.
        assert!(!kept.paths.contains(&main) && kept.ending.is_empty());
    }

    #[test]
    fn repositories_at_any_depth_submodules_and_bare_ones_are_kept() {
        let dir = tempfile::tempdir().unwrap();
        let root = desk_work::real(dir.path());
        git_folder(&root.join(".git"));
        // Submodules, one whose work tree is gone and one inside another.
        git_folder(&root.join(".git/modules/libs/ui"));
        git_folder(&root.join(".git/modules/libs/ui/modules/icons"));
        put(
            root.join("libs/ui/.git"),
            "gitdir: ../../.git/modules/libs/ui\n",
        );
        git_folder(&root.join("a/b/c/d/deep/.git"));
        git_folder(&root.join("한글 폴더/프로젝트/.git"));
        git_folder(&root.join("mirrors/app.git"));
        let kept = within(&root);
        for folder in [
            ".git",
            ".git/modules/libs/ui",
            ".git/modules/libs/ui/modules/icons",
            "a/b/c/d/deep/.git",
            "한글 폴더/프로젝트/.git",
            "mirrors/app.git",
        ] {
            let hooks = root.join(folder).join("hooks");
            assert!(kept.paths.contains(&hooks), "{folder}: {:?}", kept.paths);
        }
        assert!(kept.paths.contains(&root.join("libs/ui/.git")));
        assert_eq!(kept.folders.len(), 6);
        assert!(kept.ending.is_empty());
    }

    #[test]
    fn build_output_is_not_looked_into_but_a_repository_of_that_name_is_one() {
        let dir = tempfile::tempdir().unwrap();
        let root = desk_work::real(dir.path());
        git_folder(&root.join("node_modules/one/.git"));
        git_folder(&root.join("target/.git"));
        // A folder made to look like git's own hides none in it.
        git_folder(&root.join("app"));
        git_folder(&root.join("app/objects/x/.git"));
        // Nor does one that names nothing, or a file that is no pointer, stop the look.
        put(root.join("broken/.git"), "nothing\n");
        let folders: Vec<PathBuf> = within(&root).folders.into_iter().collect();
        assert_eq!(
            folders,
            [
                root.join("app"),
                root.join("app/objects/x/.git"),
                root.join("target/.git")
            ]
        );
    }

    #[test]
    fn too_many_to_name_are_kept_by_the_ends_of_their_paths() {
        let dir = tempfile::tempdir().unwrap();
        let root = desk_work::real(dir.path());
        for n in 0..MOST_KEPT {
            git_folder(&root.join(format!("{n}/.git")));
        }
        fs::create_dir_all(root.join("0/src/deep")).unwrap();
        let kept = within(&root);
        assert!(kept.ending.is_empty(), "the most are named");
        assert_eq!(kept.paths.len(), MOST_KEPT * KEPT.len());
        git_folder(&root.join("one-more/.git"));
        assert_eq!(within(&root).ending, ANYWHERE);
    }

    #[test]
    fn a_policy_keeps_the_repositories_of_every_folder_it_lets_a_program_write() {
        let dir = tempfile::tempdir().unwrap();
        let root = desk_work::real(dir.path());
        let home = root.join("home");
        for repository in ["home/one", "home/two/deep", "home/three/x", "home/read"] {
            git_folder(&root.join(repository).join(".git"));
        }
        let at = |path: &str| home.join(path).display().to_string();
        let mut policy = Policy {
            read: vec![at("read/**")],
            write: vec![at("one/**"), at("two"), at("three/x*"), at("gone/**")],
            keep: vec![home.join(".agent/hooks")],
            ..Policy::default()
        };
        keep_in(&mut policy, &home);
        assert!(policy.keep_ending.is_empty());
        for path in [".agent/hooks", "one/.git/hooks", "two/deep/.git/config"] {
            assert!(policy.keep.contains(&home.join(path)), "{path}");
        }
        assert!(policy.keep.contains(&home.join("three/x/.git/commondir")));
        let read = home.join("read");
        assert!(!policy.keep.iter().any(|path| path.starts_with(&read)));

        // The home folder and what holds it are not looked through.
        for pattern in [
            at("**"),
            at(""),
            format!("{}/**", root.display()),
            "/**".to_owned(),
        ] {
            let mut policy = Policy {
                write: vec![pattern],
                ..Policy::default()
            };
            keep_in(&mut policy, &home);
            assert_eq!((policy.keep.len(), policy.keep_ending), (0, ANYWHERE));
        }
        let mut stays = Policy::default();
        keep_anywhere(&mut stays);
        assert_eq!(stays.keep_ending, ANYWHERE);
    }

    #[test]
    fn a_folder_too_large_to_look_through_is_kept_by_the_ends_of_its_paths() {
        let dir = tempfile::tempdir().unwrap();
        let root = desk_work::real(dir.path());
        for one in 0..=MOST_FOLDERS / 100 {
            for two in 0..100 {
                fs::create_dir_all(root.join(format!("{one}/{two}"))).unwrap();
            }
        }
        assert_eq!(within(&root).ending, ANYWHERE);
    }
}
