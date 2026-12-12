//! An output in memory, for tests here and in the crates above: the test plays the device's part,
//! pulling samples as cpal's callback would, and gets back what the speaker would have played.

use std::any::Any;
use std::sync::{Arc, Mutex, MutexGuard};

use super::speaker::{OutputDevice, Pull};
use crate::Error;

/// An `OutputDevice` at `rate` (16 kHz unless given), open while the speaker holds it.
pub struct FakeOutput {
    rate: u32,
    pull: Arc<Mutex<Option<Pull>>>,
    opened: Mutex<usize>,
    failure: Mutex<Option<Error>>,
}

/// Takes the pull away when the speaker closes the output, as dropping a cpal stream does.
struct Registration(Arc<Mutex<Option<Pull>>>);

impl Drop for Registration {
    fn drop(&mut self) {
        lock(&self.0).take();
    }
}

impl FakeOutput {
    pub fn new() -> Self {
        Self::at(16_000)
    }

    pub fn at(rate: u32) -> Self {
        Self {
            rate,
            pull: Arc::default(),
            opened: Mutex::new(0),
            failure: Mutex::new(None),
        }
    }

    /// The next `open` fails with `error`.
    pub fn fail_next(&self, error: Error) {
        *lock(&self.failure) = Some(error);
    }

    /// Pull `samples` samples as the device would; silence while the output is closed.
    pub fn advance(&self, samples: usize) -> Vec<f32> {
        let mut out = vec![0.0; samples];
        if let Some(pull) = lock(&self.pull).as_mut() {
            pull(&mut out);
        }
        out
    }

    /// Whether the speaker holds the output open.
    pub fn is_open(&self) -> bool {
        lock(&self.pull).is_some()
    }

    /// How many times the output was opened.
    pub fn opened(&self) -> usize {
        *lock(&self.opened)
    }
}

impl Default for FakeOutput {
    fn default() -> Self {
        Self::new()
    }
}

impl OutputDevice for FakeOutput {
    fn open(&self, pull: Pull) -> Result<(Box<dyn Any + Send>, u32), Error> {
        if let Some(error) = lock(&self.failure).take() {
            return Err(error);
        }
        *lock(&self.pull) = Some(pull);
        *lock(&self.opened) += 1;
        Ok((Box::new(Registration(Arc::clone(&self.pull))), self.rate))
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}
