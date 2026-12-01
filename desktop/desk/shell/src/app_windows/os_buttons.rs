//! Whether the person holds a mouse button now, as the OS says: an OS drag ends with its release, so
//! a drop an app window's page reports while a button is held is not a drop (ADR 0436).

/// Whether any mouse button is held. Where the desk cannot ask the OS, none is.
pub fn held() -> bool {
    #[cfg(target_os = "macos")]
    {
        objc2_app_kit::NSEvent::pressedMouseButtons() != 0
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}
