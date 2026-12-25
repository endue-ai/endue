//! Changing the files of the folder a conversation works in (ADR 0892), through turns with a
//! scripted brain: text replaced, files written and patched, all of a call or nothing, and what is
//! kept from her.

mod support;
mod work_desk;

#[cfg(unix)]
use std::fs;

use serde_json::{Value, json};
use support::*;
use work_desk::edits::*;
use work_desk::*;

#[test]
fn an_edit_replaces_the_text_it_names_and_asks_nothing() {
    let desk = editing("change-edit");
    let steps = desk.say(
        "인사말 바꿔줘",
        vec![
            calls(EDIT, edit("src/greet.rs", "hi {who}", "안녕 {who}")),
            says("바꿨어요."),
        ],
    );
    let (said, failed) = desk.result();
    assert!(!failed, "{said}");
    assert_eq!(said, "src/greet.rs: +1 -1, line 2 now.");
    let greet = desk.file("src/greet.rs").unwrap();
    assert!(greet.contains("println!(\"안녕 {who}\");"), "{greet}");
    assert!(desk.person.asked().is_empty(), "the folder was the yes");
    let gist = steps.iter().find_map(|step| step["tool"]["gist"].as_str());
    assert_eq!(gist, Some("src/greet.rs +1 −1"), "{steps:#?}");
}

#[test]
fn an_edit_that_misses_changes_nothing_and_says_where_to_look() {
    let desk = editing("change-miss");
    let before = desk.file("src/greet.rs");
    let two = json!({ "path": "src/greet.rs", "edits": [
        { "old": "hi {who}", "new": "yo {who}" },
        { "old": "not there at all", "new": "x" }
    ] });
    let (said, failed) = desk.runs(EDIT, two);
    assert!(
        failed && said.contains("edit 2") && said.contains("Nothing was changed"),
        "{said}"
    );
    assert_eq!(desk.file("src/greet.rs"), before, "all of a call or none");
    let (said, failed) = desk.runs(EDIT, edit("src/none.rs", "a", "b"));
    assert!(failed && said.contains("there is no src/none.rs"), "{said}");
    let (said, failed) = desk.runs(EDIT, edit("src", "a", "b"));
    assert!(failed && said.contains("src is a folder"), "{said}");
}

#[test]
fn a_file_not_read_to_its_end_is_not_written_over() {
    let desk = editing("change-over");
    let over = |text: &str| json!({ "path": "README.md", "content": text });
    let (said, failed) = desk.runs(WRITE, over("# New\n"));
    assert!(failed && said.contains("you have not read it"), "{said}");
    desk.runs(READ, json!({ "path": "README.md", "lines": 1 }));
    let (said, failed) = desk.runs(WRITE, over("# New\n"));
    assert!(failed && said.contains("only to line 1"), "{said}");

    desk.runs(READ, json!({ "path": "README.md" }));
    // The person writes in it meanwhile.
    put(&desk.app(), "README.md", "# App\n\n내가 쓴 줄\n");
    let (said, failed) = desk.runs(WRITE, over("# New\n"));
    assert!(
        failed && said.contains("it was changed since you read it"),
        "{said}"
    );
    assert_eq!(
        desk.file("README.md").unwrap(),
        "# App\n\n내가 쓴 줄\n",
        "what the person wrote is still there"
    );

    desk.runs(READ, json!({ "path": "README.md" }));
    let (said, failed) = desk.runs(WRITE, over("# New\n"));
    assert!(!failed, "{said}");
    // What she wrote she knows, so she may write it again.
    let (said, failed) = desk.runs(WRITE, over("# Newer\n"));
    assert!(!failed, "{said}");
    assert_eq!(desk.file("README.md").unwrap(), "# Newer\n");
}

