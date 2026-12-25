use std::fs;

use super::*;

fn project(files: &[(&str, &str)]) -> (tempfile::TempDir, Folder) {
    let dir = tempfile::tempdir().unwrap();
    for (name, text) in files {
        let path = dir.path().join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }
    let folder = Folder::open(dir.path(), dir.path()).unwrap();
    (dir, folder)
}

struct Ask<'a> {
    pattern: &'a str,
    at: &'a str,
    names: Option<&'a str>,
    around: usize,
    files_only: bool,
    from: usize,
    limit: usize,
    bytes: usize,
}

fn ask(pattern: &str) -> Ask<'_> {
    Ask {
        pattern,
        at: ".",
        names: None,
        around: 0,
        files_only: false,
        from: 1,
        limit: 100,
        bytes: 40_000,
    }
}

fn run(folder: &Folder, ask: &Ask<'_>) -> Found {
    let (pattern, _) = pattern(ask.pattern, false);
    let names = ask.names.map(|names| Names::new(names).unwrap());
    search(
        folder,
        &folder.place(ask.at).unwrap(),
        &Search {
            pattern: &pattern.unwrap(),
            names: names.as_ref(),
            around: ask.around,
            files_only: ask.files_only,
            from: ask.from,
            limit: ask.limit,
            bytes: ask.bytes,
        },
        &|| false,
    )
}

#[test]
fn matches_come_under_their_files_with_line_numbers() {
    let (_dir, folder) = project(&[
        ("src/a.rs", "fn one() {}\nfn two() {}\n"),
        ("src/b.rs", "// nothing\n"),
        ("문서.md", "하나\nfn 둘()\n"),
    ]);
    let found = run(&folder, &ask(r"^fn \w+"));
    assert_eq!(
        found.text,
        "src/a.rs\n1: fn one() {}\n2: fn two() {}\n\n문서.md\n2: fn 둘()\n"
    );
    assert_eq!((found.shown, found.files, found.more), (3, 2, false));
}

#[test]
fn lines_around_are_shown_once_and_a_gap_is_marked() {
    let text: String = (1..=12).map(|n| format!("line {n}\n")).collect();
    let (_dir, folder) = project(&[("a.txt", &text)]);
    let found = run(
        &folder,
        &Ask {
            around: 1,
            ..ask(r"line (3|4|9)$")
        },
    );
    assert_eq!(
        found.text,
        "a.txt\n2- line 2\n3: line 3\n4: line 4\n5- line 5\n--\n8- line 8\n9: line 9\n10- line 10\n"
    );
    assert_eq!(found.shown, 3);
}

#[test]
fn a_later_search_goes_on_where_the_first_stopped() {
    let (_dir, folder) = project(&[("a.txt", "x1\nx2\nx3\n"), ("b.txt", "x4\nx5\n")]);
    let first = run(
        &folder,
        &Ask {
            limit: 4,
            ..ask("x")
        },
    );
    assert_eq!((first.shown, first.files, first.more), (4, 2, true));
    let next = run(
        &folder,
        &Ask {
            from: 5,
            ..ask("x")
        },
    );
    assert_eq!(next.text, "b.txt\n2: x5\n");
    assert!(!next.more);
    // Exactly as many as there are is not more.
    let all = run(
        &folder,
        &Ask {
            limit: 5,
            ..ask("x")
        },
    );
    assert_eq!((all.shown, all.more), (5, false));
    // Past the last one there is nothing.
    let past = run(
        &folder,
        &Ask {
            from: 6,
            ..ask("x")
        },
    );
    assert_eq!((past.text.as_str(), past.more), ("", false));
}

#[test]
fn what_does_not_fit_is_left_for_the_next_search() {
    let text = "match this line\n".repeat(100);
    let (_dir, folder) = project(&[("a.txt", &text)]);
    let some = run(
        &folder,
        &Ask {
            bytes: 200,
            ..ask("match")
        },
    );
    assert!(some.more && some.text.len() <= 200, "{}", some.text);
    assert!(some.shown > 1);
    let next = run(
        &folder,
        &Ask {
            from: some.shown + 1,
            bytes: 1,
            ..ask("match")
        },
    );
    assert_eq!(next.shown, 1, "one at least, however little room there is");
    assert!(next.text.contains(&format!("{}: match", some.shown + 1)));
}

