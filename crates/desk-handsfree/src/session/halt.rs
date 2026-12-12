//! "Stop everything" and "resume" (JV-10): the session stops what it does as for "stop", and
//! tells its caller, which stops everything else that acts for the person or lets it go on.

use desk_spoken::Outcome;

use super::{Heard, Session};

/// What the person said of everything that acts for them: the caller stops or resumes it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Everything {
    /// "Stop everything".
    Stop,
    /// "Resume".
    Resume,
}

impl Session {
    /// "Stop everything" or "resume", when either was heard since this was last asked.
    pub fn took_everything(&self) -> Option<Everything> {
        self.everything
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .take()
    }

    /// Everything was stopped another way (a key, a typed line): what acts now ends and what
    /// waits for an answer is dropped, as when "stop" is heard.
    pub fn stop_now(&self) {
        self.control.stop_flag().raise();
        self.forget_marks();
    }

    /// Whether everything is halted now, as the caller holds it: "go on" then resumes it all.
    pub fn set_halted(&self, halted: bool) {
        self.halted
            .store(halted, std::sync::atomic::Ordering::SeqCst);
    }

    pub(super) fn everything(&self, heard: &str, said: Everything) -> Heard {
        self.set_halted(said == Everything::Stop);
        *self
            .everything
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(said);
        match said {
            Everything::Stop => self.stop(heard),
            Everything::Resume => Heard::Shown(self.show(heard, &Outcome::Done)),
        }
    }
}
