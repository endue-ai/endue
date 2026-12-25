//! The minute after the official list could not be had (ADR 0861): market.list names the same
//! problem and asks the network nothing until it passes, so a desk whose origin is down or refuses
//! does not ask on every listing. It is held in memory only: a restart asks at once. app.install of
//! an official id asks again whatever the minute, and a kept copy that passes is read before this.

use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use crate::handler::Core;

/// How long market.list does not ask again for a list that could not be had.
pub(crate) const MINUTE: Duration = Duration::from_secs(60);

/// When the list last could not be had, and why; none once it was had.
#[derive(Default)]
pub(crate) struct Unhad(Mutex<Option<(Instant, String)>>);

impl Unhad {
    fn held(&self) -> MutexGuard<'_, Option<(Instant, String)>> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// The list through `read`, unless it could not be had less than a minute ago and `ask_again`
    /// is false: then why it could not, and nothing is asked.
    pub(crate) fn read<T>(
        &self,
        ask_again: bool,
        read: impl FnOnce() -> Result<T, String>,
    ) -> Result<T, String> {
        if !ask_again {
            let held = self.held();
            if let Some((at, why)) = held.as_ref()
                && at.elapsed() < MINUTE
            {
                return Err(why.clone());
            }
        }
        let read = read();
        *self.held() = read.as_ref().err().map(|why| (Instant::now(), why.clone()));
        read
    }

    /// Move the last failure a minute back, as if the minute had passed.
    #[cfg(debug_assertions)]
    fn pass(&self) {
        let mut held = self.held();
        let earlier = held.as_ref().and_then(|(at, _)| at.checked_sub(MINUTE));
        match (held.as_mut(), earlier) {
            (Some((at, _)), Some(earlier)) => *at = earlier,
            // A clock too young to go back a minute: forgetting the failure is the same.
            _ => *held = None,
        }
    }
}

impl Core {
    /// Let the minute after a list that could not be had pass at once. Debug builds only, for tests:
    /// no release reads or sets it.
    #[cfg(debug_assertions)]
    #[doc(hidden)]
    pub fn pass_official_minute(&self) {
        if let Some(source) = self.market.official.as_ref() {
            source.unhad.pass();
        }
    }
}
