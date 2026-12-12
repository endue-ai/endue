//! A sensor in memory for tests: it answers the readings a test sets, and counts its reads.

use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

use super::{Readings, Sensor};

/// Answers what it was told last.
#[derive(Debug, Default)]
pub struct FakeSensor {
    readings: Mutex<Readings>,
    reads: AtomicUsize,
}

impl FakeSensor {
    pub fn new(readings: Readings) -> Self {
        Self {
            readings: Mutex::new(readings),
            reads: AtomicUsize::new(0),
        }
    }

    /// Answer `readings` from the next read on.
    pub fn set(&self, readings: Readings) {
        *self.readings.lock().unwrap_or_else(|p| p.into_inner()) = readings;
    }

    /// Change what the next reads answer.
    pub fn change(&self, change: impl FnOnce(&mut Readings)) {
        change(&mut self.readings.lock().unwrap_or_else(|p| p.into_inner()));
    }

    /// How many times it was read.
    pub fn reads(&self) -> usize {
        self.reads.load(Ordering::Relaxed)
    }
}

impl Sensor for FakeSensor {
    fn read(&self) -> Readings {
        self.reads.fetch_add(1, Ordering::Relaxed);
        *self.readings.lock().unwrap_or_else(|p| p.into_inner())
    }
}
