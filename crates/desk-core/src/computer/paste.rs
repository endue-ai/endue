//! Text put in by a paste (ADR 0899), for an app that takes no typed characters or drops some: what
//! the clipboard held is saved first, the text goes on it marked as not to be kept, the paste chord
//! is pressed, and what was there is put back, unless something newer was copied meanwhile. A
//! clipboard whose contents could not be put back whole is not touched: nothing is pasted then. A
//! write that breaks half way has emptied it, and what was there goes back too.

use std::time::Duration;

use desk_bridge::{BridgeError, ErrorCode};
use desk_computer::keys::Chord;
use desk_computer::{Action, Control, Done, Error, HandsState};
use desk_sys::clipboard::Marks;

use super::run;
use crate::handler::{Core, error, sys_error};

/// How long the app gets to read the clipboard before it is put back.
const READ: Duration = Duration::from_millis(400);
/// The chord that pastes here.
const PASTE: &str = if cfg!(target_os = "macos") {
    "cmd+v"
} else {
    "ctrl+v"
};
/// Neither a clipboard history nor another device keeps it.
const PASSING: Marks = Marks {
    concealed: true,
    transient: true,
};

impl Core {
    /// Put `text` in at the focus through the clipboard, as `action` (its typing) would.
    pub(super) fn paste_text(
        &self,
        control: &Control,
        action: Action,
        text: &str,
        watch: &dyn Fn(HandsState) -> Result<(), Error>,
    ) -> Result<Done, BridgeError> {
        let clipboard = self.clipboard()?;
        let saved = clipboard.save().map_err(|failed| {
            let kept = format!(
                "nothing was pasted, since what is on the clipboard could not be put back after \
                 it ({}): type the text instead",
                failed.message
            );
            error(ErrorCode::Unsupported, kept)
        })?;
        let count = || clipboard.state().ok().map(|state| state.count);
        let before = count();
        if let Err(failed) = clipboard.write_text(text, PASSING) {
            if count() != before {
                clipboard.restore(saved).map_err(sys_error)?;
            }
            return Err(sys_error(failed));
        }
        let ours = count();
        let chord = Chord::parse(PASTE).map_err(sys_error)?;
        let done = run(control, Action::Key(chord), watch);
        if done.is_ok() {
            std::thread::sleep(READ);
        }
        // A copy made since is the person's: it stays.
        if count() == ours
            && let Err(lost) = clipboard.restore(saved)
        {
            // Said as a failure of the paste, it would be pasted again.
            let gone = format!(
                "the text was pasted, but what was on the clipboard before could not be put back \
                 ({}): tell the person, and do not paste it again",
                lost.message
            );
            return done.and(Err(error(lost.code, gone)));
        }
        done.map(|done| Done { action, ..done })
    }
}
