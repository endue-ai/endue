//! The programs conversations run in their folders: each by its id while it runs and a while after,
//! with what the ones of a conversation share, their temporary folder. They end with the folder, the
//! conversation and the desk.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use super::program::Program;
use crate::sync::lock;

/// The most that run at once in a conversation.
pub(super) const MOST: usize = 8;
/// How many that ended are remembered of a conversation, for what they printed.
const REMEMBERED: usize = 40;

#[derive(Default)]
pub(super) struct Programs {
    next: AtomicU64,
    all: Mutex<Vec<Arc<Program>>>,
    temps: Mutex<BTreeMap<String, Temp>>,
}

/// A folder only the person's account reads, removed when it is dropped.
struct Temp(PathBuf);

impl Drop for Temp {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

impl Temp {
    /// A new one, near the root where it can be: a socket's path has about a hundred characters.
    fn new(n: u64) -> std::io::Result<Self> {
        let short = Path::new("/tmp");
        let within = if short.is_dir() {
            short.to_path_buf()
        } else {
            std::env::temp_dir()
        };
        // Its name cannot be guessed, and one that is there already is not taken.
        let tag = crate::unguessable::id("desk", n);
        let path = desk_work::real(&within).join(tag);
        make(&path)?;
        // Where Apple's tools are, as the person's own `xcrun` found them: for one it does not know
        // it starts Xcode, which takes a second and prints errors.
        #[cfg(target_os = "macos")]
        let _ = std::fs::copy(std::env::temp_dir().join("xcrun_db"), path.join("xcrun_db"));
        Ok(Self(path))
    }
}

/// Make the folder `path`, which only this user opens.
fn make(path: &Path) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt as _;
        std::fs::DirBuilder::new().mode(0o700).create(path)
    }
    #[cfg(not(unix))]
    std::fs::create_dir(path)
}

impl Programs {
    /// A new program's id.
    pub(super) fn name(&self) -> String {
        format!("w-{}", self.next.fetch_add(1, Ordering::Relaxed) + 1)
    }

    /// The temporary folder of conversation `id`'s programs, made with the first.
    pub(super) fn temp(&self, id: &str) -> Result<PathBuf, String> {
        let mut temps = lock(&self.temps);
        if let Some(temp) = temps.get(id).filter(|temp| temp.0.is_dir()) {
            return Ok(temp.0.clone());
        }
        let n = self.next.load(Ordering::Relaxed);
        let temp = Temp::new(n).map_err(|why| format!("no temporary folder: {why}"))?;
        let path = temp.0.clone();
        temps.insert(id.to_owned(), temp);
        Ok(path)
    }

    /// Remember `program`; the oldest that ended are forgotten.
    pub(super) fn keep(&self, program: Arc<Program>) {
        let mut all = lock(&self.all);
        let conversation = program.new.conversation.clone();
        all.push(program);
        let ended = |one: &Arc<Program>| one.new.conversation == conversation && !one.runs();
        let mut extra = (all.iter().filter(|one| ended(one)).count()).saturating_sub(REMEMBERED);
        all.retain(|one| {
            let goes = extra > 0 && ended(one);
            extra -= usize::from(goes);
            !goes
        });
    }

    pub(super) fn find(&self, conversation: &str, id: &str) -> Option<Arc<Program>> {
        let id = id.trim();
        let all = lock(&self.all);
        let found = |one: &&Arc<Program>| one.new.conversation == conversation && one.new.id == id;
        all.iter().find(found).cloned()
    }

    /// The one of that id, whosever it is.
    pub(super) fn named(&self, id: &str) -> Option<Arc<Program>> {
        lock(&self.all).iter().find(|one| one.new.id == id).cloned()
    }

    /// Those of conversation `id` that run, or of all; the oldest first.
    pub(super) fn running(&self, id: Option<&str>) -> Vec<Arc<Program>> {
        let all = lock(&self.all);
        let theirs = |one: &&Arc<Program>| id.is_none_or(|id| one.new.conversation == id);
        let running = all.iter().filter(theirs).filter(|one| one.runs());
        running.cloned().collect()
    }

    /// Forget those of conversation `id`, or all, with their temporary folder: they end with what this
    /// gives back.
    pub(super) fn leave(&self, id: Option<&str>) -> Left {
        let running = self.running(id);
        let theirs = |one: &str| id.is_none_or(|id| one == id);
        lock(&self.all).retain(|one| !theirs(&one.new.conversation));
        let mut temps = lock(&self.temps);
        let names: Vec<String> = temps.keys().filter(|one| theirs(one)).cloned().collect();
        let temps = names.iter().filter_map(|name| temps.remove(name)).collect();
        Left { running, temps }
    }
}

/// Programs nobody works with any more.
pub(super) struct Left {
    running: Vec<Arc<Program>>,
    temps: Vec<Temp>,
}

impl Left {
    pub(super) fn is_empty(&self) -> bool {
        self.running.is_empty() && self.temps.is_empty()
    }

    /// End them, then remove their temporary folder.
    pub(super) fn end(self) {
        stop_all(&self.running);
    }
}

/// End `programs` side by side: each has its own time to end in.
pub(super) fn stop_all(programs: &[Arc<Program>]) {
    std::thread::scope(|scope| {
        for program in programs {
            scope.spawn(|| program.stop());
        }
    });
}
