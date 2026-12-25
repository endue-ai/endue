//! A decision client in memory: it answers what it was told, after the delay it was given, and
//! keeps every request it was asked and how often it was told to be ready.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use crate::Decide;
use crate::wire::{Decision, DecisionRequest};

/// Answers in turn, the last answer from then on, each after `delay`; an error where there is none.
#[derive(Debug)]
pub struct FakeDecisions {
    inner: Mutex<Inner>,
    readied: AtomicUsize,
}

#[derive(Debug, Default)]
struct Inner {
    answers: VecDeque<Decision>,
    delay: Duration,
    asked: Vec<DecisionRequest>,
}

impl FakeDecisions {
    pub fn answering(answer: Decision) -> Self {
        Self::failing().then(answer)
    }

    pub fn failing() -> Self {
        Self {
            inner: Mutex::default(),
            readied: AtomicUsize::new(0),
        }
    }

    /// Answer `answer` once the one before was given.
    pub fn then(self, answer: Decision) -> Self {
        self.lock().answers.push_back(answer);
        self
    }

    pub fn after(self, delay: Duration) -> Self {
        self.lock().delay = delay;
        self
    }

    /// Answer `answer` from now on.
    pub fn set(&self, answer: Decision) {
        self.lock().answers = VecDeque::from([answer]);
    }

    /// Every request so far.
    pub fn asked(&self) -> Vec<DecisionRequest> {
        self.lock().asked.clone()
    }

    /// How often a line began.
    pub fn readied(&self) -> usize {
        self.readied.load(Ordering::SeqCst)
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl Decide for FakeDecisions {
    fn decide(&self, request: &DecisionRequest) -> Result<Decision, String> {
        let (answer, delay) = {
            let mut inner = self.lock();
            inner.asked.push(request.clone());
            let answer = match inner.answers.len() {
                0 | 1 => inner.answers.front().cloned(),
                _ => inner.answers.pop_front(),
            };
            (answer, inner.delay)
        };
        std::thread::sleep(delay);
        answer.ok_or_else(|| "the fake fails".to_owned())
    }

    fn ready(&self) {
        self.readied.fetch_add(1, Ordering::SeqCst);
    }
}
