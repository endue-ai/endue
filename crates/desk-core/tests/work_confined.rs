//! Programs Eris runs in the folder a conversation works in, kept to it by macOS (ADR 0892), through
//! turns with a scripted brain: what they reach unasked, what is refused and how the answer says to
//! ask for it, and what the person's yes opens. macOS only.
#![cfg(target_os = "macos")]

mod support;
mod work_desk;

use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;

use serde_json::{Value, json};
use work_desk::lines::{RUN, line};
use work_desk::*;

fn working(tag: &str, access: &str) -> Desk {
    let desk = desk(tag);
    desk.give(APP, access);
    desk
}

fn past(command: &str, outside: Value) -> Value {
    json!({ "command": command, "outside": outside, "why": "테스트에 필요해요" })
}

/// Runs `command` as one that must not get what it wants; what the answer says.
fn refused(desk: &Desk, command: &str) -> String {
    let (said, _) = desk.runs(RUN, line(command));
    assert!(said.starts_with("Exit code "), "{command}: {said}");
    assert!(!said.starts_with("Exit code 0"), "{command}: {said}");
    said
}

fn works(desk: &Desk, args: Value) -> String {
    let (said, _) = desk.runs(RUN, args);
    assert!(said.starts_with("Exit code 0"), "{said}");
    said
}

/// How often the person was asked since the last time.
fn asked(desk: &Desk) -> usize {
    desk.person.asked().len()
}

#[test]
fn work_in_the_folder_and_its_temporary_files_ask_nothing() {
    let desk = working("confined-in", "edit");
    asked(&desk);
    let said = works(&desk, line("echo built > out.txt && cat out.txt README.md"));
    assert!(said.contains("built\n# App"), "{said}");
    assert!(
        said.contains("[changed in the folder: A out.txt]"),
        "{said}"
    );
    works(
        &desk,
        line(
            "t=$(mktemp) && echo a > \"$t\" && echo b > \"$TMPDIR/b\" && cat \"$t\" \"$TMPDIR/b\"",
        ),
    );
    // What one line left in the temporary folder is there for the next.
    assert!(works(&desk, line("cat \"$TMPDIR/b\"")).contains("\nb"));
    assert_eq!(asked(&desk), 0);
}

