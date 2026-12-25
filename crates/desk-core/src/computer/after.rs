//! What is kept of an act once it is over (ADR 0979): the replay's picture after it and what to hide
//! there, the run's screenshot, how the window with the keys looks. The act is answered first: each
//! of these is a job on a thread of its own, side by side. They look at the screen as the act left
//! it, so an agent's next input waits until they ended (`goes`), and so does whoever reads the
//! records (`kept`), `MOST` at most. A job that an input went past is `late`. On a core that nobody
//! shares a job runs at once, before the act is answered.

use std::collections::BTreeMap;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, Weak};
use std::time::Duration;

use crate::handler::Core;

/// The longest anyone waits for a job: an app that hangs is given up on after seconds.
const MOST: Duration = Duration::from_secs(2);

/// The jobs on their way.
#[derive(Default)]
pub(crate) struct After {
    jobs: Mutex<Jobs>,
    ended: Condvar,
}

#[derive(Default)]
struct Jobs {
    /// How many acts went out: a job is of the last one before it.
    act: u64,
    /// How many jobs were asked for: a job's number is its place among them, from 1.
    asked: u64,
    /// The jobs that have not ended, by number, each with its act.
    open: BTreeMap<u64, u64>,
}

impl After {
    fn jobs(&self) -> MutexGuard<'_, Jobs> {
        self.jobs.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Wait while `open` says so of the jobs, `most` at most.
    fn wait(&self, most: Duration, open: impl Fn(&Jobs) -> bool) -> MutexGuard<'_, Jobs> {
        let waited = (self.ended).wait_timeout_while(self.jobs(), most, |jobs| open(jobs));
        waited.unwrap_or_else(|e| e.into_inner()).0
    }

    /// An act's input goes out now. An agent's `waits` for the jobs of the acts before it.
    pub(super) fn goes(&self, waits: bool) {
        self.goes_within(if waits { MOST } else { Duration::ZERO });
    }

    fn goes_within(&self, most: Duration) {
        self.wait(most, |jobs| !jobs.open.is_empty()).act += 1;
    }

    /// Wait until everything is kept of the acts that went out so far.
    pub(super) fn kept(&self) {
        let so_far = self.jobs().act;
        // The first job that is open is of the earliest act.
        let open =
            |jobs: &Jobs| matches!(jobs.open.first_key_value(), Some((_, act)) if *act <= so_far);
        drop(self.wait(MOST, open));
    }

    /// One more job, of the last act that went out: its number and that act.
    fn asked(&self) -> (u64, u64) {
        let mut jobs = self.jobs();
        jobs.asked += 1;
        let (job, act) = (jobs.asked, jobs.act);
        jobs.open.insert(job, act);
        (job, act)
    }

    fn ends(&self, job: u64) {
        self.jobs().open.remove(&job);
        self.ended.notify_all();
    }
}

/// What a job looks at: the screen as its act left it.
pub(super) struct Left<'a> {
    after: &'a After,
    /// Its number, 0 for one done at once.
    job: u64,
    act: u64,
}

impl Left<'_> {
    /// Whether another act's input went out since, so what is there may be what that one left.
    pub(super) fn late(&self) -> bool {
        self.after.jobs().act > self.act
    }

    /// Wait until the jobs asked for before this one ended: what they write comes first.
    pub(super) fn in_turn(&self) {
        let earlier = |jobs: &mut Jobs| {
            let first = jobs.open.first_key_value();
            first.is_some_and(|(first, _)| *first < self.job)
        };
        drop(self.after.ended.wait_while(self.after.jobs(), earlier));
    }
}

/// A job from when it is asked for until it ended, however it ends.
struct Job {
    core: Arc<Core>,
    job: u64,
    act: u64,
}

impl Job {
    fn run(self, job: impl FnOnce(&Core, &Left<'_>)) {
        let left = Left {
            after: &self.core.computer.after,
            job: self.job,
            act: self.act,
        };
        job(&self.core, &left);
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        self.core.computer.after.ends(self.job);
    }
}

impl Core {
    /// Do `job` for the act that went out last, once it is answered.
    pub(super) fn after_act(&self, job: impl FnOnce(&Core, &Left<'_>) + Send + 'static) {
        let Some(core) = self.connectors.me.get().and_then(Weak::upgrade) else {
            let after = &self.computer.after;
            let act = after.jobs().act;
            return job(self, &Left { after, job: 0, act });
        };
        let (number, act) = core.computer.after.asked();
        let asked = Job {
            core,
            job: number,
            act,
        };
        // Without a thread for it the job is dropped: the act went well all the same.
        let _ = std::thread::Builder::new()
            .name("desk-after-act".to_owned())
            .spawn(move || asked.run(job));
    }
}

#[cfg(test)]
#[path = "after_tests.rs"]
mod tests;
