//! What a command line reaches beyond the folder (`outside`): hosts, files it reads or changes
//! elsewhere, or everything, with no confinement. The person is asked for it once, or once for the
//! conversation, and reads the very names the line then gets.

use std::collections::BTreeSet;
use std::path::{Component, Path, PathBuf};

use desk_bridge::WorkAccess;
use desk_work::holds_secrets;
use serde_json::{Map, Value};

use super::Bench;
use crate::handler::Core;
use crate::paths::{folder_covers, host_covers};
use crate::prompt_text::is_plain;

/// This computer's own ports, as one name.
pub(super) const LOCAL: &str = "localhost";
/// The most names of each kind one line asks for.
const MOST: usize = 20;

/// What a line, or a conversation's lines, reach. Paths are as people read them.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Reach {
    pub(crate) hosts: BTreeSet<String>,
    pub(crate) read: BTreeSet<String>,
    pub(crate) write: BTreeSet<String>,
    /// Everything the person's own programs reach.
    pub(crate) all: bool,
}

impl Reach {
    /// Whether `other` reaches nothing this does not.
    pub(super) fn covers(&self, other: &Self) -> bool {
        let host = |host: &String| self.hosts.iter().any(|mine| host_covers(mine, host));
        let write = |path: &String| self.write.iter().any(|mine| folder_covers(mine, path));
        let read =
            |path: &String| write(path) || self.read.iter().any(|mine| folder_covers(mine, path));
        self.all >= other.all
            && other.hosts.iter().all(host)
            && other.write.iter().all(write)
            && other.read.iter().all(read)
    }

    pub(super) fn add(&mut self, other: &Self) {
        self.hosts.extend(other.hosts.iter().cloned());
        self.read.extend(other.read.iter().cloned());
        self.write.extend(other.write.iter().cloned());
        self.all |= other.all;
    }

    /// Whether a connection to `host` is reached; this computer goes by many names.
    pub(super) fn host(&self, host: &str) -> bool {
        let host = named(host);
        self.hosts.iter().any(|mine| host_covers(mine, &host))
    }

    /// As one text, the same for the same reach.
    pub(crate) fn text(&self) -> String {
        let list = |set: &BTreeSet<String>| set.iter().cloned().collect::<Vec<_>>().join("\u{1f}");
        let (hosts, read, write) = (list(&self.hosts), list(&self.read), list(&self.write));
        format!("{hosts}\0{read}\0{write}\0{}", self.all)
    }
}

/// `host` by the one name it is asked for: every loopback address is `localhost`.
pub(super) fn named(host: &str) -> String {
    let host = host.trim_matches(['[', ']']).to_ascii_lowercase();
    let loops = host == LOCAL
        || host.ends_with(".localhost")
        || host.starts_with("127.")
        || matches!(host.as_str(), "::1" | "0.0.0.0" | "::" | "*");
    if loops { LOCAL.to_owned() } else { host }
}

/// The host in what she wrote for one: a name, `*.` and a domain, or an address with more to it.
fn host_of(given: &str) -> Option<String> {
    let given = given.trim();
    let rest = given.split_once("://").map_or(given, |(_, rest)| rest);
    let rest = rest.split(['/', '?', '#']).next()?;
    let rest = rest.rsplit_once('@').map_or(rest, |(_, host)| host);
    let host = match rest.strip_prefix('[') {
        Some(six) => six.split(']').next()?,
        None if rest.matches(':').count() > 1 => rest,
        None => rest.split(':').next()?,
    };
    if host == "*" {
        return None;
    }
    let host = named(host);
    let name = host.strip_prefix("*.").unwrap_or(&host);
    let letters = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '.' | '_' | ':');
    let dots = name.matches('.').count();
    let wide = host.starts_with("*.") && dots == 0;
    let fine = !name.is_empty() && name.chars().all(letters) && !wide;
    (fine && (dots > 0 || host == LOCAL || name.contains(':') || !host.starts_with("*.")))
        .then_some(host)
}

impl Core {
    /// What `outside` asks for beyond the folder of `bench`, or what is wrong with it, in words for
    /// her.
    pub(super) fn reach_of(
        &self,
        bench: &Bench,
        outside: Option<&Map<String, Value>>,
    ) -> Result<Reach, String> {
        let mut reach = Reach::default();
        let Some(outside) = outside else {
            return Ok(reach);
        };
        let texts = |name: &str| -> Vec<&str> {
            let list = outside.get(name).and_then(Value::as_array);
            list.into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .collect()
        };
        reach.all = outside.get("all") == Some(&Value::Bool(true));
        if reach.all {
            return Ok(reach);
        }
        for given in texts("hosts") {
            let host = host_of(given).ok_or_else(|| {
                format!(
                    "{given} is no host to ask for: name one, as registry.npmjs.org or *.npmjs.org"
                )
            })?;
            reach.hosts.insert(host);
        }
        for given in texts("read") {
            if let Some(path) = self.path_outside(bench, given, WorkAccess::Read)? {
                reach.read.insert(path);
            }
        }
        for given in texts("write") {
            if let Some(path) = self.path_outside(bench, given, WorkAccess::Edit)? {
                reach.write.insert(path);
            }
        }
        if [&reach.hosts, &reach.read, &reach.write]
            .iter()
            .any(|set| set.len() > MOST)
        {
            return Err(format!(
                "outside names more than {MOST} of a kind: name what this command needs"
            ));
        }
        Ok(reach)
    }

