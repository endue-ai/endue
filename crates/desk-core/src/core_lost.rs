//! The desk's own apps the previous run held and this start lacks (ADR 0869). The previous run's
//! apps.lock, read once when the core is given it, names each app it held with its source: the
//! installer's (`builtin`) and an official install's (`url:`) on an id under `endue.` or `desk.`
//! are what the desk had. Once the start's installs are done, those this start does not hold, that
//! the official check neither left out nor keeps waiting, and that the person did not turn off are
//! lost; `app.list` answers them until the registry takes one. Nothing goes on the network. The
//! lines of the apps a start lacks are kept beside the lock (`core_missing`, ADR 0963), so the
//! next starts still name them lost, for 90 days, though the lock this one writes names none.

use std::collections::BTreeSet;
use std::fs;
use std::io::Read as _;
use std::path::Path;

use desk_bridge::{AppsLock, LockedApp};

use crate::handler::Core;
use crate::lock;

/// The most ids `lost` holds (the schema's `maxItems`).
const MAX_LOST: usize = 256;

/// A lock larger than this does not read: a desk's own is a line per app.
const MAX_LOCK_BYTES: u64 = 1 << 20;

/// The lock at `path` as it stands, or none: missing, not a file, too large, not text, not YAML,
/// newer than this desk reads, or not the schema's shape.
pub(crate) fn read_previous(path: &Path) -> Option<AppsLock> {
    if !fs::metadata(path).ok()?.is_file() {
        return None;
    }
    let mut text = String::new();
    let file = fs::File::open(path).ok()?;
    file.take(MAX_LOCK_BYTES + 1)
        .read_to_string(&mut text)
        .ok()?;
    if !u64::try_from(text.len()).is_ok_and(|len| len <= MAX_LOCK_BYTES) {
        return None;
    }
    lock::parse(&text).ok()
}

/// Whether the previous run had `line` as the desk's own: an id an app can have, under `endue.` or
/// `desk.`, from the installer or an official install. A `folder:` line is a development or saved
/// app.
fn had(line: &LockedApp) -> bool {
    let own = line.id.starts_with("endue.") || line.id.starts_with("desk.");
    let source = line.source == "builtin" || line.source.starts_with("url:");
    own && source && app_id(&line.id)
}

/// `^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$`, at most 128 characters: the spec's AppId.
pub(crate) fn app_id(id: &str) -> bool {
    let segment = |s: &str| {
        let mut chars = s.chars();
        chars.next().is_some_and(|c| c.is_ascii_lowercase())
            && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    };
    id.len() <= 128 && id.contains('.') && id.split('.').all(segment)
}

impl Core {
    /// Work the run's missing and lost apps out from the previous lock and the missing apps kept
    /// beside it, once, as the start's installs left the registry. Every app of theirs the start
    /// lacks is missing (`core_missing`); a desk without an official source has no lost apps.
    pub(crate) fn work_out_lost(&self) {
        let (previous, kept) = {
            let mut state = self.lock_state();
            (state.previous.take(), std::mem::take(&mut state.kept))
        };
        let now = self.unix_now();
        let lines = crate::core_missing::lines(previous, kept, now);
        // The registry is read under its lock alone, then let go before the official check's.
        let (absent, own) = {
            let registry = self.registry();
            let absent: Vec<(LockedApp, Option<u64>)> = lines
                .into_values()
                .filter(|(line, _)| registry.get(&line.id).is_none())
                .collect();
            let own = absent.iter().map(|(line, _)| line);
            let own = own.filter(|line| had(line) && !registry.chosen_off(&line.id));
            let own: BTreeSet<String> = own.map(|line| line.id.clone()).collect();
            (absent, own)
        };
        self.keep_missing(&absent, now);
        if self.market.official.is_none() {
            return;
        }
        let lost = own.into_iter().filter(|id| !self.official_kept_out(id));
        let lost: BTreeSet<String> = lost.take(MAX_LOST).collect();
        self.lock_state().lost = lost;
    }

    /// The lost apps the registry still does not hold, sorted by id; none when there are none.
    pub(crate) fn lost_apps(&self) -> Option<Vec<String>> {
        let lost = self.lock_state().lost.clone();
        let registry = self.registry();
        let lost: Vec<String> = lost
            .into_iter()
            .filter(|id| registry.get(id).is_none())
            .collect();
        (!lost.is_empty()).then_some(lost)
    }

    /// The registry took `id`: it leaves the lost apps for good.
    pub(crate) fn found_lost(&self, id: &str) {
        self.lock_state().lost.remove(id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn had_id(id: &str, source: &str) -> Result<bool, String> {
        let line = format!(
            "version: 0\napps: [{{ id: {id:?}, version: '1', source: {source:?}, sha256: '0', enabled: true }}]"
        );
        lock::parse(&line).map(|lock| lock.apps.iter().all(had))
    }

    #[test]
    fn had_takes_the_desks_own_ids_an_app_can_have_from_the_installer_or_an_official_install() {
        assert_eq!(had_id("endue.database", "builtin"), Ok(true));
        let official = "url:https://releases.example/t.desk-app";
        assert_eq!(had_id("desk.tools", official), Ok(true));
        assert_eq!(had_id("endue.database", "folder:~/db"), Ok(false));
        let long = format!("endue.{}", "a".repeat(128));
        let odd = "example.hello endueX.db endue. endue..x endue.Database endue.9 endue.x/../y endue.\u{e9}";
        for id in odd.split(' ').chain([long.as_str()]) {
            assert_eq!(had_id(id, "builtin"), Ok(false), "{id}");
        }
    }

    #[test]
    fn a_lock_that_does_not_read_is_no_previous_lock() {
        let dir = std::env::temp_dir().join(format!("desk-lost-{}", std::process::id()));
        let path = dir.join("apps.lock");
        fs::create_dir_all(&dir).ok();
        assert!(read_previous(&path).is_none() && read_previous(&dir).is_none());
        let big = "#".repeat(usize::try_from(MAX_LOCK_BYTES).unwrap_or(0) + 1);
        let texts = [
            "version: 1\napps: []\n",
            ": [ { not",
            "version: 0\napps: 3\n",
            &big,
        ];
        let bytes = texts.iter().map(|t| t.as_bytes());
        for text in bytes.chain([&[0xff, 0xfe][..]]) {
            fs::write(&path, text).ok();
            assert!(read_previous(&path).is_none(), "{}", text.len());
        }
        fs::write(&path, "version: 0\napps: []\n").ok();
        assert!(read_previous(&path).is_some(), "an empty lock");
        fs::remove_dir_all(&dir).ok();
    }
}
