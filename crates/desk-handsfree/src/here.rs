//! Whether hands-free use can operate other apps on this computer: wherever computer use can
//! (ADR 0444, ADR 0492). It is asked of desk-computer at runtime, not decided by the platform it
//! was built for, so it holds on Windows and Linux once their computer use is there.

use desk_computer::{Computer, ErrorCode};

/// `Ok` where computer use answers here; where it is `unsupported`, the sentence that says so.
/// A permission the person has not given yet is not this: computer use asks for it itself.
pub fn computer_use(computer: &dyn Computer) -> Result<(), String> {
    match computer.permissions() {
        Err(error) if error.code == ErrorCode::Unsupported => Err(format!(
            "Hands-free use cannot operate other apps on this computer yet ({}). The volume, \
             dark mode and the lock still answer, and Eris takes the rest.",
            error.message
        )),
        _ => Ok(()),
    }
}
