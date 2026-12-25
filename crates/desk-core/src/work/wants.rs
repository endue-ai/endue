//! What a confined program would have to be let reach, from what it was refused and what it printed of
//! it: the hosts and files, or everything where nothing smaller lets it, with the very words to ask
//! for them.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use desk_confine::Refusal;
use desk_work::holds_secrets;
use serde_json::json;

use super::reach::{LOCAL, named};

/// What a program prints that was refused a file.
pub(super) const DENIED: &str = "operation not permitted";
/// What is printed when an app, a page or a document would be opened, which only the person's own
/// programs do.
pub(super) const OPENS: [&str; 3] = ["klsunknownerr", "lsopenurls", "apple events"];
/// Files most programs look for in the home folder and do without.
const PASSED: [&str; 12] = [
    ".CFUserTextEncoding",
    ".bash_profile",
    ".bashrc",
    ".editrc",
    ".hushlogin",
    ".inputrc",
    ".npmrc",
    ".profile",
    ".terminfo",
    ".zprofile",
    ".zshenv",
    ".zshrc",
];
/// Folders of the home folder whose own folders each belong to one tool.
const SHARED: [&str; 6] = [
    ".cache",
    ".config",
    ".local/share",
    ".local/state",
    "Library/Application Support",
    "Library/Caches",
];

/// What a line would have to ask for so that nothing it was refused is refused again.
#[derive(Default)]
pub(super) struct Wants {
    hosts: BTreeSet<String>,
    read: BTreeSet<String>,
    write: BTreeSet<String>,
    pub(super) all: bool,
}

impl Wants {
    pub(super) fn of(refusals: &[Refusal], home: &Path) -> Self {
        let mut wants = Self::default();
        let mut any_port = false;
        for refusal in refusals {
            match refusal {
                Refusal::Connect { host, port } if *port == 0 && named(host) == LOCAL => {
                    any_port = true;
                }
                Refusal::Connect { host, .. } => {
                    wants.hosts.insert(named(host));
                }
                Refusal::Write(path) => {
                    wants.write.insert(asked_as(path, home));
                }
                Refusal::Read(path) => {
                    wants.read.insert(asked_as(path, home));
                }
                Refusal::Other(what) => wants.all |= takes_all(what),
            }
        }
        // Whatever port is free: a server of its own, or only a look whether this computer has IPv6,
        // which a client of another host takes first.
        if any_port && wants.hosts.is_empty() {
            wants.hosts.insert(LOCAL.to_owned());
        }
        wants
    }

    /// What the `end` of its output says it was refused, by a program that `failed` or not. macOS
    /// tells nobody of one that only looked whether it may read a file, as git does with its
    /// settings, or was not started for the rights it takes. Any program can print a name, so none
    /// that holds secrets is taken from it.
    pub(super) fn printed(end: &str, failed: bool, home: &Path) -> Self {
        let mut wants = Self::default();
        let said = end.to_lowercase();
        wants.all = failed && OPENS.iter().any(|sign| said.contains(sign));
        let refused = |line: &&str| line.to_lowercase().contains(DENIED);
        for path in end.lines().filter(refused).flat_map(paths_in) {
            let path = Path::new(path);
            if path.starts_with(home) && path != home && !holds_secrets(path) {
                wants.read.insert(asked_as(path, home));
            }
            wants.all |= takes_rights(path);
        }
        wants
    }

    pub(super) fn none(&self) -> bool {
        !self.all && self.hosts.is_empty() && self.read.is_empty() && self.write.is_empty()
    }

    /// In words for her, with the very `outside` to run it again with.
    pub(super) fn told(&self) -> Option<String> {
        if self.none() {
            return None;
        }
        let mut asks = serde_json::Map::new();
        let mut told: Vec<String> = Vec::new();
        for (name, said, set) in [
            ("hosts", "to connect to", &self.hosts),
            ("read", "to read", &self.read),
            ("write", "to change", &self.write),
        ] {
            if !set.is_empty() {
                let few: Vec<&str> = set.iter().take(8).map(String::as_str).collect();
                told.push(format!("{said} {}", few.join(", ")));
                asks.insert(name.to_owned(), json!(few));
            }
        }
        if self.all {
            told.push("something only the person's own programs may do".to_owned());
            asks = serde_json::Map::from_iter([("all".to_owned(), json!(true))]);
        }
        let asks = serde_json::Value::Object(asks);
        Some(format!(
            "[The confinement refused it {}. When the command needs that, run it again with \
             outside {asks} and a why: the person is asked.]",
            told.join(", ")
        ))
    }
}

