//! The telephone line as the service uses it: what this computer can do for a call. `phone` is the
//! person's iPhone through their Mac, `fake` one in memory.

use std::sync::Arc;

use desk_bridge::CallNeed;
use desk_sys::Error;
use desk_sys::audio::speaker::OutputDevice;

/// How the call that was dialled stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Look {
    /// The computer waits for the person to press Call.
    Press,
    /// It rings there.
    Calling,
    /// It was answered; the process its sound comes out of, where that is known.
    Talking { pid: Option<i32> },
    /// It was answered, and does not take her voice.
    Mute,
    /// No call is on.
    Gone,
    /// None came about: the computer did not dial.
    Never,
}

/// A telephone line. One call is on it at a time.
pub trait Line: Send + Sync {
    /// What a call would take that is missing here.
    fn needs(&self) -> Vec<CallNeed>;
    /// Dial `number` (digits, with a + when it names its country) with her voice in place of the
    /// microphone.
    fn dial(&self, number: &str) -> Result<(), Error>;
    fn look(&self) -> Look;
    /// Hang up, and give the microphone back.
    fn hang_up(&self);
    /// Where what she says into the call is played.
    fn voice(&self) -> Arc<dyn OutputDevice>;
}
