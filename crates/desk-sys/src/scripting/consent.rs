//! macOS's answer to whether the desk may send an app Apple Events, through
//! `AEDeterminePermissionToAutomateTarget` (CoreServices): without asking, or asking with macOS's
//! own prompt and waiting for the person. A child the desk starts (osascript) is answered as the
//! desk, so this answer is the one its scripts meet. The release build needs the entitlement
//! `com.apple.security.automation.apple-events` and `NSAppleEventsUsageDescription` for macOS to ask
//! at all.
#![allow(unsafe_code)]

use std::ffi::c_void;
use std::ptr;

use super::{App, Consent};
use crate::{Error, ErrorCode};

/// `AEDesc`, which AEDataModel.h packs to two bytes.
#[repr(C, packed(2))]
struct AeDesc {
    descriptor_type: u32,
    data_handle: *mut c_void,
}

#[link(name = "CoreServices", kind = "framework")]
unsafe extern "C" {
    fn AECreateDesc(
        type_code: u32,
        data_ptr: *const c_void,
        data_size: isize,
        result: *mut AeDesc,
    ) -> i16;
    fn AEDisposeDesc(desc: *mut AeDesc) -> i16;
    fn AEDeterminePermissionToAutomateTarget(
        target: *const AeDesc,
        event_class: u32,
        event_id: u32,
        ask_user_if_needed: u8,
    ) -> i32;
}

const TYPE_APPLICATION_BUNDLE_ID: u32 = u32::from_be_bytes(*b"bund");
const TYPE_WILD_CARD: u32 = u32::from_be_bytes(*b"****");
const NO_ERR: i32 = 0;
const EVENT_NOT_PERMITTED: i32 = -1743;
const WOULD_REQUIRE_CONSENT: i32 = -1744;
const PROC_NOT_FOUND: i32 = -600;

/// macOS's answer for `app`, its prompt shown first when `ask` and the person was never asked.
pub(super) fn determine(app: App, ask: bool) -> Result<Consent, Error> {
    let bundle = app.bundle();
    let mut target = AeDesc {
        descriptor_type: 0,
        data_handle: ptr::null_mut(),
    };
    let size = isize::try_from(bundle.len()).unwrap_or(isize::MAX);
    // SAFETY: the bundle id's bytes live for the call, which copies them into the new descriptor.
    let made = unsafe {
        AECreateDesc(
            TYPE_APPLICATION_BUNDLE_ID,
            bundle.as_ptr().cast(),
            size,
            &raw mut target,
        )
    };
    if made != 0 {
        let why = format!("macOS could not name {} ({made})", app.name());
        return Err(Error::new(ErrorCode::IoError, why));
    }
    // SAFETY: a descriptor AECreateDesc made; any event of the app is asked about.
    let status = unsafe {
        AEDeterminePermissionToAutomateTarget(
            &raw const target,
            TYPE_WILD_CARD,
            TYPE_WILD_CARD,
            u8::from(ask),
        )
    };
    // SAFETY: disposes of the descriptor made above, once.
    unsafe { AEDisposeDesc(&raw mut target) };
    match status {
        NO_ERR => Ok(Consent::Granted),
        EVENT_NOT_PERMITTED => Ok(Consent::Denied),
        WOULD_REQUIRE_CONSENT => Ok(Consent::NotAsked),
        PROC_NOT_FOUND => Ok(Consent::NotRunning),
        other => {
            let why = format!(
                "macOS did not say whether endue may use {} ({other})",
                app.name()
            );
            Err(Error::new(ErrorCode::IoError, why))
        }
    }
}