#[test]
fn a_new_file_comes_with_its_folders_and_goes_with_them() {
    let desk = editing("change-new");
    let events = desk.core.events().subscribe_addressed();
    let new = json!({ "path": "docs/한글/첫 글.md", "content": "안녕\n두 줄\n" });
    let (said, failed) = desk.runs(WRITE, new);
    assert!(!failed, "{said}");
    assert_eq!(said, "docs/한글/첫 글.md: a new file, 2 lines.");
    assert_eq!(
        changed(&events),
        json!([{ "path": "docs/한글/첫 글.md", "change": "added", "added": 2, "removed": 0 }])
    );
    assert_eq!(desk.file("docs/한글/첫 글.md").unwrap(), "안녕\n두 줄\n");

    let undone = desk.undo(false);
    assert_eq!(undone["done"], json!(["docs/한글/첫 글.md"]), "{undone}");
    assert!(!desk.app().join("docs").exists(), "nor its folders");
    let again = desk.undo(true);
    assert_eq!(again["done"], json!(["docs/한글/첫 글.md"]), "{again}");
    assert_eq!(desk.file("docs/한글/첫 글.md").unwrap(), "안녕\n두 줄\n");
    desk.undo(false);
    assert!(!desk.app().join("docs").exists());
}

const MANY: &str = "*** Begin Patch
*** Update File: src/main.rs
@@ fn main() {
-    greet(\"you\");
+    greet(\"모두\");
+    greet(\"you\");
*** Update File: src/greet.rs
*** Move to: src/hello/mod.rs
 pub fn greet(who: &str) {
-    println!(\"hi {who}\");
+    println!(\"hello {who}\");
 }
*** Add File: docs/how.md
+# How
*** Delete File: README.md
*** End Patch";

#[test]
fn a_patch_changes_several_files_and_one_undo_takes_all_back() {
    let desk = editing("change-patch");
    let before = |path: &str| desk.file(path);
    let (main, greet, readme) = (
        before("src/main.rs"),
        before("src/greet.rs"),
        before("README.md"),
    );
    let events = desk.core.events().subscribe_addressed();
    let (said, failed) = desk.runs(PATCH, json!({ "patch": MANY }));
    assert!(!failed, "{said}");
    assert_eq!(
        said,
        "M src/main.rs +1\nR src/greet.rs -> src/hello/mod.rs +1 -1\nA docs/how.md +1\n\
         D README.md -3"
    );
    assert_eq!(
        changed(&events)[1],
        json!({ "path": "src/greet.rs", "to": "src/hello/mod.rs", "change": "moved",
            "added": 1, "removed": 1 })
    );
    assert!(before("README.md").is_none() && before("src/greet.rs").is_none());
    assert!(before("src/hello/mod.rs").unwrap().contains("hello {who}"));

    let undone = desk.undo(false);
    assert!(undone.get("error").is_none(), "{undone}");
    assert_eq!(before("src/main.rs"), main);
    assert_eq!(before("src/greet.rs"), greet);
    assert_eq!(before("README.md"), readme);
    assert!(!desk.app().join("docs").exists() && !desk.app().join("src/hello").exists());
    desk.undo(true);
    assert!(before("README.md").is_none());
    assert!(before("src/hello/mod.rs").unwrap().contains("hello {who}"));
}

#[test]
fn a_patch_that_fails_half_way_changes_nothing() {
    let desk = editing("change-half");
    let main = desk.file("src/main.rs");
    let patch = |last: &str| {
        json!({ "patch": format!("*** Begin Patch\n*** Add File: docs/how.md\n+x\n\
            *** Update File: src/main.rs\n-    greet(\"you\");\n+    greet(\"me\");\n{last}\n\
            *** End Patch") })
    };
    for (last, why) in [
        (
            "*** Update File: src/greet.rs\n-nowhere\n+x",
            "src/greet.rs: hunk 1",
        ),
        ("*** Delete File: none.md", "there is no none.md"),
        (
            "*** Add File: README.md\n+x",
            "there is a README.md already",
        ),
        ("*** Add File: ../out.md\n+x", "outside"),
        ("*** Add File: .git/hooks/pre-commit\n+x", "git's own"),
    ] {
        let (said, failed) = desk.runs(PATCH, patch(last));
        assert!(failed && said.contains(why), "{last}: {said}");
        assert_eq!(desk.file("src/main.rs"), main);
        assert!(!desk.app().join("docs").exists());
    }
}

#[cfg(unix)]
#[test]
fn a_file_the_disk_refuses_takes_the_others_back_with_it() {
    use std::os::unix::fs::PermissionsExt;
    let desk = editing("change-disk");
    let locked = desk.app().join("locked");
    put(&desk.app(), "locked/a.txt", "a\n");
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o555)).unwrap();
    if fs::write(locked.join("probe"), "x").is_ok() {
        // Whoever runs this may write anywhere: the disk refuses nothing.
        return;
    }
    let patch = "*** Begin Patch\n*** Delete File: README.md\n*** Add File: docs/how.md\n+x\n\
        *** Update File: locked/a.txt\n-a\n+b\n*** End Patch";
    let (said, failed) = desk.runs(PATCH, json!({ "patch": patch }));
    fs::set_permissions(&locked, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(failed, "{said}");
    assert!(desk.file("README.md").is_some() && !desk.app().join("docs").exists());
}

#[test]
fn a_files_coding_line_ends_and_rights_stay_as_they_were() {
    let desk = editing("change-kept");
    put(&desk.app(), "win.txt", "\u{feff}one\r\ntwo\r\n");
    put(&desk.app(), "run.sh", "#!/bin/sh\necho one\n");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::Permissions::from_mode(0o755);
        fs::set_permissions(desk.app().join("run.sh"), mode).unwrap();
    }
    desk.runs(EDIT, edit("win.txt", "one\ntwo", "1\n2\n3"));
    assert_eq!(desk.file("win.txt").unwrap(), "\u{feff}1\r\n2\r\n3\r\n");
    let moved = "*** Begin Patch\n*** Update File: run.sh\n*** Move to: bin/run.sh\n\
        -echo one\n+echo two\n*** End Patch";
    let (said, failed) = desk.runs(PATCH, json!({ "patch": moved }));
    assert!(!failed, "{said}");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = |path: &str| {
            let file = fs::metadata(desk.app().join(path)).unwrap();
            file.permissions().mode() & 0o777
        };
        assert_eq!(mode("bin/run.sh"), 0o755, "still a program where it moved");
        desk.undo(false);
        assert_eq!(mode("run.sh"), 0o755, "and where it came back to");
    }
}

#[test]
fn a_file_with_secrets_waits_for_the_person_each_by_its_own_name() {
    let desk = editing("change-secret");
    put(&desk.app(), ".env", "TOKEN=abc\n");
    put(&desk.app(), "server.pem", "KEY\n");
    // A wide grant to read, made for something else, is no yes.
    grant(
        &desk.core,
        ERIS,
        json!({ "permission": "fs:read", "paths": ["~/Project/**"] }),
    );
    desk.person.will_say(&[false, true]);
    let (said, failed) = desk.runs(EDIT, edit(".env", "abc", "def"));
    assert!(failed && said.contains("holds secrets"), "{said}");
    assert!(!said.contains("TOKEN"), "nothing of it is told");
    assert_eq!(desk.file(".env").unwrap(), "TOKEN=abc\n");
    let (said, failed) = desk.runs(READ, json!({ "path": "server.pem" }));
    assert!(!failed && said.contains("KEY"), "{said}");
    let asked = desk.person.asked();
    let paths: Vec<&Value> = asked.iter().map(|(scope, _)| &scope["paths"]).collect();
    assert_eq!(
        paths,
        [
            &json!(["~/Project/app/.env"]),
            &json!(["~/Project/app/server.pem"])
        ]
    );
    // Allowed for the session: not asked again.
    desk.runs(READ, json!({ "path": "server.pem" }));
    assert!(desk.person.asked().is_empty());
    // A new one tells her nothing.
    let new = json!({ "path": ".env.local", "content": "A=1\n" });
    let (said, failed) = desk.runs(WRITE, new);
    assert!(!failed && desk.person.asked().is_empty(), "{said}, unasked");
}

#[test]
fn to_read_only_the_changing_tools_are_not_there() {
    let desk = desk("change-read");
    desk.give(APP, "read");
    desk.say("고쳐줘", vec![calls(EDIT, edit("README.md", "App", "앱"))]);
    let offered = desk.offered();
    for name in [EDIT, WRITE, PATCH] {
        assert!(!offered.iter().any(|tool| tool == name), "{offered:?}");
    }
    let (said, failed) = desk.result();
    assert!(failed && said.contains("only read"), "{said}");
    assert!(desk.file("README.md").unwrap().starts_with("# App"));
    desk.give(APP, "edit");
    desk.say("이제 고쳐줘", vec![]);
    let offered = desk.offered();
    for name in [EDIT, WRITE, PATCH] {
        assert!(offered.iter().any(|tool| tool == name), "{offered:?}");
    }
}
