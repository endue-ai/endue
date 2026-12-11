//! A decision client in memory: it answers what it was told, after the delay it was given, and
//! keeps every request it was asked.

use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use crate::Decide;
use crate::wire::{Decision, DecisionRequest};

/// Answers `answer` (an error when `None`) after `delay`.
#[derive(Debug)]
pub struct FakeDecisions {
    inner: Mutex<(Option<Decision>, Duration, Vec<DecisionRequest>)>,
}

impl FakeDecisions {
    pub fn answering(answer: Decision) -> Self {
        Self {
            inner: Mutex::new((Some(answer), Duration::ZERO, Vec::new())),
        }
    }

    pub fn failing() -> Self {
        Self {
            inner: Mutex::new((None, Duration::ZERO, Vec::new())),
        }
    }

    pub fn after(self, delay: Duration) -> Self {
        self.lock().1 = delay;
        self
    }

    /// Answer `answer` from now on.
    pub fn set(&self, answer: Decision) {
        self.lock().0 = Some(answer);
    }

    /// Every request so far.
    pub fn asked(&self) -> Vec<DecisionRequest> {
        self.lock().2.clone()
    }

    fn lock(&self) -> MutexGuard<'_, (Option<Decision>, Duration, Vec<DecisionRequest>)> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl Decide for FakeDecisions {
    fn decide(&self, request: &DecisionRequest) -> Result<Decision, String> {
        let (answer, delay) = {
            let mut inner = self.lock();
            inner.2.push(request.clone());
            (inner.0.clone(), inner.1)
        };
        std::thread::sleep(delay);
        answer.ok_or_else(|| "the fake fails".to_owned())
    }
}
