//! Where a file call may reach once its scope passed (ADR 0437). The check is on the path as the
//! disk resolves it, links included: a path whose real place lies outside the real folder its scope
//! names (a link in a granted folder that points elsewhere) is refused, and the desk's own folders
//! (its data folder, `~/.desk`) are refused to every caller but the runtime and the CLI, whatever
//! scope it holds. A link above the scope's folder (`/tmp`, a home folder elsewhere) moves both
//! alike, so it changes nothing.

use std::path::{Component, Path, PathBuf};

use desk_bridge::{BridgeError, Permission};

use crate::handler::{Core, denied};
use crate::paths::normalize;
use crate::perm::{Denied, path_in};

/// The callers that keep the desk's own files: the runtime (`desk`) and the desk socket (`cli`).
const KEEPERS: [&str; 2] = ["desk", "cli"];

impl Core {
    /// The desk's own folders, which only the runtime and the CLI reach through the bridge.
    pub fn with_private_dirs(mut self, dirs: Vec<PathBuf>) -> Self {
        self.private_dirs = dirs.iter().map(|dir| real(dir)).collect();
        self
    }

    /// Refuse `caller` the file `resolved` (bridge `path`, which `scope` covers) when it lies in one
    /// of the desk's own folders, or its real place is outside every folder of `scope` that covers
    /// the path.
    pub(crate) fn reach(
        &self,
        caller: &str,
        scope: &Permission,
        path: &str,
        resolved: &Path,
    ) -> Result<(), BridgeError> {
        let place = real(resolved);
        let refuse = |reason: String| {
            Err(denied(Denied {
                permission: scope.clone(),
                reason,
            }))
        };
        if !KEEPERS.contains(&caller)
            && self
                .private_dirs
                .iter()
                .any(|dir| place.starts_with(dir) || resolved.starts_with(dir))
        {
            return refuse(format!(
                "{path} is the desk's own: no caller reads or writes it"
            ));
        }
        if place == resolved {
            return Ok(());
        }
        let patterns = match scope {
            Permission::FsRead(s) => s.paths.as_slice(),
            Permission::FsWrite(s) => s.paths.as_slice(),
            _ => return Ok(()),
        };
        let inside = patterns
            .iter()
            .filter(|pattern| path_in(std::slice::from_ref(*pattern), path))
            .filter_map(|pattern| self.resolve(&root_of(pattern)).ok())
            .any(|root| place.starts_with(real(&root)));
        if inside {
            return Ok(());
        }
        refuse(format!(
            "{path} leads through a link to {}, outside the scope",
            place.display()
        ))
    }
}

/// The folder a path pattern names before its first wildcard: `~/Project` of `~/Project/**`.
fn root_of(pattern: &str) -> String {
    let normalized = normalize(pattern).unwrap_or_else(|| pattern.to_owned());
    let wild = |segment: &&str| segment.contains(['*', '?', '[', ']', '{', '}']);
    let fixed: Vec<&str> = normalized.split('/').take_while(|s| !wild(s)).collect();
    match fixed.as_slice() {
        [] | [""] => "/".to_owned(),
        _ => fixed.join("/"),
    }
}

/// Where `path` is on the disk: its deepest folder that exists, with its links followed, and the
/// rest of the path after it as written.
pub(crate) fn real(path: &Path) -> PathBuf {
    let mut existing = path.to_path_buf();
    let mut rest = Vec::new();
    loop {
        if let Ok(found) = existing.canonicalize() {
            return rest.into_iter().rev().fold(found, |mut at, part| {
                at.push(part);
                at
            });
        }
        match (
            existing.file_name().map(ToOwned::to_owned),
            existing.parent(),
        ) {
            (Some(name), Some(parent)) => {
                rest.push(name);
                existing = parent.to_path_buf();
            }
            _ => return lexical(path),
        }
    }
}

/// `path` with `.` and `..` taken out, for one with no part that exists.
fn lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::root_of;

    #[test]
    fn a_patterns_folder_is_what_comes_before_its_first_wildcard() {
        assert_eq!(root_of("~/Project/**"), "~/Project");
        assert_eq!(root_of("~/Docs/*.md"), "~/Docs");
        assert_eq!(root_of("~/**"), "~");
        assert_eq!(root_of("/**"), "/");
        assert_eq!(root_of("~/Notes/today.md"), "~/Notes/today.md");
    }
}
