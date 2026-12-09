//! A mutex with a rank. A thread takes ranked locks only in rising rank, so no two threads can each
//! wait for what the other holds. A debug build panics where code breaks that, before it waits; a
//! release build checks nothing, and its lock is the standard library's. A lock poisoned by a panic
//! is taken over.

use std::fmt;
use std::marker::PhantomData;
use std::ops::{Deref, DerefMut};
use std::sync::{Mutex, MutexGuard, TryLockError};

use held::Held;

/// Which lock a `Ranked` is: one type for each.
pub trait Rank {
    /// Its place in the order: it is taken only under locks of a lower rank.
    const RANK: u16;
    /// What the panic calls it.
    const NAME: &'static str;
}

/// A mutex that is taken only under locks of a lower rank than `R`'s.
pub struct Ranked<R, T> {
    lock: Mutex<T>,
    rank: PhantomData<fn() -> R>,
}

/// A hold of a `Ranked`, until it goes.
#[must_use = "the lock is let go at once"]
pub struct Guard<'a, T> {
    guard: MutexGuard<'a, T>,
    _held: Held,
}

impl<R: Rank, T> Ranked<R, T> {
    pub const fn new(value: T) -> Ranked<R, T> {
        Ranked {
            lock: Mutex::new(value),
            rank: PhantomData,
        }
    }

    /// Take the lock. Panics in a debug build when this thread holds one of this rank or a higher.
    pub fn lock(&self) -> Guard<'_, T> {
        Held::check::<R>();
        let guard = self.lock.lock().unwrap_or_else(|e| e.into_inner());
        Guard::new::<R>(guard)
    }

    /// The lock if no one has it. It waits for nothing, so any order will do.
    pub fn try_lock(&self) -> Option<Guard<'_, T>> {
        let guard = match self.lock.try_lock() {
            Ok(guard) => guard,
            Err(TryLockError::Poisoned(poisoned)) => poisoned.into_inner(),
            Err(TryLockError::WouldBlock) => return None,
        };
        Some(Guard::new::<R>(guard))
    }
}

impl<R: Rank, T: Default> Default for Ranked<R, T> {
    fn default() -> Ranked<R, T> {
        Ranked::new(T::default())
    }
}

impl<R, T: fmt::Debug> fmt::Debug for Ranked<R, T> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.lock.fmt(f)
    }
}

impl<'a, T> Guard<'a, T> {
    fn new<R: Rank>(guard: MutexGuard<'a, T>) -> Guard<'a, T> {
        Guard {
            guard,
            _held: Held::take::<R>(),
        }
    }
}

impl<T> Deref for Guard<'_, T> {
    type Target = T;

    fn deref(&self) -> &T {
        &self.guard
    }
}

impl<T> DerefMut for Guard<'_, T> {
    fn deref_mut(&mut self) -> &mut T {
        &mut self.guard
    }
}

/// The ranked locks each thread holds.
#[cfg(debug_assertions)]
mod held {
    use std::cell::RefCell;

    use super::Rank;

    // A thread that ends has none any more: what its other locals do as they go is not checked.
    thread_local! {
        static HELD: RefCell<Vec<(u16, &'static str)>> = const { RefCell::new(Vec::new()) };
    }

    /// One of them.
    pub struct Held(u16);

    impl Held {
        /// Panic if this thread may not take `R` now. A thread that panics already only lets go.
        pub fn check<R: Rank>() {
            if std::thread::panicking() {
                return;
            }
            let highest = HELD.try_with(|held| held.borrow().iter().copied().max());
            let Ok(Some((rank, name))) = highest else {
                return;
            };
            assert!(
                rank < R::RANK,
                "the lock {} (rank {}) is taken under {name} (rank {rank}): ranked locks are taken in rising rank",
                R::NAME,
                R::RANK,
            );
        }

        pub fn take<R: Rank>() -> Held {
            let _ = HELD.try_with(|held| held.borrow_mut().push((R::RANK, R::NAME)));
            Held(R::RANK)
        }
    }

    impl Drop for Held {
        fn drop(&mut self) {
            let _ = HELD.try_with(|held| {
                let mut held = held.borrow_mut();
                if let Some(at) = held.iter().rposition(|(rank, _)| *rank == self.0) {
                    held.remove(at);
                }
            });
        }
    }
}

/// A release build keeps no count of them.
#[cfg(not(debug_assertions))]
mod held {
    use super::Rank;

    pub struct Held;

    impl Held {
        pub fn check<R: Rank>() {}

        pub fn take<R: Rank>() -> Held {
            Held
        }
    }
}