    /// `given` as the person is asked for it; none when the folder's own permission has it already.
    fn path_outside(
        &self,
        bench: &Bench,
        given: &str,
        needs: WorkAccess,
    ) -> Result<Option<String>, String> {
        let bad = |why: &str| Err(format!("{given} cannot be asked for: {why}"));
        if !is_plain(given) || given.contains(['*', '?']) {
            return bad("write one path, without patterns");
        }
        let from_home = given == "~" || given.starts_with("~/");
        let path = if from_home || Path::new(given).is_absolute() {
            self.resolve(given).map_err(|why| why.message)?
        } else {
            folded(&bench.folder.root().join(given))
        };
        let real = desk_work::real(&path);
        let root = bench.folder.root();
        if (real.starts_with(root) || path.starts_with(root)) && !holds_secrets(&path) {
            return match (needs, bench.work.access) {
                (WorkAccess::Edit, WorkAccess::Read) => {
                    bad("you may only read in this folder; ask for edit first")
                }
                _ => Ok(None),
            };
        }
        let home = desk_work::real(self.home());
        if home.starts_with(&real) {
            return bad(
                "it is a whole disk, the home folder or one above it; name what is needed in it",
            );
        }
        let own = |dir: &PathBuf| dir.starts_with(&real) || real.starts_with(dir);
        if self.private_dirs.iter().any(own) {
            return bad("it is the desk's own");
        }
        Ok(Some(self.tilde(&path)))
    }
}

/// `path` with its `.` and `..` folded away.
fn folded(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            part => out.push(part),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reach(hosts: &[&str], read: &[&str], write: &[&str]) -> Reach {
        let set = |names: &[&str]| names.iter().map(|name| (*name).to_owned()).collect();
        Reach {
            hosts: set(hosts),
            read: set(read),
            write: set(write),
            all: false,
        }
    }

    #[test]
    fn a_host_is_asked_for_by_its_name_alone() {
        for (given, host) in [
            ("registry.npmjs.org", "registry.npmjs.org"),
            ("https://Registry.npmjs.org/react?x=1", "registry.npmjs.org"),
            ("registry.npmjs.org:443", "registry.npmjs.org"),
            ("git@github.com", "github.com"),
            ("*.npmjs.org", "*.npmjs.org"),
            ("localhost:5173", "localhost"),
            ("http://127.0.0.1:8080/", "localhost"),
            ("[::1]:80", "localhost"),
            ("::1", "localhost"),
            ("api.localhost", "localhost"),
            ("10.0.0.7:22", "10.0.0.7"),
            ("db", "db"),
        ] {
            assert_eq!(host_of(given).as_deref(), Some(host), "{given}");
        }
        for given in [
            "*",
            "",
            "*.com",
            "https://",
            "a b.com",
            "exa\u{202e}mple.com",
            "*.*.org",
        ] {
            assert_eq!(host_of(given), None, "{given}");
        }
    }

    #[test]
    fn a_reach_covers_what_is_in_it_and_nothing_beside() {
        let mine = reach(&["*.npmjs.org", "localhost"], &["~/notes"], &["~/.cargo"]);
        for other in [
            reach(&["registry.npmjs.org"], &[], &[]),
            reach(&["localhost"], &["~/notes/a.md"], &["~/.cargo/registry"]),
            reach(&[], &["~/.cargo/config.toml"], &[]),
            Reach::default(),
        ] {
            assert!(mine.covers(&other), "{other:?}");
        }
        for other in [
            reach(&["npmjs.com"], &[], &[]),
            reach(&[], &["~/notes2"], &[]),
            reach(&[], &[], &["~/notes/a.md"]),
            Reach {
                all: true,
                ..Reach::default()
            },
        ] {
            assert!(!mine.covers(&other), "{other:?}");
        }
        let mut both = mine.clone();
        both.add(&reach(&["npmjs.com"], &[], &[]));
        assert!(both.covers(&mine) && both.host("npmjs.com") && both.host("127.0.0.1"));
        assert_ne!(both.text(), mine.text());
    }

    #[test]
    fn dots_in_a_path_are_folded_away() {
        assert_eq!(folded(Path::new("/a/b/../c/./d")), Path::new("/a/c/d"));
        assert_eq!(folded(Path::new("/a/../../..")), Path::new("/"));
    }
}
