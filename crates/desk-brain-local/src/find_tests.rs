//! Where a brain's program is looked for (find.rs): the order of the folders, and Codex inside
//! OpenAI's app.

use super::*;
use std::fs;

#[test]
fn the_app_folders_come_after_the_path_and_the_system_folders() {
    let home = PathBuf::from("/home/someone");
    let found = folders(Some(OsString::from("/on/path")), Some(&home));
    let at = |folder: &Path| found.iter().position(|f| f == folder).unwrap();
    assert_eq!(at(Path::new("/on/path")), 0);
    assert!(at(&home.join(".local/bin")) < at(Path::new("/opt/homebrew/bin")));
    let in_app = |apps: &Path, app: &str| apps.join(app).join(CODEX_IN_APP);
    if cfg!(target_os = "macos") {
        let apps = home.join("Applications");
        let system = Path::new("/Applications");
        assert_eq!(
            found[found.len() - 4..],
            [
                in_app(&apps, "Codex.app"),
                in_app(&apps, "ChatGPT.app"),
                in_app(system, "Codex.app"),
                in_app(system, "ChatGPT.app"),
            ]
        );
        assert!(at(Path::new("/usr/local/bin")) < found.len() - 4);
    } else {
        assert!(found.iter().all(|f| !f.to_string_lossy().contains(".app")));
    }
}

#[test]
fn codex_inside_an_app_is_found_when_nothing_else_has_it() {
    if !cfg!(target_os = "macos") {
        return;
    }
    let home = std::env::temp_dir().join(format!("desk-find-in-app-{}", std::process::id()));
    let in_app = home.join("Applications/ChatGPT.app").join(CODEX_IN_APP);
    fs::create_dir_all(&in_app).unwrap();
    fs::write(in_app.join("codex"), "").unwrap();
    // Only the folders under this home, so a codex installed on the machine running the test
    // does not answer first.
    let mine: Vec<PathBuf> = folders(None, Some(&home))
        .into_iter()
        .filter(|folder| folder.starts_with(&home))
        .collect();
    assert_eq!(first(&["codex"], &mine), Some(in_app.join("codex")));
    fs::create_dir_all(home.join(".local/bin")).unwrap();
    fs::write(home.join(".local/bin/codex"), "").unwrap();
    assert_eq!(
        first(&["codex"], &mine),
        Some(home.join(".local/bin/codex"))
    );
    fs::remove_dir_all(&home).unwrap();
}
