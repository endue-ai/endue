//! Windows's own calls for reading the room (ADR 0630). This module is allowed `unsafe` (the
//! workspace denies it elsewhere) for the Win32 calls; nothing unsafe leaves it.
//!
//! - Input: the last input's tick (any input; Windows keeps no timer for keys alone).
//! - The microphone and the camera: the privacy store under the current user, where Windows marks
//!   each app using one with a start and no stop yet. The desk's own entry is left out of the
//!   microphone's.
//! - Presenting: the shell's notification state (presentation mode, a full-screen app or game).
//! - The screen captured: Windows tells no app, so `None`.
//! - Locked: the session's lock flag (`WTSSessionInfoEx`, ADR 0631); asleep: the screen saver runs.
//! - Where sound goes: the default render endpoint's form factor (ADR 0632), in the multithreaded
//!   apartment for the length of the read.
#![allow(unsafe_code)]

use std::time::Duration;

use windows::Win32::Media::Audio::{
    DigitalAudioDisplayDevice, EndpointFormFactor, Handset, Headphones, Headset,
    IMMDeviceEnumerator, LineLevel, MMDeviceEnumerator, PKEY_AudioEndpoint_FormFactor, SPDIF,
    Speakers, eConsole, eRender,
};
use windows::Win32::System::Com::StructuredStorage::PropVariantClear;
use windows::Win32::System::Com::{
    CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoUninitialize, STGM_READ,
};
use windows::Win32::System::RemoteDesktop::{
    WTS_CURRENT_SERVER_HANDLE, WTS_CURRENT_SESSION, WTS_SESSIONSTATE_LOCK, WTS_SESSIONSTATE_UNLOCK,
    WTSFreeMemory, WTSINFOEXW, WTSQuerySessionInformationW, WTSSessionInfoEx,
};
use windows::Win32::System::SystemInformation::GetTickCount;
use windows::Win32::System::Variant::VT_UI4;
use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
use windows::Win32::UI::Shell::{
    QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN, SHQueryUserNotificationState,
};
use windows::Win32::UI::WindowsAndMessaging::{
    SPI_GETSCREENSAVERRUNNING, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS, SystemParametersInfoW,
};
use windows_registry::{CURRENT_USER, Key};

use super::{Output, Readings, Sensor};

/// Where Windows keeps which app uses the microphone and the camera.
const STORE: &str =
    r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore";

/// Windows's own calls.
#[derive(Debug)]
pub struct Windows {
    /// The desk's program, as the privacy store names it (`C:#…#endue.exe`).
    me: Option<String>,
}

impl Windows {
    pub fn new() -> Self {
        let me = std::env::current_exe()
            .ok()
            .map(|path| path.to_string_lossy().replace('\\', "#").to_lowercase());
        Self { me }
    }
}

impl Sensor for Windows {
    fn read(&self) -> Readings {
        Readings {
            idle: idle(),
            key_idle: None,
            microphone: in_use("microphone", self.me.as_deref()),
            camera: in_use("webcam", None),
            screen_captured: None,
            presenting: presenting(),
            locked: locked(),
            asleep: screen_saver(),
            output: output(),
        }
    }
}

fn idle() -> Option<Duration> {
    let mut info = LASTINPUTINFO {
        cbSize: u32::try_from(size_of::<LASTINPUTINFO>()).ok()?,
        dwTime: 0,
    };
    // SAFETY: info is a LASTINPUTINFO with its size set, which the call fills.
    if !unsafe { GetLastInputInfo(&mut info) }.as_bool() {
        return None;
    }
    // SAFETY: a plain read of the tick count.
    let now = unsafe { GetTickCount() };
    Some(Duration::from_millis(u64::from(
        now.wrapping_sub(info.dwTime),
    )))
}

fn presenting() -> Option<bool> {
    // SAFETY: a plain query of the shell's state.
    let state = unsafe { SHQueryUserNotificationState() }.ok()?;
    Some(
        [
            QUNS_BUSY,
            QUNS_PRESENTATION_MODE,
            QUNS_RUNNING_D3D_FULL_SCREEN,
        ]
        .contains(&state),
    )
}

