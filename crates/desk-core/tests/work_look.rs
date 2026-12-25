//! Looking in the folder a conversation works in (ADR 0892), through turns with a scripted brain:
//! files read with their line numbers a part at a time, folders listed, pictures seen, search
//! inside files and by name, and what is never shown: files outside the folder and secrets.

mod support;
mod work_desk;

use std::fs;

use serde_json::json;
use work_desk::*;

/// A desk whose conversation may read `~/Project/app`.
fn reading(tag: &str) -> Desk {
    let desk = desk(tag);
    desk.give(APP, "read");
    desk
}

#[test]
fn a_long_file_is_read_a_part_at_a_time() {
    let desk = reading("look-long");
    let text: String = (1..=5_000).map(|n| format!("줄 {n}\n")).collect();
    put(&desk.app(), "긴 파일.txt", text);
    let (first, _) = desk.runs("desk_work_read", json!({ "path": "긴 파일.txt" }));
    assert!(first.starts_with("1: 줄 1\n2: 줄 2\n"), "{first}");
    let last = first.lines().last().unwrap();
    assert!(
        last.contains("of 5000") && last.contains("read on with from 2001"),
        "{last}"
    );
    let part = json!({ "path": "긴 파일.txt", "from": 4_999, "lines": 10 });
    let (end, _) = desk.runs("desk_work_read", part);
    assert_eq!(
        end,
        "4999: 줄 4999\n5000: 줄 5000\n[lines 4999 to 5000 of 5000]"
    );
    let (past, failed) = desk.runs(
        "desk_work_read",
        json!({ "path": "긴 파일.txt", "from": 6_000 }),
    );
    assert!(!failed && past.contains("5000 lines"), "{past}");
}

#[test]
fn a_whole_long_answer_reaches_the_brain_with_how_to_go_on() {
    let desk = reading("look-wide");
    // 60 KB on few lines: cut by size, not by lines, and never by the turn's usual share.
    let text: String = (0..600)
        .map(|n| format!("{n:05} {}\n", "x".repeat(94)))
        .collect();
    put(&desk.app(), "wide.txt", text);
    let (part, _) = desk.runs("desk_work_read", json!({ "path": "wide.txt" }));
    assert!(part.len() > 30_000 && part.len() < 42_000, "{}", part.len());
    assert!(
        part.lines().last().unwrap().contains("read on with from"),
        "{part}"
    );
    assert!(!part.contains("more bytes not shown"));
}

#[test]
fn a_folder_is_listed_and_a_picture_is_seen() {
    let desk = reading("look-list");
    put(&desk.app(), ".gitignore", "target\n");
    fs::create_dir_all(desk.app().join("target")).unwrap();
    let (list, _) = desk.runs("desk_work_read", json!({ "path": "." }));
    for name in ["AGENTS.md", "README.md", "src/", "target/ (ignored)"] {
        assert!(
            list.lines().any(|line| line.ends_with(name)),
            "{name}: {list}"
        );
    }
    const DOT: &[u8] = &[
        0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, b'I', b'H', b'D', b'R',
    ];
    put(&desk.app(), "logo.png", DOT);
    desk.say(
        "로고 봐줘",
        vec![calls("desk_work_read", json!({ "path": "logo.png" }))],
    );
    let result = desk.results().remove(0);
    assert!(result.is_error.is_none());
    assert_eq!(
        result.content.unwrap().len(),
        1,
        "it goes as a picture, not as text"
    );
    assert!(
        !result.output.to_string().contains("iVBOR"),
        "{}",
        result.output
    );

    put(&desk.app(), "data.bin", [0u8, 1, 2, 3, 255, 0]);
    let (text, failed) = desk.runs("desk_work_read", json!({ "path": "data.bin" }));
    assert!(failed && text.contains("not text"), "{text}");
}

#[test]
fn matches_are_found_a_page_at_a_time() {
    let desk = reading("look-search");
    let many: String = (1..=250)
        .map(|n| format!("let value{n} = greet({n});\n"))
        .collect();
    put(&desk.app(), "src/many.rs", many);
    let one = json!({ "pattern": "greet\\(who", "around": 1 });
    let (found, _) = desk.runs("desk_work_search", one);
    assert_eq!(
        found,
        "src/greet.rs\n1: pub fn greet(who: &str) {\n2-     println!(\"hi {who}\");"
    );
    let first = json!({ "pattern": "value\\d+", "glob": "*.rs" });
    let (page, _) = desk.runs("desk_work_search", first);
    assert!(page.contains("100: let value100"), "{page}");
    assert!(page.contains("go on with from 101"), "{page}");
    let last = json!({ "pattern": "value\\d+", "from": 201 });
    let (page, _) = desk.runs("desk_work_search", last);
    assert!(
        page.contains("250: let value250") && !page.contains("go on with"),
        "{page}"
    );
    let (none, failed) = desk.runs("desk_work_search", json!({ "pattern": "nothing here" }));
    assert_eq!((none.as_str(), failed), ("Nothing matches.", false));
    // No regular expression, or one with what this search does not know: it is looked for as it is
    // written, which is said before what was found, so that nothing is not taken for nothing there.
    let written = "[The pattern is no regular expression this search reads";
    for (pattern, found) in [
        ("greet(who", "\nsrc/greet.rs\n"),
        ("let (?!a)", "\nNothing matches."),
    ] {
        let (plain, _) = desk.runs("desk_work_search", json!({ "pattern": pattern }));
        assert!(
            plain.starts_with(written) && plain.contains(found),
            "{plain}"
        );
    }
}

