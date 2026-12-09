//! Ranked locks: their order in a debug build, and no trace of it in a release build.

use std::sync::{Arc, Mutex};

use desk_handoff::{Rank, Ranked};

enum Outer {}

impl Rank for Outer {
    const RANK: u16 = 1;
    const NAME: &'static str = "Outer";
}

enum Inner {}

impl Rank for Inner {
    const RANK: u16 = 2;
    const NAME: &'static str = "Inner";
}

fn locks() -> (Ranked<Outer, u32>, Ranked<Inner, u32>) {
    (Ranked::new(0), Ranked::new(0))
}

/// Whether `f` panics, on a thread of its own.
fn panics(f: impl FnOnce() + Send + 'static) -> Option<String> {
    let why = std::thread::spawn(f).join().err()?;
    Some(why.downcast_ref::<String>().cloned().unwrap_or_default())
}

#[test]
#[cfg(debug_assertions)]
fn two_ranked_locks_taken_in_the_wrong_order_panic_in_a_debug_build_in_the_right_order_they_do_not_and_a_lock_let_go_may_be_taken_again()
 {
    let wrong = panics(|| {
        let (outer, inner) = locks();
        let _inner = inner.lock();
        drop(outer.lock());
    });
    let why = wrong.expect("the wrong order panics");
    assert!(why.contains("Outer (rank 1)"), "{why}");
    assert!(why.contains("Inner (rank 2)"), "{why}");

    let (outer, inner) = locks();
    let held = outer.lock();
    *inner.lock() += 1;
    *inner.lock() += 1;
    drop(held);
    // Neither is held any more, so either may be taken first.
    *inner.lock() += 1;
    *outer.lock() += 1;
    assert_eq!((*outer.lock(), *inner.lock()), (1, 3));
}

#[test]
#[cfg(debug_assertions)]
fn two_locks_of_one_rank_are_not_taken_one_under_the_other() {
    let twice = panics(|| {
        let (one, other) = (locks().0, locks().0);
        let _one = one.lock();
        drop(other.lock());
    });
    assert!(twice.is_some());
}

#[test]
#[cfg(debug_assertions)]
fn locks_let_go_in_any_order_leave_the_others_held() {
    let wrong = panics(|| {
        let (outer, inner) = locks();
        let first = outer.lock();
        let _second = inner.lock();
        drop(first);
        drop(outer.lock());
    });
    assert!(wrong.is_some(), "the inner one is still held");
}

#[test]
#[cfg(debug_assertions)]
fn a_lock_another_thread_holds_is_not_in_the_way() {
    let inner = Arc::new(locks().1);
    let held = inner.lock();
    assert_eq!(panics(|| drop(locks().0.lock())), None);
    drop(held);
}

#[test]
#[cfg(not(debug_assertions))]
fn a_release_builds_ranked_lock_checks_nothing() {
    let wrong = panics(|| {
        let (outer, inner) = locks();
        let _inner = inner.lock();
        drop(outer.lock());
    });
    assert_eq!(wrong, None);
}

#[test]
fn a_ranked_lock_is_the_size_of_the_plain_one() {
    assert_eq!(size_of::<Ranked<Outer, u32>>(), size_of::<Mutex<u32>>());
    #[cfg(not(debug_assertions))]
    assert_eq!(
        size_of::<desk_handoff::Guard<'_, u32>>(),
        size_of::<std::sync::MutexGuard<'_, u32>>()
    );
}

#[test]
fn a_lock_tried_for_waits_for_nothing_so_its_order_is_not_checked() {
    let (outer, inner) = locks();
    let held = inner.lock();
    *outer.try_lock().expect("no one has it") += 1;
    assert!(inner.try_lock().is_none(), "this thread has it");
    drop(held);
    assert_eq!(*outer.lock(), 1);
}

#[test]
fn a_lock_poisoned_by_a_panic_is_taken_over() {
    let outer = Arc::new(locks().0);
    let theirs = Arc::clone(&outer);
    let why = panics(move || {
        *theirs.lock() = 7;
        let _held = theirs.lock();
        panic!("{}", "while it holds the lock");
    });
    assert!(why.is_some());
    assert_eq!(*outer.lock(), 7);
    assert_eq!(outer.try_lock().map(|held| *held), Some(7));
}