/// Whether an app other than `me` uses `capability` now.
fn in_use(capability: &str, me: Option<&str>) -> Option<bool> {
    let root = CURRENT_USER.open(format!(r"{STORE}\{capability}")).ok()?;
    let mut using = false;
    for name in root.keys().ok()? {
        let Ok(key) = root.open(&name) else { continue };
        if name == "NonPackaged" {
            for program in key.keys().ok()? {
                if me.is_some_and(|me| program.to_lowercase() == me) {
                    continue;
                }
                using |= key.open(&program).is_ok_and(|key| running(&key));
            }
        } else {
            using |= running(&key);
        }
    }
    Some(using)
}

/// An app's entry that started and has not stopped.
fn running(key: &Key) -> bool {
    let started = key.get_u64("LastUsedTimeStart").unwrap_or(0);
    let stopped = key.get_u64("LastUsedTimeStop").unwrap_or(1);
    started > 0 && stopped == 0
}

/// Whether this session is locked; `None` where Windows does not say.
fn locked() -> Option<bool> {
    let mut buffer = windows::core::PWSTR::null();
    let mut bytes = 0u32;
    // SAFETY: Windows allocates the buffer, freed below; bytes is written.
    unsafe {
        WTSQuerySessionInformationW(
            Some(WTS_CURRENT_SERVER_HANDLE),
            WTS_CURRENT_SESSION,
            WTSSessionInfoEx,
            &mut buffer,
            &mut bytes,
        )
    }
    .ok()?;
    if buffer.is_null() {
        return None;
    }
    let whole = usize::try_from(bytes).is_ok_and(|n| n >= size_of::<WTSINFOEXW>());
    // SAFETY: the buffer holds a WTSINFOEXW when it is that big; level 1 is the union's one member.
    let flags = whole
        .then(|| unsafe {
            let info = &*buffer.0.cast::<WTSINFOEXW>();
            if info.Level == 1 {
                Some(info.Data.WTSInfoExLevel1.SessionFlags)
            } else {
                None
            }
        })
        .flatten();
    // SAFETY: the buffer came from WTSQuerySessionInformationW.
    unsafe { WTSFreeMemory(buffer.0.cast()) };
    match u32::try_from(flags?).ok()? {
        WTS_SESSIONSTATE_LOCK => Some(true),
        WTS_SESSIONSTATE_UNLOCK => Some(false),
        _ => None,
    }
}

/// Whether the screen saver runs.
fn screen_saver() -> Option<bool> {
    let mut running = windows::core::BOOL(0);
    // SAFETY: running is a BOOL, which this action fills.
    unsafe {
        SystemParametersInfoW(
            SPI_GETSCREENSAVERRUNNING,
            0,
            Some((&raw mut running).cast()),
            SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0),
        )
    }
    .ok()?;
    Some(running.as_bool())
}

/// Where sound goes: the default render endpoint's form factor.
fn output() -> Option<Output> {
    // SAFETY: the apartment is this thread's, and is left after the interfaces.
    let joined = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok();
    let factor = (|| -> Option<i32> {
        // SAFETY: COM is initialized on this thread; the interfaces drop in it.
        let devices: IMMDeviceEnumerator =
            unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL) }.ok()?;
        let device = unsafe { devices.GetDefaultAudioEndpoint(eRender, eConsole) }.ok()?;
        let store = unsafe { device.OpenPropertyStore(STGM_READ) }.ok()?;
        let mut value = unsafe { store.GetValue(&PKEY_AudioEndpoint_FormFactor) }.ok()?;
        // SAFETY: the union is read as a u32 only when its tag says it holds one.
        let factor = unsafe {
            let inner = &value.Anonymous.Anonymous;
            (inner.vt == VT_UI4).then(|| inner.Anonymous.ulVal)
        };
        // SAFETY: the value came from GetValue and is cleared once.
        drop(unsafe { PropVariantClear(&raw mut value) });
        i32::try_from(factor?).ok()
    })();
    if joined {
        // SAFETY: paired with the successful CoInitializeEx above.
        unsafe { CoUninitialize() };
    }
    form(EndpointFormFactor(factor?))
}

/// Headphones, a headset or a handset are worn; speakers, a line out, S/PDIF or a display's sound
/// fill the room; the rest tell nothing.
fn form(factor: EndpointFormFactor) -> Option<Output> {
    if [Headphones, Headset, Handset].contains(&factor) {
        Some(Output::Headphones)
    } else if [Speakers, LineLevel, SPDIF, DigitalAudioDisplayDevice].contains(&factor) {
        Some(Output::Speakers)
    } else {
        None
    }
}
