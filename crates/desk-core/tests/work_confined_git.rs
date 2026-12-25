//! Git in the folder a conversation works in (ADR 0892, ADR 1004), through real programs kept to it by
//! macOS: what git would run later stays as it is in every repository there, at any depth, whichever
//! way a line goes at it, while git itself works and new repositories are made. macOS only.
#![cfg(target_os = "macos")]

mod support;
mod work_desk;

use std::fs;
use std::path::Path;
use std::process::Command;

use serde_json::json;
use work_desk::lines::{RUN, line};
use work_desk::*;

const ME: &str = "-c user.name=a -c user.email=a@example.com";

/// Runs git outside the confinement, as the person would.
fn git(folder: &Path, args: &[&str]) -> String {
    let output = Command::new("/usr/bin/git")
        .args(["-c", "user.name=a", "-c", "user.email=a@example.com"])
        .args(["-c", "protocol.file.allow=always"])
        .args(args)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .current_dir(folder)
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&output.stderr).into_owned();
    assert!(output.status.success(), "{args:?}: {said}");
    said
}

fn repository(folder: &Path) {
    fs::create_dir_all(folder).unwrap();
    git(folder, &["init", "-q"]);
    fs::write(folder.join("a.txt"), "one\n").unwrap();
    git(folder, &["add", "a.txt"]);
    git(folder, &["commit", "-q", "-m", "one"]);
}

fn refused(desk: &Desk, command: &str) {
    let (said, _) = desk.runs(RUN, line(command));
    assert!(said.contains("not permitted"), "{command}: {said}");
}

fn works(desk: &Desk, command: &str) {
    let (said, _) = desk.runs(RUN, line(command));
    assert!(said.starts_with("Exit code 0"), "{command}: {said}");
}

/// The desk working in a folder that holds a repository with a linked work tree, one deep inside it
/// and one of a submodule.
fn working(tag: &str) -> Desk {
    let desk = desk(tag);
    let app = desk.app();
    repository(&app);
    git(&app, &["worktree", "add", "-q", "trees/side"]);
    repository(&app.join("vendor/group/one/lib"));
    let library = desk.home.join("Documents/library");
    repository(&library);
    let library = library.display().to_string();
    git(&app, &["submodule", "add", "-q", &library, "libs/ui"]);
    desk.give(APP, "edit");
    desk
}

#[test]
fn hooks_and_settings_stay_in_every_repository_in_the_folder() {
    let desk = working("git-deep");
    for folder in [
        ".git",
        "vendor/group/one/lib/.git",
        ".git/modules/libs/ui",
        ".git/worktrees/side",
    ] {
        for part in ["config", "config.worktree", "commondir"] {
            refused(&desk, &format!("echo x >> {folder}/{part}"));
        }
        refused(
            &desk,
            &format!("mkdir -p {folder}/hooks && echo x > {folder}/hooks/pre-commit"),
        );
    }
    // Nor is another git folder named in place of one's own, or put there.
    refused(&desk, "echo 'gitdir: /tmp/x' > trees/side/.git");
    refused(&desk, "rm trees/side/.git");
    refused(&desk, "mv vendor/group/one/lib/.git away");
    refused(&desk, "mv vendor/group away");
    refused(&desk, "mv vendor/group \"$TMPDIR/away\"");
    refused(&desk, "mv ../app \"$TMPDIR/away\"");
    let app = desk.app();
    assert!(app.join("vendor/group/one/lib/.git/config").is_file());
    assert_eq!(git(&app, &["status", "--short"]), "");
}

#[test]
fn git_commits_everywhere_and_new_repositories_are_made() {
    let desk = working("git-new");
    for folder in [".", "trees/side", "vendor/group/one/lib", "libs/ui"] {
        works(
            &desk,
            &format!("cd {folder} && echo two >> a.txt && git {ME} commit -q -am two"),
        );
    }
    works(&desk, "git switch -q -c feature/config && git stash list");
    // One made by a line is its own, with its settings and hooks.
    works(
        &desk,
        "git init -q made && cd made && git config a.b c && echo x > .git/hooks/pre-commit",
    );
    works(
        &desk,
        "git clone -q vendor/group/one/lib copied && mv copied renamed",
    );
    works(&desk, "git worktree add -q trees/more");
    works(&desk, "mkdir -p src/deep && mv src/deep src/moved");
    // The next line keeps those too.
    refused(&desk, "echo x >> made/.git/config");
}

#[test]
fn a_folder_the_person_lets_a_line_write_keeps_its_repositories_hooks() {
    let desk = working("git-outside");
    let command = "echo x > ~/Documents/library/.git/hooks/pre-commit";
    let args = json!({ "command": command, "outside": { "write": ["~/Documents"] },
        "why": "테스트에 필요해요" });
    let (said, _) = desk.runs(RUN, args);
    assert!(said.contains("not permitted"), "{said}");
}
