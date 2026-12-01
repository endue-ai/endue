//! Where a file call reaches (ADR 0437): a link in a granted folder that points outside it is
//! refused, a link above the granted folder changes nothing, the desk's own folders are refused to
//! every caller but the runtime and the CLI, and `may_read` answers what a grant covers without
//! asking (ADR 0436).

mod support;

use std::fs;

use desk_bridge::ErrorCode;
use desk_core::Core;
use serde_json::{Value, json};
use support::*;

fn read(
    core: &Core,
    caller: &str,
    path: &str,
    scope: &str,
) -> Result<Value, desk_bridge::BridgeError> {
    let params = json!({ "path": path, "scope": { "permission": "fs:read", "paths": [scope] } });
    call(core, caller, "fs.read", params)
}

#[cfg(unix)]
#[test]
fn a_link_out_of_the_granted_folder_is_refused_and_one_inside_it_is_not() {
    let home = home("fs-reach-link");
    fs::create_dir_all(home.join("Project")).unwrap();
    fs::create_dir_all(home.join("Secret")).unwrap();
    fs::write(home.join("Secret/key.txt"), "secret").unwrap();
    fs::write(home.join("Project/a.txt"), "a").unwrap();
    std::os::unix::fs::symlink(home.join("Secret"), home.join("Project/data")).unwrap();
    std::os::unix::fs::symlink(home.join("Project/a.txt"), home.join("Project/same")).unwrap();
    let core = Core::new(roots(&home)).with_prompter(NeverAsk);
    grant(
        &core,
        NOTES,
        json!({ "permission": "fs:read", "paths": ["~/Project/**"] }),
    );
    let out = read(&core, NOTES, "~/Project/data/key.txt", "~/Project/**").unwrap_err();
    assert_eq!(out.code, ErrorCode::PermissionDenied);
    assert!(out.message.contains("link"), "{}", out.message);
    assert!(read(&core, NOTES, "~/Project/same", "~/Project/**").is_ok());
    assert!(read(&core, NOTES, "~/Project/a.txt", "~/Project/**").is_ok());
}

#[test]
fn the_desks_own_folders_are_the_runtimes_and_the_clis_alone() {
    let home = home("fs-reach-private");
    let data = home.join("Library/Application Support/ai.endue.desk");
    fs::create_dir_all(&data).unwrap();
    fs::write(data.join("grants.json"), "{}").unwrap();
    fs::create_dir_all(home.join(".desk")).unwrap();
    fs::write(home.join(".desk/init.yaml"), "").unwrap();
    let core = Core::new(roots(&home))
        .with_prompter(NeverAsk)
        .with_private_dirs(vec![data.clone(), home.join(".desk")]);
    let everything = json!({ "permission": "fs:read", "paths": ["~/**"] });
    for caller in [NOTES, "agent:mira", "desk", "cli"] {
        grant(&core, caller, everything.clone());
    }
    let grants = "~/Library/Application Support/ai.endue.desk/grants.json";
    for caller in [NOTES, "agent:mira"] {
        for path in [grants, "~/.desk/init.yaml"] {
            let refused = read(&core, caller, path, "~/**").unwrap_err();
            assert_eq!(refused.code, ErrorCode::PermissionDenied, "{caller} {path}");
        }
    }
    for caller in ["desk", "cli"] {
        assert!(
            read(&core, caller, "~/.desk/init.yaml", "~/**").is_ok(),
            "{caller}"
        );
    }
}

#[test]
fn may_read_answers_what_a_grant_covers_without_asking() {
    let home = home("fs-may-read");
    let core = Core::new(roots(&home)).with_prompter(NeverAsk);
    grant(
        &core,
        NOTES,
        json!({ "permission": "fs:read", "paths": ["~/Docs/**"] }),
    );
    assert!(core.may_read(NOTES, "~/Docs/a.md"));
    let absolute = format!("{}/Docs/b.md", home.display());
    assert!(
        core.may_read(NOTES, &absolute),
        "an absolute path under home"
    );
    assert!(!core.may_read(NOTES, "~/Other/a.md"));
    assert!(!core.may_read(NOTES, "/etc/hosts"));
    assert!(!core.may_read("example.other", "~/Docs/a.md"));
}

