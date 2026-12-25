//! The download a yes starts (ADR 0457), and how long a failed one waits before the next (ADR
//! 0882): five minutes, doubling with each failure in a row, at most six hours. A whole download
//! starts the count over.

use std::fs;
use std::io;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use crate::model::Release;
use crate::transfer::Transfer;
use crate::{Phase, State, Voice, held, save};

/// The wait before a download again, after a stopped one too.
const FIRST: Duration = Duration::from_secs(300);
const LONGEST: Duration = Duration::from_secs(6 * 3600);

/// How long a download waits after `failures` in a row.
pub(crate) fn wait(failures: u32) -> Duration {
    let doubled = 1_u32
        .checked_shl(failures.saturating_sub(1))
        .unwrap_or(u32::MAX);
    FIRST.saturating_mul(doubled).min(LONGEST)
}

/// Whether the model is to be fetched now: it is not here, and Retry asks or the wait is over.
pub(crate) fn due(s: &State, retry: bool) -> bool {
    s.phase != Phase::Ready
        && (retry
            || s.last_attempt
                .is_none_or(|t| t.elapsed() >= wait(s.failures)))
}

impl Voice {
    /// Download the version the person chose, and look for a newer one once a day after that. Asked
    /// for at a yes and on spoken replies. The caller never waits for metadata or model bytes.
    pub fn prepare(self: &Arc<Self>, retry: bool) {
        let mut s = held(&self.state);
        if s.busy || s.closed || !s.choice.local {
            return;
        }
        // A version just agreed to is downloaded before the desk looks for another.
        let check = s.phase != Phase::Idle
            && s.checked
                .is_none_or(|t| t.elapsed() >= Duration::from_secs(86400));
        let fetch = due(&s, retry);
        if !check && !fetch {
            return;
        }
        s.busy = true;
        if check {
            s.checked = Some(Instant::now());
        }
        if fetch && s.wanted() {
            s.phase = Phase::Downloading;
        }
        drop(s);
        let this = Arc::clone(self);
        let started = thread::Builder::new().spawn(move || {
            this.maintain(check, |release, transfer| {
                release.install(&this.root, transfer, this.kind)
            });
        });
        if started.is_err() {
            // The next call tries again.
            let mut s = held(&self.state);
            s.busy = false;
            if fetch {
                s.phase = Phase::Idle;
            }
            if check {
                s.checked = None;
            }
        }
    }

    pub(crate) fn maintain(
        &self,
        check: bool,
        install: impl Fn(&Release, &Transfer) -> io::Result<()>,
    ) {
        if check && let Ok(new) = Release::latest(self.kind) {
            let mut s = held(&self.state);
            if new.files != s.release.files && save(&self.root.join("release.json"), &new).is_ok() {
                s.phase = if new.ready(&self.root) {
                    Phase::Ready
                } else {
                    Phase::Idle
                };
                s.release = new;
            }
        }
        // Stopped, it looks again: the person may have chosen the voice once more meanwhile.
        loop {
            let mut s = held(&self.state);
            if !s.wanted() || s.phase == Phase::Ready {
                s.busy = false;
                return;
            }
            let release = s.release.clone();
            let transfer = Arc::new(Transfer::default());
            s.transfer = Arc::clone(&transfer);
            s.phase = Phase::Downloading;
            s.last_attempt = Some(Instant::now());
            drop(s);
            let installed = install(&release, &transfer).is_ok();
            let mut s = held(&self.state);
            // A model that comes on its own leaves nothing behind that the person did not want, and
            // the next download starts afresh (ADR 0882, ADR 0994).
            if !installed && !self.kind.resumes(s.choice.local) {
                let _ = fs::remove_dir_all(release.stage(&self.root));
            }
            s.phase = match (installed, transfer.stopped()) {
                (true, _) => Phase::Ready,
                (false, true) => Phase::Idle,
                (false, false) => Phase::Error,
            };
            s.failures = match s.phase {
                Phase::Error => s.failures.saturating_add(1),
                Phase::Ready => 0,
                _ => s.failures,
            };
            if !transfer.stopped() {
                s.busy = false;
                return;
            }
        }
    }
}
