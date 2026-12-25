//! The queue from the thread that lays frames out to the one that draws each at its time. A frame
//! replaces the one that waits for its slot, or waits behind the one before its slot, so a frame the
//! drawing thread is late for is drawn at once, not dropped; more than that never wait, and the
//! oldest goes. A frame of the pictures alone draws the last scene again with the newest pictures,
//! and so does a scene that waits: the first is dropped for the second, never the other way.

use std::collections::VecDeque;
use std::time::Instant;

use crate::sync::{self, Condvar, Mutex, MutexGuard};

/// The most frames waiting: the one due, and the next slot's.
const WAITING: usize = 2;

/// A frame, as far as the queue looks into it.
pub trait Frame {
    /// The beat a frame is laid out on.
    type Slot: Copy + PartialEq;

    /// The beat it was laid out on.
    fn slot(&self) -> Self::Slot;

    /// Whether it brings a scene: one that brings none, of the pictures alone, draws the last.
    fn brings_scene(&self) -> bool;
}

struct Mail<F, S> {
    waiting: VecDeque<F>,
    stop: bool,
    state: S,
}

/// The frames `F` that wait, and what else the two threads share (`S`).
pub struct Queue<F, S> {
    mail: Mutex<Mail<F, S>>,
    wake: Condvar,
}

impl<F: Frame, S> Queue<F, S> {
    pub fn new(state: S) -> Queue<F, S> {
        let mail = Mail {
            waiting: VecDeque::new(),
            stop: false,
            state,
        };
        Queue {
            mail: Mutex::new(mail),
            wake: Condvar::new(),
        }
    }

    fn lock(&self) -> MutexGuard<'_, Mail<F, S>> {
        self.mail.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Read or change what the threads share beside the frames.
    pub fn with<R>(&self, look: impl FnOnce(&mut S) -> R) -> R {
        look(&mut self.lock().state)
    }

    /// A frame to draw: it replaces the one waiting for its slot, or waits behind it; a frame of
    /// the pictures alone keeps a scene still waiting (drawn now, it shows the newest pictures too).
    pub fn hand(&self, frame: F) {
        let mut mail = self.lock();
        if !frame.brings_scene() && mail.waiting.iter().any(F::brings_scene) {
            return;
        }
        if (mail.waiting.back()).is_some_and(|last| last.slot() == frame.slot()) {
            mail.waiting.pop_back();
        }
        mail.waiting.push_back(frame);
        while mail.waiting.len() > WAITING {
            mail.waiting.pop_front();
        }
        self.wake.notify_all();
    }

    /// The next frame, at the time `due` says for its slot (asked once a frame); `None` once the
    /// queue stops, whatever still waits.
    pub fn next(&self, mut due: impl FnMut(F::Slot, &S) -> Instant) -> Option<F> {
        let mut mail = self.lock();
        loop {
            if mail.stop {
                return None;
            }
            let Some(slot) = mail.waiting.front().map(F::slot) else {
                mail = sync::wait(&self.wake, mail);
                continue;
            };
            let at = due(slot, &mail.state);
            mail = sync::wait_until(&self.mail, &self.wake, mail, at, |mail| mail.stop);
            if mail.stop {
                return None;
            }
            if let Some(frame) = mail.waiting.pop_front() {
                return Some(frame);
            }
        }
    }

    /// No more frames: `next` ends, also one that waits.
    pub fn stop(&self) {
        self.lock().stop = true;
        self.wake.notify_all();
    }
}

#[cfg(all(test, not(loom)))]
#[path = "queue_tests.rs"]
mod tests;