#[test]
fn files_only_names_each_file_and_how_often() {
    let (_dir, folder) = project(&[("a.txt", "x\nx\n"), ("b.txt", "x\n"), ("c.txt", "y\n")]);
    let found = run(
        &folder,
        &Ask {
            files_only: true,
            ..ask("x")
        },
    );
    assert_eq!(found.text, "a.txt (2)\nb.txt (1)\n");
    let next = run(
        &folder,
        &Ask {
            files_only: true,
            from: 2,
            ..ask("x")
        },
    );
    assert_eq!(next.text, "b.txt (1)\n");
}

#[test]
fn secrets_pictures_and_what_git_leaves_out_are_not_searched() {
    let (dir, folder) = project(&[
        (".gitignore", "dist\n"),
        ("dist/out.js", "TOKEN"),
        (".env", "TOKEN=1"),
        (".env.example", "TOKEN="),
        ("a.ts", "TOKEN"),
    ]);
    fs::write(dir.path().join("logo.png"), b"\x89PNG\0\0TOKEN").unwrap();
    let large = fs::File::create(dir.path().join("huge.log")).unwrap();
    large.set_len(crate::text::MOST_EDITED + 1).unwrap();
    let found = run(&folder, &ask("TOKEN"));
    assert_eq!(found.text, ".env.example\n1: TOKEN=\n\na.ts\n1: TOKEN\n");
    assert_eq!((found.secret, found.large), (1, 1));
    // One that is asked for by its path is left out all the same.
    let asked = run(
        &folder,
        &Ask {
            at: ".env",
            ..ask("TOKEN")
        },
    );
    assert_eq!((asked.text.as_str(), asked.secret), ("", 1));
}

#[test]
fn only_the_files_named_are_searched() {
    let (_dir, folder) = project(&[("src/a.rs", "x"), ("src/a.ts", "x"), ("b.rs", "x")]);
    let only = |at, names| {
        run(
            &folder,
            &Ask {
                at,
                names: Some(names),
                ..ask("x")
            },
        )
        .files
    };
    assert_eq!(only(".", "*.rs"), 2);
    assert_eq!(only(".", "src/*.rs"), 1);
    assert_eq!(only("src/a.ts", "*.ts"), 1);
}

#[test]
fn a_pattern_that_is_none_is_looked_for_as_written() {
    let (_dir, folder) = project(&[("a.rs", "vec.push(\n")]);
    assert_eq!(run(&folder, &ask("push(")).shown, 1);
    let (_, plain) = pattern("push(", false);
    assert!(plain);
    let (upper, _) = pattern("PUSH", true);
    assert!(upper.unwrap().is_match("push"));
}

#[test]
fn a_match_over_lines_and_one_deep_in_a_long_line_are_shown_in_part() {
    let long = format!("{}needle{}", "가".repeat(3_000), "나".repeat(3_000));
    let (_dir, folder) = project(&[("a.txt", "start\nmiddle\nend\n"), ("b.min.js", &long)]);
    let over = run(&folder, &ask(r"start\nmiddle"));
    assert_eq!(over.text, "a.txt\n1: start\n2: middle\n");
    let deep = run(&folder, &ask("needle"));
    assert!(deep.text.contains("…가") && deep.text.contains("needle나"));
    assert!(deep.text.chars().count() < 600);
}

#[test]
fn an_empty_match_ends() {
    let (_dir, folder) = project(&[("a.txt", "a\n\nb"), ("empty.txt", "")]);
    let found = run(&folder, &ask("q*"));
    assert_eq!(found.shown, 3);
    let blank = run(&folder, &ask("^$"));
    assert_eq!(blank.text, "a.txt\n2: \n");
}

#[test]
fn many_files_keep_their_order() {
    let files: Vec<(String, String)> = (0..700)
        .map(|n| (format!("d{:02}/f{n:03}.txt", n % 7), format!("hit {n}")))
        .collect();
    let files: Vec<(&str, &str)> = files
        .iter()
        .map(|(a, b)| (a.as_str(), b.as_str()))
        .collect();
    let (_dir, folder) = project(&files);
    let found = run(
        &folder,
        &Ask {
            limit: 1_000,
            files_only: true,
            ..ask("hit")
        },
    );
    let names: Vec<&str> = found.text.lines().collect();
    assert_eq!(names.len(), 700);
    assert!(names.is_sorted());
}
