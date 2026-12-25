//! A flag that ends a run of an outside program: shared by whoever runs it and whoever may stop it
//! ("stop everything", ADR 0642). Shortcuts (ADR 0640) and the desk's app scripts (ADR 0765) end a
//! run at once, `cancelled`, when its stop is raised.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

/// Raised to end a run. A run whose stop is raised, before or while it runs, ends `cancelled`.
#[derive(Debug, Clone, Default)]
pub struct Stop(Arc<AtomicBool>);

impl Stop {
    /// A stop not raised yet.
    pub fn new() -> Self {
        Self::default()
    }

    /// End the run this stop belongs to.
    pub fn raise(&self) {
        self.0.store(true, Ordering::SeqCst);
    }

    /// Whether it was raised.
    pub fn raised(&self) -> bool {
        self.0.load(Ordering::SeqCst)
    }
}
