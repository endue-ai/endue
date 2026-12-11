//! Following a run's program (ADR 0580): one thread per run reads what it writes to its files as it
//! comes, a look every 50 ms, and ends the run once the program ended: the desk's own child by its
//! exit, a joined one once its process is gone or another. Whatever it wrote before it ended is read
//! first. When the desk's runs are gone (the core ended) it only waits for its child, so no zombie
//! stays; the files stay for the next start.

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::process::Child;
use std::sync::{Mutex, Weak};
use std::thread;
use std::time::Duration;

use super::program::Program;
use super::run::Runs;
use super::run_steps;
use crate::sync::lock;

/// How often the thread looks.
const LOOK: Duration = Duration::from_millis(50);
/// The most a look reads of a file while the program goes on; the rest waits for the next.
const CHUNK: u64 = 1024 * 1024;

/// Follow run `id`, whose program writes to `files` (output, errors); `child` when the desk
/// started it.
pub(super) fn start(
    id: &str,
    runs: Weak<Mutex<Runs>>,
    child: Option<Child>,
    program: Program,
    files: (PathBuf, PathBuf),
) -> io::Result<()> {
    let id = id.to_owned();
    thread::Builder::new()
        .name("desk-agent-run".to_owned())
        .spawn(move || follow(&id, &runs, child, program, files))
        .map(|_| ())
}

fn follow(
    id: &str,
    runs: &Weak<Mutex<Runs>>,
    mut child: Option<Child>,
    program: Program,
    (out, err): (PathBuf, PathBuf),
) {
    let (mut out, mut err) = (Tail::new(out), Tail::new(err));
    loop {
        // Whether it ended, looked at before what it wrote is read, so all of that is read.
        let ended = match &mut child {
            Some(child) => match child.try_wait() {
                Ok(Some(status)) => Some(status.code()),
                Ok(None) => None,
                Err(_) => Some(None),
            },
            None => (!program.alive()).then_some(None),
        };
        let whole = ended.is_some();
        let (said, errors) = (out.read(whole), err.read(whole));
        let Some(runs) = runs.upgrade() else {
            break;
        };
        let mut table = lock(&runs);
        let Some(entry) = table.entry(id) else {
            break;
        };
        run_steps::output(entry, &said);
        run_steps::errors(entry, &errors);
        if let Some(code) = ended {
            run_steps::finish(entry, code);
            table.folder.remove(id);
            return;
        }
        drop(table);
        drop(runs);
        thread::sleep(LOOK);
    }
    if let Some(mut child) = child {
        let _ = child.wait();
    }
}

/// The part of a file not read yet.
struct Tail {
    path: PathBuf,
    file: Option<File>,
    at: u64,
}

impl Tail {
    fn new(path: PathBuf) -> Self {
        Self {
            path,
            file: None,
            at: 0,
        }
    }

    /// What was written since the last read: all of it when `whole`, else at most `CHUNK`.
    fn read(&mut self, whole: bool) -> Vec<u8> {
        if self.file.is_none() {
            self.file = File::open(&self.path).ok();
        }
        let Some(file) = &mut self.file else {
            return Vec::new();
        };
        let mut bytes = Vec::new();
        if file.seek(SeekFrom::Start(self.at)).is_err() {
            return bytes;
        }
        let limit = if whole { u64::MAX } else { CHUNK };
        // What was read before a failure counts too: the next read goes on after it.
        let _ = Read::by_ref(file).take(limit).read_to_end(&mut bytes);
        self.at += u64::try_from(bytes.len()).unwrap_or(u64::MAX);
        bytes
    }
}