#[test]
fn files_are_found_by_name_and_reads_run_side_by_side() {
    let desk = reading("look-find");
    let (found, _) = desk.runs("desk_work_find", json!({ "glob": "*.rs" }));
    assert_eq!(found, "src/greet.rs\nsrc/main.rs");
    let steps = desk.say(
        "둘 다 읽어줘",
        vec![together(&[
            ("desk_work_read", json!({ "path": "src/main.rs" })),
            ("desk_work_read", json!({ "path": "src/greet.rs" })),
            ("desk_work_find", json!({ "glob": "*.md" })),
        ])],
    );
    let kinds: Vec<&str> = steps.iter().map(|s| s["kind"].as_str().unwrap()).collect();
    let tools = kinds.iter().filter(|k| **k == "tool").count();
    assert_eq!(tools, 3);
    // Each row of the turn's card says what it was, in a few characters.
    let gists: Vec<_> = steps
        .iter()
        .filter(|s| s["kind"] == "tool-result")
        .collect();
    let mut gists: Vec<_> = gists.iter().map(|s| s["tool"]["gist"].clone()).collect();
    gists.sort_by_key(ToString::to_string);
    assert_eq!(gists, ["*.md · 2", "src/greet.rs", "src/main.rs"]);
    let outputs = desk.results();
    assert_eq!(outputs.len(), 3);
    assert!(outputs[0].output.as_str().unwrap().contains("fn main"));
}

#[test]
fn nothing_outside_the_folder_is_shown() {
    let desk = reading("look-outside");
    put(&desk.home, "secret plan.txt", "the plan");
    #[cfg(unix)]
    std::os::unix::fs::symlink(
        desk.home.join("secret plan.txt"),
        desk.app().join("plan.txt"),
    )
    .unwrap();
    let plan = desk.home.join("secret plan.txt").display().to_string();
    for path in [
        "../../secret plan.txt",
        "~/secret plan.txt",
        &plan,
        "plan.txt",
        "src/../../other",
    ] {
        let (text, failed) = desk.runs("desk_work_read", json!({ "path": path }));
        assert!(failed, "{path}: {text}");
        assert!(!text.contains("the plan"), "{text}");
    }
    for name in ["desk_work_search", "desk_work_find"] {
        let args = json!({ "pattern": "the plan", "glob": "*", "path": "../.." });
        let args = if name.ends_with("find") {
            json!({ "glob": "*", "path": "../.." })
        } else {
            args
        };
        assert!(desk.runs(name, args).1, "{name}");
    }
    let (found, _) = desk.runs("desk_work_search", json!({ "pattern": "the plan" }));
    assert_eq!(found, "Nothing matches.");
}

#[test]
fn secrets_are_not_read_without_the_persons_yes_nor_found() {
    let desk = reading("look-secrets");
    desk.person.will_say(&[false]);
    put(&desk.app(), ".env", "TOKEN=abc123\n");
    put(&desk.app(), ".env.example", "TOKEN=\n");
    let (text, failed) = desk.runs("desk_work_read", json!({ "path": ".env" }));
    assert!(failed && !text.contains("abc123"), "{text}");
    let (example, failed) = desk.runs("desk_work_read", json!({ "path": ".env.example" }));
    assert!(!failed, "{example}");
    let (found, _) = desk.runs("desk_work_search", json!({ "pattern": "TOKEN" }));
    assert!(!found.contains("abc123"), "{found}");
    assert!(
        found.contains(".env.example") && found.contains("1 that hold secrets"),
        "{found}"
    );
}

#[test]
fn deeper_instructions_are_named_once_a_turn() {
    let desk = reading("look-deeper");
    put(&desk.app(), "src/AGENTS.md", "Two spaces here.\n");
    let read = |path: &str| calls("desk_work_read", json!({ "path": path }));
    desk.say(
        "읽어줘",
        vec![read("src/main.rs"), read("src/greet.rs"), read("README.md")],
    );
    let results = desk.results();
    let named: Vec<bool> = (results.iter())
        .map(|r| r.output.as_str().unwrap().contains("[src/AGENTS.md says"))
        .collect();
    assert_eq!(named, [true, false, false]);
}

#[test]
fn a_call_that_does_not_fit_its_schema_says_so() {
    let desk = reading("look-args");
    let (text, failed) = desk.runs("desk_work_read", json!({}));
    assert!(failed && text.contains("path"), "{text}");
    let (text, failed) = desk.runs("desk_work_search", json!({ "pattern": "" }));
    assert!(failed, "{text}");
    let (text, failed) = desk.runs("desk_work_find", json!({ "glob": "[" }));
    assert!(failed, "{text}");
}
