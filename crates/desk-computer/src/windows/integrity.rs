//! Integrity levels. Windows keeps a process from driving one above its own level (User Interface
//! Privilege Isolation): SendInput into it is dropped without an error, and UI Automation is
//! refused. So before it acts, the driver compares the target's level with its own and says why it
//! cannot, instead of acting into nothing. Levels are the last sub-authority of the token's
//! mandatory label: low 0x1000, medium 0x2000, high (an app run as administrator) 0x3000.

use crate::{Error, ErrorCode};

pub(crate) const LOW: u32 = 0x1000;
pub(crate) const MEDIUM: u32 = 0x2000;
pub(crate) const HIGH: u32 = 0x3000;
pub(crate) const SYSTEM: u32 = 0x4000;

/// A level in words.
pub(crate) fn name(level: u32) -> &'static str {
    match level {
        0..LOW => "untrusted",
        LOW..MEDIUM => "low",
        MEDIUM..HIGH => "medium",
        HIGH..SYSTEM => "high",
        _ => "system",
    }
}

/// `Ok` when a process at `ours` may drive one at `theirs`; `permission_denied` when theirs is
/// higher, or unreadable, as a process run as administrator is to one that is not.
pub(crate) fn check(ours: u32, theirs: Option<u32>, pid: i32, what: &str) -> Result<(), Error> {
    let message = match theirs {
        Some(theirs) if theirs <= ours => return Ok(()),
        Some(theirs) => format!(
            "{what}: the app of pid {pid} runs as administrator ({} integrity) and the desk does \
             not ({}); Windows lets no process drive one above its own level. Run that app \
             without administrator rights, or the desk with them",
            name(theirs),
            name(ours)
        ),
        None => format!(
            "{what}: the desk cannot read the rights of the app of pid {pid}, as when it runs as \
             administrator and the desk does not ({}); Windows lets no process drive one above its \
             own level",
            name(ours)
        ),
    };
    Err(Error::new(ErrorCode::PermissionDenied, message))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_target_above_our_integrity_is_refused() {
        assert!(check(MEDIUM, Some(MEDIUM), 7, "a click").is_ok());
        assert!(check(MEDIUM, Some(LOW), 7, "a click").is_ok());
        assert!(check(HIGH, Some(HIGH), 7, "a click").is_ok());
        assert!(check(HIGH, Some(MEDIUM), 7, "a click").is_ok());
        // Medium plus (0x2100) is still medium.
        assert!(check(MEDIUM + 0x100, Some(MEDIUM), 7, "a click").is_ok());

        let error = check(MEDIUM, Some(HIGH), 42, "typing").unwrap_err();
        assert_eq!(error.code, ErrorCode::PermissionDenied);
        assert!(error.message.starts_with("typing: "), "{}", error.message);
        assert!(error.message.contains("pid 42"), "{}", error.message);
        assert!(error.message.contains("administrator"), "{}", error.message);
        assert!(
            error.message.contains("high integrity"),
            "{}",
            error.message
        );
        assert!(error.message.contains("(medium)"), "{}", error.message);

        let system = check(HIGH, Some(SYSTEM), 4, "a press").unwrap_err();
        assert_eq!(system.code, ErrorCode::PermissionDenied);
        assert!(
            system.message.contains("system integrity"),
            "{}",
            system.message
        );

        let unread = check(MEDIUM, None, 9, "a press").unwrap_err();
        assert_eq!(unread.code, ErrorCode::PermissionDenied);
        assert!(unread.message.contains("cannot read"), "{}", unread.message);
        assert!(
            unread.message.contains("administrator"),
            "{}",
            unread.message
        );
    }

    #[test]
    fn levels_are_named() {
        assert_eq!(name(0), "untrusted");
        assert_eq!(name(LOW), "low");
        assert_eq!(name(MEDIUM), "medium");
        assert_eq!(name(MEDIUM + 0x100), "medium");
        assert_eq!(name(HIGH), "high");
        assert_eq!(name(SYSTEM), "system");
        assert_eq!(name(0x5000), "system");
    }
}
