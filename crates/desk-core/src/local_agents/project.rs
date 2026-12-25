//! The main checkout for a session, even when it began in a subdirectory or a linked worktree.

use std::fs;
use std::path::Path;

pub(super) fn root(cwd: &str) -> Option<String> {
    let folder = Path::new(cwd);
    if !folder.is_absolute() {
        return None;
    }
    let (checkout, git) = folder.ancestors().find_map(|dir| {
        let git = dir.join(".git");
        git.exists().then_some((dir, git))
    })?;
    let linked = || {
        let pointer = fs::read_to_string(&git).ok()?;
        let gitdir = checkout.join(pointer.trim().strip_prefix("gitdir: ")?);
        let common = fs::read_to_string(gitdir.join("commondir")).ok()?;
        let common = gitdir.join(common.trim()).canonicalize().ok()?;
        if common.file_name()? != ".git" {
            return None;
        }
        common.parent().map(Path::to_path_buf)
    };
    let project = linked().unwrap_or_else(|| checkout.to_path_buf());
    let project = project.canonicalize().unwrap_or(project);
    let text = project.to_string_lossy();
    #[cfg(windows)]
    let text = match text.strip_prefix(r"\\?\UNC\") {
        Some(path) => format!("//{}", path.replace('\\', "/")),
        None => text
            .strip_prefix(r"\\?\")
            .unwrap_or(&text)
            .replace('\\', "/"),
    };
    Some(text.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn subdirectories_and_linked_worktrees_have_the_same_project() {
        let temp = tempfile::tempdir().unwrap();
        let main = temp.path().join("main");
        let work = temp.path().join("work");
        let metadata = main.join(".git/worktrees/work");
        fs::create_dir_all(&metadata).unwrap();
        fs::create_dir_all(work.join("src")).unwrap();
        fs::write(
            work.join(".git"),
            format!("gitdir: {}\n", metadata.display()),
        )
        .unwrap();
        fs::write(metadata.join("commondir"), "../..\n").unwrap();

        let group = |folder: &Path| root(folder.to_str().unwrap());
        let main_root = group(&main.join("src")).unwrap();
        assert!(main_root.ends_with("/main"));
        assert_eq!(
            group(&work.join("src")).as_deref(),
            Some(main_root.as_str())
        );
    }
}
