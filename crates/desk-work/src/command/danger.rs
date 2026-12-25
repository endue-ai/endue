//! Which commands cannot be taken back. A table by program: what it lists waits for the person
//! wherever it runs, so it names what destroys, sends or takes rights, and leaves the rest alone.

use super::words::base;
use super::{Danger, Simple, Word, git, ops};

/// Folders tools make again by themselves: deleting one takes nothing of the person's.
const MADE_AGAIN: [&str; 20] = [
    "node_modules",
    "target",
    "dist",
    "coverage",
    "DerivedData",
    "__pycache__",
    ".next",
    ".nuxt",
    ".turbo",
    ".parcel-cache",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    ".gradle",
    ".dart_tool",
    ".svelte-kit",
    ".angular",
    ".tox",
    ".nyc_output",
    ".vite",
];
/// SQL that deletes data for good.
const DROPS: [&str; 7] = [
    "drop database",
    "drop table",
    "drop schema",
    "truncate ",
    "delete from",
    "dropdatabase",
    "flushall",
];
/// Programs that run SQL or a database's own commands given to them.
const DATABASES: [&str; 10] = [
    "psql",
    "mysql",
    "mariadb",
    "sqlite3",
    "duckdb",
    "mongosh",
    "mongo",
    "redis-cli",
    "cockroach",
    "clickhouse-client",
];

/// The arguments of a program.
pub(super) struct Args<'a>(pub(super) &'a [Word]);

impl<'a> Args<'a> {
    pub(super) fn texts(&self) -> impl Iterator<Item = &'a str> + use<'a> {
        self.0.iter().map(|word| word.text.as_str())
    }

    /// Those that are no option.
    pub(super) fn plain(&self) -> impl Iterator<Item = &'a Word> + use<'a> {
        let end = self.0.iter().position(|word| word.text == "--");
        let end = end.unwrap_or(self.0.len());
        let before = self.0[..end].iter().filter(|w| !w.text.starts_with('-'));
        before.chain(self.0.iter().skip(end + 1))
    }

    /// The `n`th that is no option, or nothing.
    pub(super) fn verb(&self, n: usize) -> &'a str {
        self.plain().nth(n).map_or("", |word| word.text.as_str())
    }

    pub(super) fn has(&self, words: &[&str]) -> bool {
        self.texts().any(|text| words.contains(&text))
    }

    /// Whether an option is there, in its long form or as a letter, alone or with others (`-rf`).
    pub(super) fn option(&self, letters: &str, long: &[&str]) -> bool {
        self.texts().take_while(|text| *text != "--").any(|text| {
            let name = text.split('=').next().unwrap_or(text);
            let short = text.starts_with('-') && !text.starts_with("--");
            long.contains(&name) || (short && text.chars().skip(1).any(|c| letters.contains(c)))
        })
    }
}

/// What `command` does that cannot be taken back.
pub(super) fn of(command: &Simple) -> Option<Danger> {
    let (first, rest) = command.words.split_first()?;
    let args = Args(rest);
    let name = base(&first.text);
    match name {
        "rm" | "rimraf" | "del-cli" | "srm" | "shred" => deletes(name, &args),
        "find" | "fd" => args.has(&["-delete"]).then_some(Danger::Deletes),
        // What it hands on is not known: `… | xargs rm`.
        "xargs" => {
            let rm = args.texts().any(|text| base(text) == "rm");
            rm.then_some(Danger::Deletes)
        }
        "dd" => (args.texts())
            .any(|text| text.starts_with("of=") && text != "of=/dev/null")
            .then_some(Danger::Deletes),
        "dropdb" | "truncate" => Some(Danger::Deletes),
        "diskutil" => (!args.has(&["list", "info", "activity"])).then_some(Danger::Deletes),
        _ if name.starts_with("mkfs") || name.starts_with("newfs") => Some(Danger::Deletes),
        _ if DATABASES.contains(&name) => drops(command).then_some(Danger::Deletes),
        "git" => git::danger(&args),
        "sudo" | "doas" | "su" | "pkexec" => Some(Danger::Elevates),
        _ => ops::danger(name, &args),
    }
}

/// Whether what is deleted is more than files named one by one, and not made again by a tool.
fn deletes(name: &str, args: &Args<'_>) -> Option<Danger> {
    if name == "shred" || name == "srm" {
        return Some(Danger::Deletes);
    }
    let whole = name != "rm" || args.option("rR", &["--recursive"]);
    let wide = args.plain().any(|word| {
        let last = base(word.text.trim_end_matches('/'));
        let again =
            MADE_AGAIN.contains(&last) && !word.loose && !word.pattern && inside(&word.text);
        (whole || word.pattern || word.loose) && !again
    });
    wide.then_some(Danger::Deletes)
}

/// Whether a path as written goes down from where the line runs.
fn inside(path: &str) -> bool {
    !path.starts_with(['/', '~']) && !path.split('/').any(|part| part == "..")
}

fn drops(command: &Simple) -> bool {
    let said = command.words.iter().map(|word| &word.text);
    said.chain(&command.given).any(|text| {
        let text = text.to_ascii_lowercase();
        let text = text.split_whitespace().collect::<Vec<_>>().join(" ") + " ";
        DROPS.iter().any(|drop| text.contains(drop)) || text.contains("flushdb")
    })
}
