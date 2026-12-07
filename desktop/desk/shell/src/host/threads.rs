//! Threads that stay a while after a job for the next one, so a burst of jobs starts few. A job never
//! waits for another: with no thread free, it gets a new one.

use std::io;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::Duration;

pub type Job = Box<dyn FnOnce() + Send + 'static>;

/// How long a thread with nothing to do waits for a job before it ends.
const STAY: Duration = Duration::from_secs(5);

/// Threads of one name.
#[derive(Clone)]
pub struct Threads {
    name: &'static str,
    free: Arc<Mutex<Free>>,
}

/// The threads that wait, each with the number and the sender its next job comes by.
#[derive(Default)]
struct Free {
    next: u64,
    waiting: Vec<(u64, Sender<Job>)>,
}

impl Threads {
    pub fn new(name: &'static str) -> Self {
        Self {
            name,
            free: Arc::default(),
        }
    }

    pub fn name(&self) -> &'static str {
        self.name
    }

    /// Run `job` on the thread that came free last, or on a new one. Never waits.
    pub fn run(&self, mut job: Job) -> io::Result<()> {
        loop {
            let Some((_, sender)) = self.lock().waiting.pop() else {
                break;
            };
            match sender.send(job) {
                Ok(()) => return Ok(()),
                Err(unsent) => job = unsent.0,
            }
        }
        let threads = self.clone();
        thread::Builder::new()
            .name(self.name.to_owned())
            .spawn(move || threads.work(job))
            .map(drop)
    }

    fn work(&self, mut job: Job) {
        loop {
            // A panic ends the job, not the thread; the panic hook has said it.
            drop(catch_unwind(AssertUnwindSafe(job)));
            let (id, jobs) = self.wait();
            job = match self.take(id, &jobs, STAY) {
                Some(next) => next,
                None => return,
            };
        }
    }

    /// Be among the free threads.
    fn wait(&self) -> (u64, Receiver<Job>) {
        let (sender, jobs) = mpsc::channel();
        let mut free = self.lock();
        free.next += 1;
        let id = free.next;
        free.waiting.push((id, sender));
        (id, jobs)
    }

    /// The next job for free thread `id`, or none once it waited for `stay`.
    fn take(&self, id: u64, jobs: &Receiver<Job>, stay: Duration) -> Option<Job> {
        match jobs.recv_timeout(stay) {
            Ok(job) => Some(job),
            Err(RecvTimeoutError::Disconnected) => None,
            Err(RecvTimeoutError::Timeout) => {
                let mut free = self.lock();
                let before = free.waiting.len();
                free.waiting.retain(|(waiting, _)| *waiting != id);
                let mine = free.waiting.len() == before;
                drop(free);
                // Taken from the list as the wait ended: its job is on the way.
                if mine { jobs.recv().ok() } else { None }
            }
        }
    }

    fn lock(&self) -> MutexGuard<'_, Free> {
        self.free.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;
    use std::thread::ThreadId;

    use super::*;

    const WAIT: Duration = Duration::from_secs(10);

    /// Run one job to its end, and wait until its thread is free again.
    fn one(threads: &Threads) -> ThreadId {
        let (done, at) = mpsc::channel();
        let ran = threads.run(Box::new(move || {
            done.send(thread::current().id()).unwrap();
        }));
        ran.unwrap();
        let id = at.recv_timeout(WAIT).unwrap();
        while threads.lock().waiting.is_empty() {
            thread::yield_now();
        }
        id
    }

    #[test]
    fn jobs_one_after_another_run_on_one_thread() {
        let threads = Threads::new("test-threads");
        let ran: HashSet<ThreadId> = (0..100).map(|_| one(&threads)).collect();
        assert_eq!(ran.len(), 1);
    }

    #[test]
    fn a_job_never_waits_for_another_to_end() {
        let threads = Threads::new("test-threads");
        let (go, held) = mpsc::channel::<()>();
        let first = threads.run(Box::new(move || assert!(held.recv().is_err())));
        first.unwrap();
        let (done, ended) = mpsc::channel();
        let second = threads.run(Box::new(move || done.send(()).unwrap()));
        second.unwrap();
        ended.recv_timeout(WAIT).unwrap();
        drop(go);
    }

    #[test]
    fn a_job_that_panics_leaves_its_thread_for_the_next() {
        let threads = Threads::new("test-threads");
        threads.run(Box::new(|| panic!("a job's own"))).unwrap();
        while threads.lock().waiting.is_empty() {
            thread::yield_now();
        }
        one(&threads);
    }

    #[test]
    fn a_thread_that_waited_long_ends_unless_a_job_was_on_the_way() {
        let threads = Threads::new("test-threads");
        let (id, jobs) = threads.wait();
        assert!(threads.take(id, &jobs, Duration::ZERO).is_none());
        assert!(threads.lock().waiting.is_empty());

        // Its sender was taken as its wait ended, and the job comes a moment later.
        let (id, jobs) = threads.wait();
        let (_, sender) = threads.lock().waiting.pop().unwrap();
        let late = thread::spawn(move || {
            thread::sleep(Duration::from_millis(50));
            sender.send(Box::new(|| {}) as Job).unwrap();
        });
        assert!(threads.take(id, &jobs, Duration::ZERO).is_some());
        late.join().unwrap();
    }
}