/// Whether nothing smaller than everything lets a program do `what`: look up a host past the desk's
/// proxy, reach a daemon's socket or the keychain, start one that takes other rights (`ps`, `sudo`).
fn takes_all(what: &str) -> bool {
    let starts = ["network-outbound /", "process-exec", "forbidden-exec"];
    let holds = ["ecurityServer", "securityd", "CoreSimulator"];
    starts.iter().any(|part| what.starts_with(part)) || holds.iter().any(|part| what.contains(part))
}

/// Whether a program that was refused to read `path` goes on as if it were not there.
fn passed(path: &Path, home: &Path) -> bool {
    // The system's, the person's, and the account's own where the desk was given another home.
    if path.to_string_lossy().contains("/Library/Preferences") {
        return true;
    }
    let Ok(rest) = path.strip_prefix(home) else {
        return home.starts_with(path);
    };
    rest.as_os_str().is_empty()
        || PASSED.iter().any(|one| rest == Path::new(one))
        || apples(path, home)
}

/// Whether `path` is in a cache of Apple's own tools, which do without: its Python's compiled files.
fn apples(path: &Path, home: &Path) -> bool {
    let caches = home.join("Library/Caches");
    let cache = path.strip_prefix(caches).ok();
    let cache = cache.and_then(|rest| rest.components().next());
    cache.is_some_and(|name| {
        let name = name.as_os_str().to_string_lossy();
        name.starts_with("com.apple.")
    })
}

/// The path to ask for so that `path` is reached: a file with secrets itself, a tool's own folder in
/// the home folder, else the folder it is in.
fn asked_as(path: &Path, home: &Path) -> String {
    let shown = |path: &Path| shown(path, home);
    let git = path.components().any(|part| part.as_os_str() == ".git");
    if holds_secrets(path) || git {
        return shown(path);
    }
    if let Ok(rest) = path.strip_prefix(home) {
        let deep = SHARED.iter().find(|one| rest.starts_with(one));
        let depth = match deep {
            Some(one) => Path::new(one).components().count() + 1,
            None if rest.to_string_lossy().starts_with('.') => 1,
            None => 0,
        };
        let tool: PathBuf = rest.components().take(depth).collect();
        if depth > 0 && tool != rest {
            return shown(&home.join(tool));
        }
    }
    let above = path
        .parent()
        .filter(|above| *above != home && above.parent().is_some());
    shown(above.unwrap_or(path))
}

fn shown(path: &Path, home: &Path) -> String {
    match path.strip_prefix(home) {
        Ok(rest) => format!("~/{}", rest.display()),
        Err(_) => path.display().to_string(),
    }
}

/// Whether a program refused `refusal` misses anything: what most look for and do without is not
/// kept, or it would fill the list before what was in the way. `home` is the real one.
pub(super) fn matters(refusal: &Refusal, home: &Path) -> bool {
    match refusal {
        Refusal::Read(path) => !passed(path, home),
        Refusal::Write(path) => !apples(path, home),
        Refusal::Connect { .. } | Refusal::Other(_) => true,
    }
}

/// The hosts and paths among `refusals`, for the runtime.
pub(super) fn kept_from(refusals: &[Refusal], home: &Path) -> Vec<String> {
    let home = &desk_work::real(home);
    let mut names: Vec<String> = Vec::new();
    for refusal in refusals {
        let name = match refusal {
            Refusal::Connect { host, .. } => named(host),
            Refusal::Read(path) | Refusal::Write(path) => shown(path, home),
            Refusal::Other(_) => continue,
        };
        if !names.contains(&name) {
            names.push(name);
        }
    }
    names
}

/// The whole paths a message names: each in quotes (`open '/a b'`) or up to the next colon or comma
/// (`bash: /bin/ps: …`).
fn paths_in(line: &str) -> Vec<&str> {
    let mut paths = Vec::new();
    let mut from = 0;
    while let Some(at) = line[from..].find('/').map(|at| from + at) {
        let before = line[..at].chars().next_back();
        if before.is_some_and(|c| !" '\"`(".contains(c)) {
            from = at + 1;
            continue;
        }
        let rest = &line[at..];
        let end = match before {
            Some('"') => rest.find('"'),
            Some('\'' | '`') => rest.find('\''),
            _ => rest.find(": ").or_else(|| rest.find(", ")),
        };
        let end = end.unwrap_or(rest.len());
        paths.push(rest[..end].trim_end_matches([':', '.', ')']));
        from = at + end;
    }
    paths
}

/// Whether the program at `path` takes another user's rights as it starts, which nothing confined
/// may: `ps` and `crontab` do on macOS.
fn takes_rights(path: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::metadata(path)
            .is_ok_and(|of| of.is_file() && of.permissions().mode() & 0o6000 != 0)
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        false
    }
}

#[cfg(test)]
#[path = "wants_tests.rs"]
mod tests;
