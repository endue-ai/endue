//! What every call needs on its thread: COM, for UI Automation, and per-monitor DPI awareness, so
//! UI Automation, SendInput and GDI all speak physical pixels. Calls come from any thread the
//! caller runs, so both are set per call: COM once per thread (multithreaded, as UI Automation
//! clients should be, and never torn down), the DPI awareness for the call and put back after it.
#![allow(unsafe_code)]

use std::cell::RefCell;

use ::windows::Win32::System::Com::{
    CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
};
use ::windows::Win32::UI::Accessibility::{CUIAutomation, IUIAutomation};
use ::windows::Win32::UI::HiDpi::{
    DPI_AWARENESS_CONTEXT, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, SetThreadDpiAwarenessContext,
};

use crate::{Error, ErrorCode};

thread_local! {
    /// This thread's UI Automation client, made on first use.
    static AUTOMATION: RefCell<Option<IUIAutomation>> = const { RefCell::new(None) };
}

/// One call's hold on its thread; dropping it puts the thread's DPI awareness back.
pub(super) struct Session {
    previous: DPI_AWARENESS_CONTEXT,
}

/// Start a call on this thread.
pub(super) fn enter() -> Session {
    // SAFETY: a predefined context; the call answers the thread's previous one, or null before
    // Windows 10 1607, where the process's own awareness stays.
    let previous =
        unsafe { SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    Session { previous }
}

impl Drop for Session {
    fn drop(&mut self) {
        if !self.previous.0.is_null() {
            // SAFETY: the context this thread had before `enter`.
            unsafe { SetThreadDpiAwarenessContext(self.previous) };
        }
    }
}

/// This thread's UI Automation client.
pub(super) fn automation() -> Result<IUIAutomation, Error> {
    AUTOMATION.with(|cell| {
        if let Some(automation) = cell.borrow().as_ref() {
            return Ok(automation.clone());
        }
        // SAFETY: no reserved pointer. A thread that already joined a single-threaded apartment
        // answers RPC_E_CHANGED_MODE and keeps it; UI Automation works there too.
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        // SAFETY: the UI Automation class, in process, with no outer object.
        let automation: IUIAutomation =
            unsafe { CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER) }.map_err(
                |e| {
                    Error::new(
                        ErrorCode::Unsupported,
                        format!("UI Automation is not available: {}", e.message()),
                    )
                },
            )?;
        *cell.borrow_mut() = Some(automation.clone());
        Ok(automation)
    })
}
