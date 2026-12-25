//! The table and the Rust sources name the same variables (#922).

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use desk_env::table;

/// The Rust sources of the crates, the shell and the examples, but this crate's: their paths and
/// what they hold.
fn sources() -> Vec<(PathBuf, String)> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let mut found = Vec::new();
    for dir in ["crates", "desktop/desk/shell", "examples"] {
        read(&root.join(dir), &mut found);
    }
    found
}

fn read(dir: &Path, found: &mut Vec<(PathBuf, String)>) {
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        let skipped = ["desk-env", "node_modules", "target"];
        if path.is_dir() {
            if !skipped.iter().any(|name| path.ends_with(name)) {
                read(&path, found);
            }
        } else if path.extension().is_some_and(|x| x == "rs") {
            let text = fs::read_to_string(&path).unwrap();
            found.push((path, text));
        }
    }
}

/// Names the sources hold that look like the desk's variables and are not: each with the file that
/// holds it and what it is.
const NOT_VARIABLES: &[(&str, &str, &str)] = &[(
    "DESK_CLIPBOARD",
    "crates/desk-sys/src/clipboard/x11/atoms.rs",
    "the X11 atom of the property a selection is copied into",
)];

/// What the codes begin with that endue ID refuses a handle with, which are no variables either.
const REFUSALS: &[&str] = &["ENDUE_ID_HANDLE_", "ENDUE_ID_AGENT_"];

/// The desk's variables that `source` holds as a string.
fn named(source: &str) -> impl Iterator<Item = &str> {
    let of_a_name = |c: char| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_';
    source.split('"').filter(move |text| {
        (text.starts_with("DESK_") || text.starts_with("ENDUE_")) && text.chars().all(of_a_name)
    })
}

/// Whether `name` in the file at `path` is one of [`NOT_VARIABLES`] or of the [`REFUSALS`].
fn not_a_variable(path: &Path, name: &str) -> bool {
    REFUSALS.iter().any(|code| name.starts_with(code))
        || NOT_VARIABLES
            .iter()
            .any(|(not, file, _)| *not == name && path.ends_with(file))
}

/// Whether `source` reads the variable `name` through its constant, or holds it as a string.
fn uses(source: &str, name: &str) -> bool {
    let constant = format!("desk_env::{name}");
    let more = |c: char| c.is_alphanumeric() || c == '_';
    source.contains(&format!("\"{name}\""))
        || source
            .match_indices(&constant)
            .any(|(at, _)| !source[at + constant.len()..].starts_with(more))
}

#[test]
fn every_variable_the_sources_name_is_in_the_table() {
    let known: BTreeSet<&str> = table().map(|var| var.name).collect();
    let sources = sources();
    let mut read = 0;
    let mut lacking = Vec::new();
    for (path, text) in &sources {
        for name in named(text) {
            read += 1;
            if !known.contains(name) && !not_a_variable(path, name) {
                lacking.push(format!("{name} in {}", path.display()));
            }
        }
    }
    assert!(read > 0, "no source names a variable: none was read");
    assert!(
        lacking.is_empty(),
        "add each to the table in crates/desk-env/src/table:\n{}",
        lacking.join("\n")
    );
}

#[test]
fn what_looks_like_a_variable_and_is_not_is_still_where_it_was_and_not_in_the_table() {
    let sources = sources();
    for (name, file, what) in NOT_VARIABLES {
        let held = sources
            .iter()
            .any(|(path, text)| path.ends_with(file) && named(text).any(|n| n == *name));
        assert!(
            held,
            "{file} no longer holds {name} ({what}): take it off NOT_VARIABLES"
        );
        assert!(
            table().all(|var| var.name != *name),
            "{name} is {what}, not a variable"
        );
    }
}

#[test]
fn the_table_names_each_variable_once_and_in_order() {
    let listed: Vec<_> = table().map(|var| (var.who, var.name)).collect();
    assert!(!listed.is_empty());
    assert!(
        listed.is_sorted(),
        "by whom it is for, then by name: {listed:#?}"
    );
    let mut names: Vec<&str> = listed.iter().map(|(_, name)| *name).collect();
    names.sort_unstable();
    let twice = names.windows(2).find(|pair| pair[0] == pair[1]);
    assert_eq!(twice, None);
}

#[test]
fn every_variable_the_table_names_is_in_the_sources() {
    let sources = sources();
    let unused: Vec<&str> = table()
        .map(|var| var.name)
        .filter(|name| !sources.iter().any(|(_, text)| uses(text, name)))
        .collect();
    assert!(unused.is_empty(), "nothing reads them: {unused:?}");
    assert!(table().next().is_some());
}