#[test]
fn a_whole_folder_is_copied_moved_trashed_or_watched_only_under_a_scope_over_all_of_it() {
    let home = home("fs-reach-subtree");
    fs::create_dir_all(home.join("Box/inner")).unwrap();
    fs::write(home.join("Box/inner/key.txt"), "k").unwrap();
    fs::write(home.join("Box/a.txt"), "a").unwrap();
    fs::create_dir_all(home.join("Out")).unwrap();
    let core = Core::new(roots(&home)).with_prompter(NeverAsk);
    let both = |paths: Value| json!({ "permission": "fs:read", "paths": paths });
    grant(&core, NOTES, both(json!(["~/Box", "~/Box/**", "~/Out/**"])));
    grant(
        &core,
        NOTES,
        json!({ "permission": "fs:write", "paths": ["~/Box", "~/Box/**", "~/Out/**"] }),
    );
    let read_of = |paths: Value| both(paths);
    let write_of = |paths: Value| json!({ "permission": "fs:write", "paths": paths });
    let copy = |from_scope: Value, scope: Value, to: &str| {
        let params = json!({ "from": "~/Box", "to": to, "fromScope": from_scope, "scope": scope });
        call(&core, NOTES, "fs.copy", params)
    };
    // The folder's path alone does not reach what it holds.
    let narrow = copy(
        read_of(json!(["~/Box"])),
        write_of(json!(["~/Out/**"])),
        "~/Out/Box",
    );
    assert_eq!(narrow.unwrap_err().code, ErrorCode::PermissionDenied);
    assert!(
        copy(
            read_of(json!(["~/Box/**"])),
            write_of(json!(["~/Out/**"])),
            "~/Out/Box"
        )
        .is_ok()
    );
    // A file needs no more than its own path.
    let file = json!({ "from": "~/Box/a.txt", "to": "~/Out/a.txt",
        "fromScope": read_of(json!(["~/Box/a.txt"])), "scope": write_of(json!(["~/Out/**"])) });
    assert!(call(&core, NOTES, "fs.copy", file).is_ok());

    let watch = |paths: Value, recursive: bool| {
        let params = json!({ "path": "~/Box", "recursive": recursive, "scope": read_of(paths) });
        call(&core, NOTES, "fs.watch", params)
    };
    assert_eq!(
        watch(json!(["~/Box"]), true).unwrap_err().code,
        ErrorCode::PermissionDenied
    );
    assert!(watch(json!(["~/Box"]), false).is_ok());
    assert!(watch(json!(["~/Box/**"]), true).is_ok());

    let moved = json!({ "from": "~/Box", "to": "~/Out/Moved", "scope": write_of(json!(["~/Box", "~/Out/**"])) });
    assert_eq!(
        call(&core, NOTES, "fs.rename", moved).unwrap_err().code,
        ErrorCode::PermissionDenied
    );
    let trashed = json!({ "path": "~/Box", "scope": write_of(json!(["~/Box"])) });
    assert_eq!(
        call(&core, NOTES, "fs.trash", trashed).unwrap_err().code,
        ErrorCode::PermissionDenied
    );
}

#[cfg(unix)]
#[test]
fn a_pipe_or_a_device_is_not_read_as_a_file() {
    let home = home("fs-reach-special");
    let core = Core::new(roots(&home)).with_prompter(NeverAsk);
    grant(
        &core,
        NOTES,
        json!({ "permission": "fs:read", "paths": ["/dev/**"] }),
    );
    let refused = read(&core, NOTES, "/dev/zero", "/dev/**").unwrap_err();
    assert_eq!(
        refused.code,
        ErrorCode::InvalidParams,
        "{}",
        refused.message
    );
}
