//! The page of the shell's locks (`docs/shell-locks.md`) and the code say the same.

use std::path::{Path, PathBuf};

use super::RANKS;

/// A row of the page's table.
struct Row {
    rank: u16,
    lock: String,
    /// Its file, under `src`.
    file: String,
}

fn shell() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR"))
}

fn page() -> Vec<Row> {
    let path = shell().join("../../../docs/shell-locks.md");
    let text = std::fs::read_to_string(&path).expect("docs/shell-locks.md");
    let row = |line: &str| {
        let mut cells = (line.split('|').skip(1)).map(|cell| cell.trim().trim_matches('`'));
        Some(Row {
            rank: cells.next()?.parse().ok()?,
            lock: cells.next()?.to_owned(),
            file: cells.next()?.to_owned(),
        })
    };
    text.lines().filter_map(row).collect()
}

/// The shell's source files.
fn sources(folder: &Path) -> Vec<PathBuf> {
    let entries = std::fs::read_dir(folder).expect("a source folder");
    (entries.map(|entry| entry.expect("an entry").path()))
        .flat_map(|path| match path.is_dir() {
            true => sources(&path),
            false => vec![path],
        })
        .filter(|path| path.extension().is_some_and(|e| e == "rs"))
        .collect()
}

/// The files under `src` that say `text`, but this module's.
fn files_with(text: &str) -> Vec<String> {
    let src = shell().join("src");
    let mut files: Vec<String> = (sources(&src).iter())
        .filter(|path| std::fs::read_to_string(path).is_ok_and(|code| code.contains(text)))
        .filter_map(|path| path.strip_prefix(&src).ok())
        .map(|path| path.to_string_lossy().replace('\\', "/"))
        .filter(|path| !path.starts_with("locks"))
        .collect();
    files.sort();
    files
}

#[test]
fn every_ranked_lock_of_the_shell_is_on_the_page_in_the_pages_order_and_the_page_names_no_other() {
    let rows = page();
    let listed: Vec<(u16, &str)> = rows.iter().map(|r| (r.rank, r.lock.as_str())).collect();
    assert_eq!(listed, RANKS, "the page, then `locks.rs`");
    assert!(listed.is_sorted_by(|a, b| a.0 < b.0), "in rising rank");
    assert!(!listed.is_empty());
    // Each is one lock, where the page says.
    for row in &rows {
        let ranked = format!("Ranked<locks::{},", row.lock);
        assert_eq!(files_with(&ranked), [row.file.as_str()], "{}", row.lock);
    }
    // And there is no other: every rank is in `locks.rs`.
    assert_eq!(files_with("Rank for"), Vec::<String>::new());
}