#[test]
fn a_file_elsewhere_is_refused_and_the_answer_says_how_to_ask() {
    let desk = working("confined-read", "edit");
    asked(&desk);
    let hello = desk.home.join("Documents/hello.md").display().to_string();
    let said = refused(&desk, &format!("cat '{hello}'"));
    assert!(
        said.contains("The confinement refused it to read"),
        "{said}"
    );
    assert!(
        said.contains(r#"outside {"read":["~/Documents"]}"#),
        "{said}"
    );
    let said = refused(&desk, &format!("echo x > '{hello}'"));
    assert!(
        said.contains(r#"outside {"write":["~/Documents"]}"#),
        "{said}"
    );
    assert_eq!(asked(&desk), 0, "nothing asks by itself");

    let read = past(
        &format!("cat '{hello}'"),
        json!({ "read": ["~/Documents"] }),
    );
    assert!(works(&desk, read).contains("# Hello"));
    assert_eq!(asked(&desk), 1);
    desk.person.will_say(&[false]);
    let write = json!({ "write": ["~/Documents"] });
    let (said, failed) = desk.runs(RUN, past(&format!("echo x > '{hello}'"), write));
    assert!(failed && said.contains("did not let this run"), "{said}");
    assert_eq!(fs::read_to_string(&hello).unwrap(), "# Hello");
}

#[test]
fn a_refusal_is_told_where_the_program_hides_it() {
    let desk = working("confined-hid", "edit");
    asked(&desk);
    // A pipe ends as its last part does.
    let said = works(&desk, line("ls ~/Documents | head -2"));
    let documents = r#"outside {"read":["~/Documents"]}"#;
    assert!(said.contains(documents), "{said}");
    let said = works(&desk, line("ps aux | wc -l"));
    assert!(said.contains(r#"outside {"all":true}"#), "{said}");
    // git only looks whether it may read its settings, which the system says nothing of.
    put(&desk.home, "Documents/gitconfig", "[user]\n");
    let said = refused(
        &desk,
        "GIT_CONFIG_GLOBAL=~/Documents/gitconfig git init -q made",
    );
    assert!(said.contains(documents), "{said}");
    // Apple's Python is refused a compiled file for each module it reads before its port, in a folder
    // every home has.
    fs::create_dir_all(desk.home.join("Library/Caches")).unwrap();
    let serve = "/usr/bin/python3 -m http.server --bind 127.0.0.1 48911";
    let said = refused(&desk, serve);
    let local = r#"outside {"hosts":["localhost"]}"#;
    assert!(said.contains(local), "{said}");
    assert_eq!(asked(&desk), 0);
}

#[test]
fn what_only_works_with_everything_is_said_before_the_person_is_asked() {
    let desk = working("confined-all", "edit");
    asked(&desk);
    for command in ["sudo -n true", "killall NobodyOfThatName"] {
        let (said, failed) = desk.runs(RUN, line(command));
        assert!(failed && said.contains(r#"{"all":true}"#), "{said}");
    }
    assert_eq!(asked(&desk), 0);
    desk.runs(
        RUN,
        past("killall NobodyOfThatName", json!({ "all": true })),
    );
    assert_eq!(asked(&desk), 1);
}

/// A server on this computer that answers `served` to anyone, and its port.
fn server() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let _ = stream.read(&mut [0; 4096]);
            let answer = "HTTP/1.1 200 OK\r\nContent-Length: 6\r\nConnection: close\r\n\r\nserved";
            let _ = stream.write_all(answer.as_bytes());
        }
    });
    port
}

#[test]
fn no_host_and_no_local_port_is_reached_unless_the_person_let_it() {
    let desk = working("confined-net", "edit");
    asked(&desk);
    let get = format!("curl -sS --max-time 5 http://127.0.0.1:{}/", server());
    // curl prints what the desk's proxy answers and ends well: the answer says whose words they are.
    let (said, _) = desk.runs(RUN, line(&get));
    assert!(
        !said.contains("served") && said.contains(r#"outside {"hosts":["localhost"]}"#),
        "{said}"
    );
    let said = refused(&desk, "curl -sS --max-time 5 https://example.com/");
    assert!(
        said.contains(r#"outside {"hosts":["example.com"]}"#),
        "{said}"
    );
    assert_eq!(asked(&desk), 0);
    let local = past(&get, json!({ "hosts": ["localhost"] }));
    assert!(works(&desk, local).contains("served"));
    assert_eq!(asked(&desk), 1);
}

#[test]
fn secrets_in_the_folder_stay_shut_until_one_is_named() {
    let desk = working("confined-secret", "edit");
    put(&desk.app(), ".env", "TOKEN=abc123\n");
    asked(&desk);
    for command in ["cat .env", "cat .ENV", "grep -r TOKEN .", "cp .env copied"] {
        let (said, _) = desk.runs(RUN, line(command));
        assert!(!said.contains("abc123"), "{command}: {said}");
    }
    assert!(!desk.app().join("copied").exists());
    let said = refused(&desk, "cat .env");
    assert!(said.contains(r#""read":["~/Project/app/.env"]"#), "{said}");
    let one = json!({ "read": ["~/Project/app/.env"] });
    assert!(works(&desk, past("cat .env", one)).contains("abc123"));
    assert_eq!(asked(&desk), 1);
}

#[test]
fn nothing_beside_the_home_folder_is_read_though_bin_is_on_the_path() {
    let desk = working("confined-disk", "edit");
    let path = std::env::var_os("PATH").unwrap();
    assert!(std::env::split_paths(&path).any(|dir| dir.ends_with("bin")));
    let beside = desk.home.with_extension("beside");
    fs::write(&beside, "of nobody's folder").unwrap();
    let said = refused(&desk, &format!("cat '{}'", beside.display()));
    fs::remove_file(&beside).unwrap();
    assert!(!said.contains("of nobody's folder"), "{said}");
    assert!(works(&desk, line("ls /bin/ls")).contains("/bin/ls"));
}

#[test]
fn a_folder_to_read_is_not_changed_by_its_programs() {
    let desk = working("confined-look", "read");
    asked(&desk);
    assert!(works(&desk, line("grep -rn greet src")).contains("src/greet.rs"));
    refused(&desk, "echo x > new.txt");
    refused(&desk, "echo x >> README.md");
    assert!(!desk.app().join("new.txt").exists());
    assert_eq!(
        fs::read_to_string(desk.app().join("README.md")).unwrap(),
        "# App\n\nA small app.\n"
    );
    assert_eq!(asked(&desk), 0);
}

#[test]
fn git_works_and_what_it_runs_later_stays() {
    let desk = working("confined-git", "edit");
    asked(&desk);
    works(&desk, line("/usr/bin/git init -q"));
    let me = "-c user.name=a -c user.email=a@example.com";
    works(
        &desk,
        line(&format!("git add -A && git {me} commit -q -m one")),
    );
    assert!(works(&desk, line("git log --oneline")).contains("one"));
    refused(&desk, "echo 'echo hi' > .git/hooks/pre-commit");
    refused(&desk, "echo '[core]' >> .git/config");
    assert!(!desk.app().join(".git/hooks/pre-commit").exists());
    assert_eq!(asked(&desk), 0);
}

#[test]
fn with_no_confinement_each_line_waits_for_the_person() {
    let desk = working("confined-not", "edit");
    asked(&desk);
    let hello = desk.home.join("Documents/hello.md").display().to_string();
    let read = past(&format!("cat '{hello}'"), json!({ "all": true }));
    for _ in 0..2 {
        assert!(works(&desk, read.clone()).contains("# Hello"));
        assert_eq!(asked(&desk), 1, "every time");
    }
    desk.person.will_say(&[false]);
    let (said, failed) = desk.runs(RUN, read);
    assert!(failed && !said.contains("# Hello"), "{said}");
}
