//! What waits for a job and what does not, and that a job that ends badly holds nobody up.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;

use super::*;

/// Longer than anything here takes, for what must come.
const COMES: Duration = Duration::from_secs(20);
/// How long what must not come is waited for.
const NOT: Duration = Duration::from_millis(60);

fn left(after: &After, (job, act): (u64, u64)) -> Left<'_> {
    Left { after, job, act }
}

#[test]
fn an_agents_input_waits_for_the_jobs_and_another_makes_them_late() {
    let after = After::default();
    after.goes(true);
    let job = after.asked();
    assert!(!left(&after, job).late());
    let (went, gone) = mpsc::channel();
    std::thread::scope(|scope| {
        scope.spawn(|| {
            after.goes_within(COMES);
            went.send(()).unwrap();
        });
        assert!(gone.recv_timeout(NOT).is_err(), "it waits");
        assert!(!left(&after, job).late(), "nothing went out yet");
        after.ends(job.0);
        gone.recv_timeout(COMES)
            .expect("it goes once the job ended");
    });
    // The person's own act, or an app's, waits for nothing.
    let job = after.asked();
    after.goes(false);
    assert!(left(&after, job).late());
}

#[test]
fn an_app_that_hangs_holds_an_input_up_only_so_long() {
    let after = After::default();
    let job = after.asked();
    after.goes_within(NOT);
    assert!(left(&after, job).late(), "it went past the job");
    assert!(
        MOST <= Duration::from_secs(3),
        "a person would call it stuck"
    );
}

#[test]
fn a_reader_waits_for_the_acts_so_far_and_not_for_later_ones() {
    let after = After::default();
    after.goes(true);
    let first = after.asked();
    let (read, done) = mpsc::channel();
    std::thread::scope(|scope| {
        scope.spawn(|| {
            after.kept();
            read.send(()).unwrap();
        });
        assert!(done.recv_timeout(NOT).is_err());
        // Another act goes on meanwhile and leaves a job of its own.
        after.goes(false);
        let later = after.asked();
        after.ends(first.0);
        done.recv_timeout(COMES).expect("the acts so far are kept");
        after.ends(later.0);
    });
    after.kept();
}

#[test]
fn jobs_write_in_the_order_they_were_asked_for() {
    let after = After::default();
    let (first, second, third) = (after.asked(), after.asked(), after.asked());
    let written = AtomicBool::new(false);
    std::thread::scope(|scope| {
        let last = scope.spawn(|| {
            left(&after, second).in_turn();
            written.load(Ordering::Acquire)
        });
        // One that was asked for later and is quicker changes nothing.
        after.ends(third.0);
        std::thread::sleep(NOT);
        written.store(true, Ordering::Release);
        after.ends(first.0);
        assert!(last.join().unwrap(), "it wrote before the first one");
    });
    // One done at once has nobody before it.
    left(&after, (0, 0)).in_turn();
}
