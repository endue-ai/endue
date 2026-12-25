//! A thread that runs a task every period until it is dropped: the connector scheduler that the
//! core starts for every connector it runs (`desk-connector-scheduler`, 1 s in the desk).

use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::thread::{self, JoinHandle};
use std::time::Duration;

/// Runs a task on its own named thread every period, until it is dropped or the task answers
/// `false` (what it ticks is gone). When the OS does not start the thread, nothing runs.
pub struct PeriodicThread {
    stop: Option<Sender<()>>,
    thread: Option<JoinHandle<()>>,
}

impl PeriodicThread {
    /// Run `task` every `period` on the thread `name`; the first run is one period from now.
    pub fn start(
        name: &str,
        period: Duration,
        mut task: impl FnMut() -> bool + Send + 'static,
    ) -> Self {
        let (stop, stopped) = mpsc::channel::<()>();
        let thread = thread::Builder::new()
            .name(name.to_owned())
            .spawn(move || {
                while let Err(RecvTimeoutError::Timeout) = stopped.recv_timeout(period) {
                    if !task() {
                        break;
                    }
                }
            })
            .ok();
        Self {
            stop: Some(stop),
            thread,
        }
    }
}

impl Drop for PeriodicThread {
    fn drop(&mut self) {
        // Dropping the sender wakes the thread at once; joining waits for a run in progress. What
        // the task ticks can go last on this very thread, mid-run: it must not wait for itself.
        drop(self.stop.take());
        if let Some(thread) = self.thread.take()
            && thread.thread().id() != thread::current().id()
        {
            let _ = thread.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::Instant;

    const PERIOD: Duration = Duration::from_millis(5);

    fn counter() -> (Arc<AtomicUsize>, impl FnMut() -> bool + Send + 'static) {
        let runs = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&runs);
        (runs, move || {
            counted.fetch_add(1, Ordering::SeqCst);
            true
        })
    }

    fn wait_for(runs: &AtomicUsize, at_least: usize) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while runs.load(Ordering::SeqCst) < at_least {
            assert!(
                Instant::now() < deadline,
                "the thread never ran {at_least} times"
            );
            thread::sleep(PERIOD);
        }
    }

    #[test]
    fn it_runs_every_period_without_a_call_and_stops_when_dropped() {
        let (runs, task) = counter();
        let periodic = PeriodicThread::start("desk-periodic-test", PERIOD, task);
        wait_for(&runs, 3);
        drop(periodic);
        let after = runs.load(Ordering::SeqCst);
        thread::sleep(PERIOD * 6);
        assert_eq!(
            runs.load(Ordering::SeqCst),
            after,
            "it ran after it was dropped"
        );
    }

    #[test]
    fn it_ends_when_the_task_answers_false() {
        let runs = Arc::new(AtomicUsize::new(0));
        let counted = Arc::clone(&runs);
        let _periodic = PeriodicThread::start("desk-periodic-test", PERIOD, move || {
            counted.fetch_add(1, Ordering::SeqCst) < 1
        });
        wait_for(&runs, 2);
        thread::sleep(PERIOD * 6);
        assert_eq!(runs.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn dropped_on_its_own_thread_it_does_not_wait_for_itself() {
        let slot: Arc<Mutex<Option<PeriodicThread>>> = Arc::default();
        let runs = Arc::new(AtomicUsize::new(0));
        let (held, counted) = (Arc::clone(&slot), Arc::clone(&runs));
        let periodic = PeriodicThread::start("desk-periodic-test", PERIOD, move || {
            // Its last owner drops it here, as the core can go last on the scheduler's thread.
            let own = held.lock().unwrap_or_else(|e| e.into_inner()).take();
            if own.is_some() {
                counted.fetch_add(1, Ordering::SeqCst);
            }
            drop(own);
            true
        });
        *slot.lock().unwrap_or_else(|e| e.into_inner()) = Some(periodic);
        wait_for(&runs, 1);
        thread::sleep(PERIOD * 6);
        assert_eq!(
            runs.load(Ordering::SeqCst),
            1,
            "it went on after it dropped itself"
        );
    }
}
