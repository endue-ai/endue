//! What a command's answer says of what the confinement refused it.

use std::path::PathBuf;

use super::*;

fn write(path: &str) -> Refusal {
    Refusal::Write(PathBuf::from(path))
}

fn read(path: &str) -> Refusal {
    Refusal::Read(PathBuf::from(path))
}

#[test]
fn a_refusal_is_told_when_it_was_in_the_way() {
    let home = Path::new("/Users/a");
    let heard = [Refusal::Connect {
        host: "127.0.0.1".to_owned(),
        port: 80,
    }];
    let told = |how, end: &str| noted(how, end, &heard, home).unwrap_or_default();
    let asks = r#"outside {"hosts":["localhost"]}"#;
    assert!(told(How::Failed, "curl: (7) failed").contains(asks));
    assert!(told(How::Runs, "").contains(asks));
    // A look for a newer version that a run did without is nothing to ask for; the desk's own
    // refusal printed as if a server had said it is.
    assert_eq!(told(How::Over, "ok 12 tests"), "");
    let answered = format!("{TURNED_AWAY}: this program was not let reach 127.0.0.1");
    assert!(told(How::Over, &answered).contains(asks));
}

#[test]
fn a_failure_no_refusal_explains_is_told_by_its_words() {
    let said = |how, end: &str| noted(how, end, &[], Path::new("/Users/a"));
    let general = said(How::Failed, "touch: x: operation not permitted").unwrap();
    assert!(general.contains("It runs confined"), "{general}");
    assert_eq!(said(How::Failed, "2 tests failed"), None);
    assert_eq!(said(How::Over, "touch: x: Operation not permitted"), None);
    let nested = "sandbox-exec: sandbox_apply: operation not permitted";
    let nested = said(How::Failed, nested).unwrap();
    assert!(nested.contains("--disable-sandbox"), "{nested}");
}

#[test]
fn a_pipe_that_ends_well_does_not_hide_what_was_refused() {
    let home = Path::new("/Users/a");
    let listed = "ls: /Users/a/Documents: Operation not permitted\n0\n";
    let heard = [read("/Users/a/Documents")];
    let told = noted(How::Over, listed, &heard, home).unwrap();
    assert!(told.contains(r#"{"read":["~/Documents"]}"#), "{told}");
    let started = [Refusal::Other("forbidden-exec-sugid /bin/ps".to_owned())];
    let told = noted(
        How::Over,
        "bash: /bin/ps: Operation not permitted",
        &started,
        home,
    );
    assert!(told.unwrap().contains(r#"{"all":true}"#));
    // One that went on without a file and says nothing of it needs nothing.
    assert_eq!(noted(How::Over, "ok", &heard, home), None);
}

#[test]
fn a_file_only_its_program_says_was_refused_is_told() {
    let home = Path::new("/Users/a");
    for (line, asks) in [
        (
            "fatal: unable to access '/Users/a/.gitconfig': Operation not permitted",
            "~/.gitconfig",
        ),
        ("cat: /Users/a/.zshrc: Operation not permitted", "~/.zshrc"),
        (
            "PermissionError: [Errno 1] Operation not permitted: '/Users/a/내 문서/a b.txt'",
            "~/내 문서",
        ),
        (
            "Error: EPERM: operation not permitted, open \"/Users/a/note.txt\"",
            "~/note.txt",
        ),
        (
            "cannot read /Users/a/.config/gh/config.yml, Operation not permitted",
            "~/.config/gh",
        ),
    ] {
        for how in [How::Failed, How::Over] {
            let told = noted(how, &format!("a\n{line}\nb"), &[], home).unwrap();
            let asks = format!(r#"{{"read":["{asks}"]}}"#);
            assert!(told.contains(&asks), "{line}: {told}");
        }
    }
    // Not one in the system, in the folder by a name from there, the home folder itself or one with
    // secrets, whose name any program can print.
    for line in [
        "cat: /Users/a/.ssh/id_ed25519: Operation not permitted",
        "cat: /Users/a/.netrc: Operation not permitted",
        "bash: /usr/bin/env: Operation not permitted",
        "touch: src/a.rs: Operation not permitted",
        "ls: /Users/a: Operation not permitted",
        "Operation not permitted",
        "/Users/a/Documents: No such file or directory",
    ] {
        assert_eq!(noted(How::Over, line, &[], home), None, "{line}");
    }
    // What the system told of comes first: it knows whether the file was to be changed.
    let line = "touch: /Users/a/Documents/x: Operation not permitted";
    let told = noted(How::Failed, line, &[write("/Users/a/Documents/x")], home).unwrap();
    assert!(told.contains(r#"{"write":["~/Documents"]}"#), "{told}");
}

#[test]
fn opening_an_app_or_a_page_takes_the_persons_own_rights() {
    let home = Path::new("/Users/a");
    let open = "The application TextEdit cannot be opened, error=\"kLSUnknownErr\"";
    let told = noted(How::Failed, open, &[], home).unwrap();
    assert!(told.contains(r#"{"all":true}"#), "{told}");
}

/// macOS tells of `ps` with neither a path nor whose it was: what the shell prints is all there is.
#[cfg(unix)]
#[test]
fn a_program_that_takes_other_rights_needs_the_persons_own() {
    use std::os::unix::fs::PermissionsExt;
    let folder = std::env::temp_dir().join(crate::unguessable::id("desk-rights", 0));
    std::fs::create_dir_all(&folder).unwrap();
    let ps = folder.join("ps");
    let line = format!("/bin/bash: {}: Operation not permitted", ps.display());
    let told = |how| noted(how, &line, &[], Path::new("/Users/a")).unwrap_or_default();
    for (mode, all) in [(0o755, false), (0o4755, true)] {
        std::fs::write(&ps, "").unwrap();
        std::fs::set_permissions(&ps, std::fs::Permissions::from_mode(mode)).unwrap();
        for how in [How::Failed, How::Over] {
            assert_eq!(told(how).contains(r#"{"all":true}"#), all, "{mode:o}");
        }
    }
    std::fs::remove_dir_all(&folder).unwrap();
}
