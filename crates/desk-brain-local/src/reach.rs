//! Whether an agent program (Codex, Claude Code) can answer now. That it runs, `--version` says;
//! that nobody is signed in to it, only a run that asks it something does: a key or a provider of
//! the person's own answers without a sign-in, so asking the program about its login would leave
//! those out. What such a run showed is kept as what `--version` said is (ADR 0902).

use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use desk_brain::{BrainFailure, Unavailable};

use crate::program::{Program, run_program};

/// How long it is kept, so brain.status does not start a program every time.
const KEPT: Duration = Duration::from_secs(30);
/// How long `--version` may take.
const QUICK: Duration = Duration::from_secs(15);

type Kept = Option<(Instant, Result<(), BrainFailure>)>;

/// Whether one program can answer, as last seen.
#[derive(Default)]
pub(crate) struct Reach(Mutex<Kept>);

impl Reach {
    /// Whether the program `name` at `path` can answer: what is kept, else whether it runs.
    pub(crate) fn now(&self, name: &str, path: &Path, folder: &Path) -> Result<(), BrainFailure> {
        let mut kept = self.lock();
        if let Some((_, can)) = kept.as_ref().filter(|(at, _)| at.elapsed() < KEPT) {
            return can.clone();
        }
        let quick = Program {
            path,
            name,
            timeout: QUICK,
        };
        let runs = run_program(&quick, &["--version".to_owned()], "", folder)
            .is_ok_and(|output| output.success);
        let can = runs.then_some(()).ok_or_else(|| {
            let path = path.display();
            BrainFailure::Unreachable(format!("{name} does not run at {path}"))
        });
        *kept = Some((Instant::now(), can.clone()));
        can
    }

    /// Keep what a run that was asked something showed: it answered, or nobody is signed in.
    pub(crate) fn seen<T>(&self, run: &Result<T, BrainFailure>) {
        let can = match run {
            Ok(_) => Ok(()),
            Err(BrainFailure::Unreachable(why)) if Unavailable::of(why).is_some() => {
                Err(BrainFailure::Unreachable(why.clone()))
            }
            Err(_) => return,
        };
        *self.lock() = Some((Instant::now(), can));
    }

    fn lock(&self) -> MutexGuard<'_, Kept> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
