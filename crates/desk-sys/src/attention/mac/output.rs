//! Where macOS sends sound (ADR 0632), from Core Audio's default output device: built in, its data
//! source (`hdpn` headphones in the jack, `ispk` the internal speakers) or else its name; Bluetooth
//! as headphones unless its name says a speaker; USB as speakers unless its name says a headset;
//! HDMI, DisplayPort and AirPlay as speakers. A virtual, aggregate or other device is `None`.

use std::ffi::{c_char, c_void};

use super::super::Output;
use super::{
    Address, AudioObjectGetPropertyData, CFRelease, GLOBAL, MAIN, SYSTEM, UTF8, WORD, audio_u32,
    code,
};

/// `kAudioHardwarePropertyDefaultOutputDevice`.
const DEFAULT_OUTPUT: u32 = code(b"dOut");
/// `kAudioDevicePropertyTransportType`.
const TRANSPORT: u32 = code(b"tran");
/// `kAudioDevicePropertyDataSource`, read in the output scope.
const DATA_SOURCE: u32 = code(b"ssrc");
const OUTPUT_SCOPE: u32 = code(b"outp");
/// `kAudioObjectPropertyName`: a CFString the caller releases.
const NAME: u32 = code(b"lnam");

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFStringGetCString(
        text: *const c_void,
        buffer: *mut c_char,
        size: isize,
        encoding: u32,
    ) -> u8;
}

/// Where sound goes now; `None` when there is no default output or its kind says nothing.
pub(super) fn read() -> Option<Output> {
    let device = audio_u32(SYSTEM, DEFAULT_OUTPUT).filter(|device| *device != 0)?;
    let transport = audio_u32(device, TRANSPORT)?;
    let named = || name(device).unwrap_or_default().to_lowercase();
    match &transport.to_be_bytes() {
        b"bltn" => Some(match source(device) {
            Some(source) if source == code(b"hdpn") => Output::Headphones,
            Some(source) if source == code(b"ispk") => Output::Speakers,
            _ if named().contains("headphone") => Output::Headphones,
            _ => Output::Speakers,
        }),
        b"blue" | b"blea" => Some(if speaker(&named()) {
            Output::Speakers
        } else {
            Output::Headphones
        }),
        b"usb " => Some(if headset(&named()) {
            Output::Headphones
        } else {
            Output::Speakers
        }),
        b"hdmi" | b"dprt" | b"airp" => Some(Output::Speakers),
        _ => None,
    }
}

/// A wireless device that is a speaker by its name; the rest are headphones or earbuds.
fn speaker(name: &str) -> bool {
    [
        "speaker",
        "homepod",
        "soundlink",
        "soundbar",
        "boombox",
        "스피커",
    ]
    .iter()
    .any(|word| name.contains(word))
}

/// A wired USB device that is worn, by its name; the rest are speakers or interfaces.
fn headset(name: &str) -> bool {
    [
        "headphone",
        "headset",
        "earphone",
        "earbud",
        "airpods",
        "헤드폰",
        "헤드셋",
        "이어폰",
    ]
    .iter()
    .any(|word| name.contains(word))
}

/// The built-in device's data source in the output scope.
fn source(device: u32) -> Option<u32> {
    let address = Address {
        selector: DATA_SOURCE,
        scope: OUTPUT_SCOPE,
        element: MAIN,
    };
    let mut value = 0u32;
    let mut size = WORD;
    // SAFETY: value holds 4 bytes, the size Core Audio is told.
    let status = unsafe {
        AudioObjectGetPropertyData(
            device,
            &address,
            0,
            std::ptr::null(),
            &mut size,
            (&raw mut value).cast(),
        )
    };
    (status == 0).then_some(value)
}

/// The device's name, as the system shows it.
fn name(device: u32) -> Option<String> {
    let address = Address {
        selector: NAME,
        scope: GLOBAL,
        element: MAIN,
    };
    let mut text: *const c_void = std::ptr::null();
    let mut size = u32::try_from(size_of::<*const c_void>()).ok()?;
    // SAFETY: text holds one pointer, the size Core Audio is told; the CFString is ours to release.
    let status = unsafe {
        AudioObjectGetPropertyData(
            device,
            &address,
            0,
            std::ptr::null(),
            &mut size,
            (&raw mut text).cast(),
        )
    };
    if status != 0 || text.is_null() {
        return None;
    }
    let mut buffer: [c_char; 256] = [0; 256];
    let room = isize::try_from(buffer.len()).ok()?;
    // SAFETY: the buffer holds `room` bytes, and the call writes a NUL-terminated string within it.
    let copied = unsafe { CFStringGetCString(text, buffer.as_mut_ptr(), room, UTF8) } != 0;
    // SAFETY: the name was copied for us above.
    unsafe { CFRelease(text) };
    if !copied {
        return None;
    }
    // SAFETY: CFStringGetCString wrote a NUL within the buffer.
    let text = unsafe { std::ffi::CStr::from_ptr(buffer.as_ptr()) };
    Some(text.to_string_lossy().into_owned())
}
